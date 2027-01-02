use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{NewWindowFeatures, NewWindowResponse},
    Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl,
    WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

mod albums;
mod database;
#[cfg(windows)]
mod icon;
mod music;
mod second_copy;
#[cfg(windows)]
mod switcher;
mod tags;
mod update;

struct ToggleMenuItem(Mutex<MenuItem<Wry>>);
struct GhostMenuItem(Mutex<MenuItem<Wry>>);
struct GhostState(Mutex<bool>);
/// Floating mode is on: the main window stays hidden and its page looks after the
/// widget windows (src/utils/floatWindows.ts).
struct Floating(AtomicBool);
/// True when this process was started by the Windows scheduled task (`--reminder`):
/// it should stay hidden, show the deadline toast and exit.
struct ReminderLaunch(bool);
/// Passed by Windows when it starts Vellum at sign-in: wait in the tray.
const AUTOSTART: &str = "--autostart";
/// Set when the user opens Vellum normally while a hidden `--reminder` process is
/// still alive (it holds the single-instance lock, so the launch is forwarded to
/// it and its window is shown). The pending auto-exit must then be skipped.
struct ReminderExitCancelled(AtomicBool);
/// The currently-registered Ghost-Mode hotkey (user-customizable). The global
/// shortcut handler compares incoming presses against this so a rebind takes
/// effect without touching the handler.
struct GhostShortcut(Mutex<Option<Shortcut>>);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Default Ghost-Mode hotkey (Ctrl+Alt+G). User can rebind via set_ghost_shortcut;
    // the active combo lives in GhostShortcut state and the handler toggles
    // Ghost Mode whenever the registered combo is pressed.
    let ghost_default = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyG);

    let builder = tauri::Builder::default();
    // Must be the FIRST plugin. A second launch exits immediately and hands
    // off to the running instance, which is brought to the front instead.
    // Release builds only: a dev build shares the installed app's identifier,
    // so with this plugin `tauri dev` would just focus the installed app.
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
        // The scheduled reminder fired while Vellum is already running: just
        // ask the dashboard to run its reminder check; don't steal focus.
        if args.iter().any(|a| a == "--reminder") {
            let _ = app.emit("reminder-check", ());
            return;
        }
        // A normal launch was forwarded here: the user wants this window, so a
        // reminder-only process must not quit it a moment later.
        if let Some(state) = app.try_state::<ReminderExitCancelled>() {
            state.0.store(true, Ordering::SeqCst);
        }
        // Windows signing in after a reminder already started Vellum: stay in the tray.
        if args.iter().any(|a| a == AUTOSTART) {
            return;
        }
        show_vellum(app);
    }));

    builder
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let is_ghost = app
                        .try_state::<GhostShortcut>()
                        .and_then(|s| s.0.lock().ok().map(|g| g.as_ref() == Some(shortcut)))
                        .unwrap_or(false);
                    if is_ghost {
                        apply_ghost_mode(app, !ghost_on(app));
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        // Required for openUrl() (note links). Without it every open call fails.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART]),
        ))
        // Persist size + position ONLY. Never restore MAXIMIZED/FULLSCREEN —
        // native maximize on a transparent+frameless window snaps back / crashes
        // on Windows. fakeMaximize() (frontend) handles fill-workArea instead.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE)
                // The focus pill remembers its own position (src/utils/miniWindow.ts).
                .with_denylist(&["mini"])
                // So do the widget windows.
                .with_filter(|label| !label.starts_with("w-"))
                .build(),
        )
        .setup(move |app| {
            if let Ok(dir) = app.path().app_config_dir() {
                database::finish_swap(&dir, "productivity");
                database::finish_swap(&dir, "productivity-dev");
            }
            // Not created by the config, because only a builder takes a window.open handler.
            let config = app.config().app.windows[0].clone();
            let handle = app.handle().clone();
            let main = WebviewWindowBuilder::from_config(app, &config)?
                .on_new_window(move |url, features| open_widget(&handle, &url, features))
                .build()?;
            #[cfg(windows)]
            if let Ok(hwnd) = main.hwnd() {
                icon::fit(hwnd.0);
            }
            #[cfg(not(windows))]
            let _ = main;

            let window_visible = app
                .get_webview_window("main")
                .map(|w| w.is_visible().unwrap_or(false))
                .unwrap_or(false);
            let initial_text = if window_visible {
                "Hide Dashboard"
            } else {
                "Show Dashboard"
            };

            let toggle_item: MenuItem<Wry> =
                MenuItem::with_id(app, "toggle", initial_text, true, None::<&str>)?;
            let ghost_item: MenuItem<Wry> =
                MenuItem::with_id(app, "ghost", "Enable Ghost Mode", true, None::<&str>)?;
            let quit_item: MenuItem<Wry> =
                MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_item, &ghost_item, &quit_item])?;

            albums::remove_leftovers(app.handle());
            app.manage(update::Ready::default());
            update::remove_old(app.handle());
            app.manage(music::Music::default());

            app.manage(ToggleMenuItem(Mutex::new(toggle_item.clone())));
            app.manage(GhostMenuItem(Mutex::new(ghost_item.clone())));
            app.manage(GhostState(Mutex::new(false)));
            app.manage(Floating(AtomicBool::new(false)));
            app.manage(ReminderLaunch(std::env::args().any(|a| a == "--reminder")));
            app.manage(ReminderExitCancelled(AtomicBool::new(false)));
            // The page ends a reminder run itself (reminder_exit); this is for when it can't.
            if reminder_only(app.handle()) {
                let app = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(300));
                    reminder_exit(app);
                });
            }

            // Turned on before v0.4: write the entry again, now with AUTOSTART. Not in
            // debug builds or test copies, they would point the user's sign-in at themselves.
            #[cfg(not(debug_assertions))]
            if owns_windows_entries(&app.config().identifier) {
                use tauri_plugin_autostart::ManagerExt;
                let autostart = app.autolaunch();
                if autostart.is_enabled().unwrap_or(false) {
                    let _ = autostart.enable();
                }
            }
            app.manage(GhostShortcut(Mutex::new(Some(ghost_default))));

            // Clear any zombie registrations from hot-reloads, then register the
            // default Ghost-Mode hotkey. The frontend re-applies the user's saved
            // combo on boot via set_ghost_shortcut. Best-effort: if registration
            // fails (another app holds the combo), the tray item is the fallback.
            let _ = app.global_shortcut().unregister_all();
            if let Err(err) = app.global_shortcut().register(ghost_default) {
                eprintln!("Ghost-Mode hotkey registration failed: {err}");
            }

            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                // The left button opens Vellum, the right one the menu.
                .show_menu_on_left_click(false)
                .tooltip("Vellum")
                // The bolder drawing: Windows shows it at 16 to 32 px.
                .icon(tauri::include_image!("icons/tray.png"))
                .on_tray_icon_event(|tray, event| {
                    if opens_vellum(&event) {
                        show_vellum(tray.app_handle());
                    }
                })
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "toggle" if ask_floating(app, "toggle") => {}
                    "toggle" => {
                        // Treat a minimized window as "not shown": on Windows a
                        // minimized window still reports is_visible() == true, which
                        // would otherwise make "Show" hide it (i.e. do nothing).
                        match app.get_webview_window("main") {
                            Some(window)
                                if window.is_visible().unwrap_or(false)
                                    && !window.is_minimized().unwrap_or(false) =>
                            {
                                let _ = window.hide();
                                update_tray_text(app.clone(), "Show Dashboard".into());
                            }
                            _ => show_vellum(app),
                        }
                    }
                    "ghost" => apply_ghost_mode(app, !ghost_on(app)),
                    "quit" => {
                        // The page stores what is still being typed, then
                        // calls kill_app. Quit without it if it can't.
                        let _ = app.emit_to("main", "quit", ());
                        let app = app.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_secs(2));
                            kill_app(app);
                        });
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        // The focus pill is made by the page (src/utils/miniWindow.ts); it is no entry either.
        .on_page_load(|_webview, _| {
            #[cfg(windows)]
            if _webview.label() == "mini" {
                if let Ok(hwnd) = _webview.window().hwnd() {
                    switcher::enlist(hwnd.0, false);
                }
            }
        })
        .on_window_event(|window, event| {
            #[cfg(windows)]
            if let (WindowEvent::ScaleFactorChanged { .. }, Ok(hwnd)) = (event, window.hwnd()) {
                icon::fit(hwnd.0);
            }
            if let Some(name) = window.label().strip_prefix("w-") {
                widget_event(window, name, event);
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Alt+F4 on the focus pill: let it close and bring the dashboard
                // back, or nothing of Vellum would be left on screen.
                if window.label() == "mini" {
                    if floating_on(window.app_handle()) {
                        let _ = window
                            .app_handle()
                            .emit_to("main", "mini-command", "expand");
                        return;
                    }
                    if let Some(main) = window.app_handle().get_webview_window("main") {
                        let _ = main.unminimize();
                        let _ = main.show();
                        let _ = main.set_focus();
                    }
                    if let Some(toggle_mi) = window.app_handle().try_state::<ToggleMenuItem>() {
                        if let Ok(toggle) = toggle_mi.0.lock() {
                            let _ = toggle.set_text("Hide Dashboard");
                        }
                    }
                    return;
                }
                api.prevent_close();
                let _ = window.hide();
                if let Some(toggle_mi) = window.app_handle().try_state::<ToggleMenuItem>() {
                    if let Ok(toggle) = toggle_mi.0.lock() {
                        let _ = toggle.set_text("Show Dashboard");
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            update_tray_text,
            kill_app,
            reminder_exit,
            set_ghost_mode,
            set_ghost_shortcut,
            set_floating,
            show_widget,
            place_widget,
            is_dragging,
            hide_widgets,
            close_widgets,
            launched_for_reminder,
            launched_at_sign_in,
            set_reminder_task,
            notifications_off,
            set_focus_alarm,
            list_audio,
            database::run_transaction,
            database::replace_damaged,
            second_copy::second_copies,
            second_copy::save_second_copy,
            albums::download_song,
            albums::cancel_download,
            albums::remove_songs,
            albums::album_folder,
            update::download_update,
            update::cancel_update,
            update::run_update,
            music::song_tags,
            music::song_picture,
            music::image_file,
            music::album_cover,
            music::set_album_cover,
            music::forget_music
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// Same list as WIDGETS in src/store/shared.ts.
const WIDGETS: [&str; 8] = [
    "todo", "calendar", "notes", "log", "focus", "sound", "settings", "dock",
];

/// The widget a `window.open` asks for: our own page with `?w=<name>`, nothing else.
fn widget_name<'a>(url: &'a Url, home: &Url) -> Option<&'a str> {
    let name = url.query()?.strip_prefix("w=")?;
    (url.origin() == home.origin() && url.path() == "/" && WIDGETS.contains(&name)).then_some(name)
}

fn widget_title(name: &str) -> String {
    match name {
        // The one that Alt+Tab and the taskbar show.
        "dock" => "Vellum".into(),
        "todo" => "Vellum - To-Do".into(),
        _ => format!("Vellum - {}{}", name[..1].to_uppercase(), &name[1..]),
    }
}

/// Answers `window.open` in the main window. The new page keeps `window.opener`, and
/// through it the main window's stores. Other addresses get no window, as without a
/// handler; links reach the browser through the opener plugin.
fn open_widget(
    app: &tauri::AppHandle,
    url: &Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<Wry> {
    let home = match &app.config().build.dev_url {
        Some(dev) if tauri::is_dev() => dev.clone(),
        _ => Url::parse("http://tauri.localhost").unwrap(),
    };
    let Some(name) = widget_name(url, &home) else {
        return NewWindowResponse::Deny;
    };
    if reminder_only(app) {
        return NewWindowResponse::Deny;
    }
    let blank = WebviewUrl::External("about:blank".parse().unwrap());
    let window = WebviewWindowBuilder::new(app, format!("w-{name}"), blank)
        .window_features(features)
        .title(widget_title(name))
        // No `show` of this window ever takes the keyboard then, only `set_focus` does.
        .focused(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(name != "dock")
        // Without a taskbar button a minimized window would be lost, and Windows
        // mishandles maximizing a transparent one.
        .minimizable(false)
        .maximizable(false)
        .resizable(name != "dock")
        // Or dragging tasks and notes inside the page would not work.
        .disable_drag_drop_handler()
        // Not `visible(false)`: WebView2 then takes 5 to 15 s to start about one time in
        // five, and the main window's page is stuck in window.open all that while.
        .build();
    match window {
        Ok(window) => {
            // Nothing was drawn yet. The main window's page shows it with `show_widget`
            // once its content is there.
            let _ = window.hide();
            #[cfg(windows)]
            if let Ok(hwnd) = window.hwnd() {
                switcher::enlist(hwnd.0, name == "dock");
                icon::fit(hwnd.0);
            }
            if ghost_on(app) {
                let _ = window.set_ignore_cursor_events(true);
            }
            NewWindowResponse::Create { window }
        }
        Err(err) => {
            eprintln!("Widget window '{name}' failed: {err}");
            NewWindowResponse::Deny
        }
    }
}

/// Alt+F4 closes just this widget, and a move or resize is remembered. The main
/// window's page keeps the books for both.
fn widget_event(window: &tauri::Window, name: &str, event: &WindowEvent) {
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            // Not yet: that page first lets the widget save what is typed.
            api.prevent_close();
            let _ = window.app_handle().emit_to("main", "widget-closed", name);
        }
        WindowEvent::Moved(_)
        | WindowEvent::Resized(_)
        | WindowEvent::ScaleFactorChanged { .. } => {
            if let (Ok(at), Ok(size)) = (window.outer_position(), window.inner_size()) {
                let _ = window.app_handle().emit_to(
                    "main",
                    "widget-moved",
                    (name, at.x, at.y, size.width, size.height),
                );
            }
        }
        _ => {}
    }
}

/// In Floating mode, have the main window's page "show" or "toggle" the widget windows.
/// False in Dashboard mode.
fn ask_floating(app: &tauri::AppHandle, what: &str) -> bool {
    let on = floating_on(app);
    if on {
        // The user is here, so a reminder-only process must stay.
        if let Some(state) = app.try_state::<ReminderExitCancelled>() {
            state.0.store(true, Ordering::SeqCst);
        }
        let _ = app.emit_to("main", "floating", what);
    }
    on
}

/// Does this event on the tray icon bring Vellum up? The right button opens the menu.
fn opens_vellum(event: &TrayIconEvent) -> bool {
    matches!(
        event,
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        }
    )
}

/// Bring Vellum to the front: the widgets in Floating mode, else the dashboard.
fn show_vellum(app: &tauri::AppHandle) {
    // The user is here, so a reminder-only process must stay.
    if let Some(state) = app.try_state::<ReminderExitCancelled>() {
        state.0.store(true, Ordering::SeqCst);
    }
    if ask_floating(app, "show") {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        update_tray_text(app.clone(), "Hide Dashboard".into());
    }
}

fn floating_on(app: &tauri::AppHandle) -> bool {
    app.try_state::<Floating>()
        .is_some_and(|f| f.0.load(Ordering::SeqCst))
}

#[tauri::command]
fn set_floating(app: tauri::AppHandle, on: bool) {
    if let Some(state) = app.try_state::<Floating>() {
        state.0.store(on, Ordering::SeqCst);
    }
}

/// Physical pixels, except the logical minimum size and maximum height.
#[derive(serde::Deserialize)]
struct Place {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    min: (f64, f64),
    #[serde(rename = "maxHeight")]
    max_height: Option<f64>,
    zoom: f64,
    pin: bool,
}

fn put(window: &tauri::WebviewWindow, p: &Place) {
    let _ = window.set_zoom(p.zoom);
    let _ = window.set_min_size(Some(LogicalSize::new(p.min.0, p.min.1)));
    let _ = window.set_max_size(p.max_height.map(|h| LogicalSize::new(10_000.0, h)));
    let size = PhysicalSize::new(p.width, p.height);
    // Before the move, so the window is wholly on its new screen; and after it, as a
    // screen with another scale resizes the window by itself.
    let _ = window.set_size(size);
    let _ = window.set_position(PhysicalPosition::new(p.x, p.y));
    let _ = window.set_size(size);
}

/// Move, resize and zoom a widget window and leave it in front of or behind the others.
#[tauri::command]
fn place_widget(app: tauri::AppHandle, name: String, place: Place) {
    if let Some(window) = app.get_webview_window(&format!("w-{name}")) {
        put(&window, &place);
    }
}

/// Is the user moving or resizing one of our windows right now? Not `async`: all windows
/// belong to the main thread, which goes on serving commands while it is in that loop.
#[tauri::command]
fn is_dragging() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::{
            System::Threading::GetCurrentThreadId,
            UI::WindowsAndMessaging::{GetGUIThreadInfo, GUITHREADINFO, GUI_INMOVESIZE},
        };
        let mut info: GUITHREADINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<GUITHREADINFO>() as u32;
        GetGUIThreadInfo(GetCurrentThreadId(), &mut info) != 0 && info.flags & GUI_INMOVESIZE != 0
    }
    #[cfg(not(windows))]
    false
}

/// Show a widget window in front, at `place` if given. Only with `focus` does it get the keyboard.
#[tauri::command]
fn show_widget(app: tauri::AppHandle, name: String, place: Option<Place>, focus: bool) {
    let Some(window) = app.get_webview_window(&format!("w-{name}")) else {
        return;
    };
    let mut pin = window.is_always_on_top().unwrap_or(false);
    if let Some(p) = place {
        put(&window, &p);
        pin = p.pin;
    }
    // Win+D or Win+M may have minimized it, and it has no taskbar button.
    let _ = window.unminimize();
    let _ = window.show();
    // Switching "always on top" is what brings it to the front without activating it.
    let _ = window.set_always_on_top(!pin);
    let _ = window.set_always_on_top(pin);
    if focus {
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn hide_widgets(app: tauri::AppHandle) {
    for (_, window) in widgets(&app) {
        let _ = window.hide();
    }
}

fn widgets(app: &tauri::AppHandle) -> impl Iterator<Item = (String, tauri::WebviewWindow)> {
    app.webview_windows()
        .into_iter()
        .filter(|(label, _)| label.starts_with("w-"))
}

/// Destroy these widget windows and wait until their labels are free, so the same widget
/// can be opened again right after. `async`: the main thread has to do the destroying.
#[tauri::command(async)]
fn close_widgets(app: tauri::AppHandle, names: Vec<String>) {
    let open = || {
        names
            .iter()
            .filter_map(|n| app.get_webview_window(&format!("w-{n}")))
    };
    open().for_each(|window| {
        let _ = window.destroy();
    });
    let started = Instant::now();
    while open().next().is_some() && started.elapsed() < Duration::from_secs(5) {
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[tauri::command]
fn update_tray_text(app: tauri::AppHandle, text: String) {
    if let Some(toggle_mi) = app.try_state::<ToggleMenuItem>() {
        if let Ok(toggle) = toggle_mi.0.lock() {
            let _ = toggle.set_text(&text);
        }
    }
}

/// Forcefully kills the entire process. Called from frontend QuitModal.
/// Window state is already flushed JS-side via saveWindowState() before this
/// invoke, but we also flush here as defense-in-depth.
#[tauri::command]
fn kill_app(app: tauri::AppHandle) {
    let _ = app.save_window_state(StateFlags::POSITION | StateFlags::SIZE);
    std::process::exit(0);
}

/// End of a `--reminder` run (toast handed to Windows). Quits like `kill_app`,
/// unless the user opened Vellum meanwhile (see `ReminderExitCancelled`).
#[tauri::command]
fn reminder_exit(app: tauri::AppHandle) {
    if reminder_only(&app) {
        kill_app(app);
    }
}

/// Started only to show the deadline toast, and not opened by the user since.
fn reminder_only(app: &tauri::AppHandle) -> bool {
    app.try_state::<ReminderLaunch>().is_some_and(|r| r.0)
        && app
            .try_state::<ReminderExitCancelled>()
            .is_some_and(|s| !s.0.load(Ordering::SeqCst))
}

fn ghost_on(app: &tauri::AppHandle) -> bool {
    app.try_state::<GhostState>()
        .and_then(|s| s.0.lock().ok().map(|g| *g))
        .unwrap_or(false)
}

/// Apply ghost (click-through) mode to the main and widget windows, keeping the tray menu
/// label, the stored state, and the frontend in sync. Routed through here from
/// BOTH the frontend toggle and the tray item so they can never disagree — and
/// so the tray always has a clickable "Disable Ghost Mode" escape hatch.
fn apply_ghost_mode(app: &tauri::AppHandle, enabled: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_ignore_cursor_events(enabled);
    }
    for (_, window) in widgets(app) {
        let _ = window.set_ignore_cursor_events(enabled);
    }
    if let Some(state) = app.try_state::<GhostState>() {
        if let Ok(mut g) = state.0.lock() {
            *g = enabled;
        }
    }
    if let Some(mi) = app.try_state::<GhostMenuItem>() {
        if let Ok(item) = mi.0.lock() {
            let _ = item.set_text(if enabled {
                "Disable Ghost Mode"
            } else {
                "Enable Ghost Mode"
            });
        }
    }
    // Let the frontend reflect the new state (e.g. when toggled from the tray).
    let _ = app.emit("ghost-mode-changed", enabled);
}

/// Toggle click-through ("ghost") mode. Called from the frontend WindowControls.
#[tauri::command]
fn set_ghost_mode(app: tauri::AppHandle, enabled: bool) {
    apply_ghost_mode(&app, enabled);
}

/// Rebind the global Ghost-Mode hotkey. `accelerator` is a Tauri accelerator
/// string (e.g. "Alt+G", "CommandOrControl+Shift+K"). Unregisters the old combo,
/// registers the new one, and stores it so the handler recognizes it.
#[tauri::command]
fn set_ghost_shortcut(app: tauri::AppHandle, accelerator: String) -> Result<(), String> {
    let sc: Shortcut = accelerator
        .parse()
        .map_err(|e| format!("invalid shortcut '{accelerator}': {e:?}"))?;
    let old = app
        .try_state::<GhostShortcut>()
        .and_then(|s| s.0.lock().ok().and_then(|g| *g));
    // Only skip when the combo is really registered: if startup registration
    // failed (another app held it) the stored value is stale and must be retried.
    if old.as_ref() == Some(&sc) && app.global_shortcut().is_registered(sc) {
        return Ok(());
    }
    if let Some(o) = &old {
        let _ = app.global_shortcut().unregister(*o);
    }
    if let Err(e) = app.global_shortcut().register(sc) {
        // Keep the previous hotkey alive so a failed rebind never leaves the
        // user without a way to leave Ghost Mode.
        if let Some(o) = old {
            let _ = app.global_shortcut().register(o);
        }
        return Err(format!("'{accelerator}' is taken by another app ({e})"));
    }
    if let Some(state) = app.try_state::<GhostShortcut>() {
        if let Ok(mut g) = state.0.lock() {
            *g = Some(sc);
        }
    }
    Ok(())
}

/// Bumped by every `set_focus_alarm` call; an older alarm sees it changed and ends.
static FOCUS_ALARM: AtomicU64 = AtomicU64::new(0);

/// Emit "focus-alarm" once `delay_ms` has passed; `None` only cancels. The webview
/// ticks by itself, but Chromium may slow a hidden window's timers down to once a
/// minute, which would make the end-of-session toast late.
#[tauri::command]
fn set_focus_alarm(app: tauri::AppHandle, delay_ms: Option<u64>) {
    let id = FOCUS_ALARM.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(ms) = delay_ms else { return };
    std::thread::spawn(move || {
        // A little late on purpose, so the webview's clock has passed the end too.
        let wait = Duration::from_millis(ms.saturating_add(100));
        let started = Instant::now();
        while started.elapsed() < wait {
            std::thread::sleep((wait - started.elapsed().min(wait)).min(Duration::from_secs(1)));
            if FOCUS_ALARM.load(Ordering::SeqCst) != id {
                return;
            }
        }
        let _ = app.emit_to("main", "focus-alarm", ());
    });
}

/// Did the Windows scheduled task start this process (so it should stay hidden)?
#[tauri::command]
fn launched_for_reminder(app: tauri::AppHandle) -> bool {
    app.try_state::<ReminderLaunch>()
        .map(|r| r.0)
        .unwrap_or(false)
}

/// Did Windows start this process at sign-in (so it should wait in the tray)?
#[tauri::command]
fn launched_at_sign_in() -> bool {
    std::env::args().any(|a| a == AUTOSTART)
}

/// The sign-in entry and the scheduled task go by name, not by identifier: a test copy
/// built with another identifier must leave the installed app's alone.
pub(crate) fn owns_windows_entries(identifier: &str) -> bool {
    identifier == "com.osvaldo.vellum"
}

/// An app Windows does not know yet has nothing turned off.
#[cfg(windows)]
fn turned_off(
    setting: windows::core::Result<windows::UI::Notifications::NotificationSetting>,
) -> bool {
    setting.is_ok_and(|s| s != windows::UI::Notifications::NotificationSetting::Enabled)
}

/// Are notifications turned off in Windows, for Vellum or for all apps? The plugin says "granted" either way.
#[tauri::command(async)]
fn notifications_off(app: tauri::AppHandle) -> bool {
    #[cfg(windows)]
    {
        use windows::{core::HSTRING, UI::Notifications::ToastNotificationManager};
        let id = HSTRING::from(app.config().identifier.as_str());
        turned_off(
            ToastNotificationManager::CreateToastNotifierWithId(&id).and_then(|n| n.Setting()),
        )
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        false
    }
}

const REMINDER_TASK: &str = "Vellum Daily Reminder";

/// "HH:mm" with a valid 24-hour clock value; guards everything written into the task XML.
fn valid_hhmm(t: &str) -> bool {
    let b = t.as_bytes();
    t.is_ascii()
        && b.len() == 5
        && b[2] == b':'
        && t[..2].parse::<u8>().is_ok_and(|h| h < 24)
        && t[3..].parse::<u8>().is_ok_and(|m| m < 60)
}

/// No time limit: a Vellum opened during the reminder run stays in that process, and
/// Windows would end it. `run` ends a reminder run that hangs.
#[cfg_attr(not(windows), allow(dead_code))]
fn reminder_task_xml(exe: &str, time: &str) -> String {
    let exe = exe
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><CalendarTrigger><StartBoundary>2026-01-01T{time}:00</StartBoundary><Enabled>true</Enabled><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
  <Actions Context="Author"><Exec><Command>{exe}</Command><Arguments>--reminder</Arguments></Exec></Actions>
</Task>"#
    )
}

/// Create/replace (enabled) or delete (disabled) a per-user Windows scheduled
/// task that starts Vellum with `--reminder` every day at `time`, so the toast
/// appears even after the app was quit. Runs on battery and catches up if the PC
/// was off at that time. Installed (release) builds only: a dev exe path would
/// be wrong.
#[tauri::command]
fn set_reminder_task(app: tauri::AppHandle, enabled: bool, time: String) -> Result<(), String> {
    if cfg!(debug_assertions) || !owns_windows_entries(&app.config().identifier) {
        return Err("Only available in the installed app.".into());
    }
    #[cfg(not(windows))]
    {
        let _ = (enabled, time);
        return Err("Only available on Windows.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let run = |args: &[&str]| {
            std::process::Command::new("schtasks")
                .args(args)
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| format!("could not run schtasks: {e}"))
        };

        if !enabled {
            // Deleting a task that does not exist is fine.
            let _ = run(&["/Delete", "/TN", REMINDER_TASK, "/F"])?;
            return Ok(());
        }
        if !valid_hhmm(&time) {
            return Err(format!("invalid time '{time}'"));
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let xml = reminder_task_xml(&exe.to_string_lossy(), &time);
        // schtasks wants UTF-16 LE with a BOM.
        let mut bytes: Vec<u8> = vec![0xFF, 0xFE];
        for u in xml.encode_utf16() {
            bytes.extend_from_slice(&u.to_le_bytes());
        }
        let path = std::env::temp_dir().join("vellum-reminder-task.xml");
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
        let path_s = path.to_string_lossy().to_string();
        let out = run(&["/Create", "/TN", REMINDER_TASK, "/XML", &path_s, "/F"]);
        let _ = std::fs::remove_file(&path);
        let out = out?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }
}

const AUDIO_EXTENSIONS: [&str; 6] = ["mp3", "m4a", "ogg", "opus", "flac", "wav"];

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Album {
    name: String,
    path: String,
    tracks: Vec<Track>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Track {
    name: String,
    path: String,
    bytes: u64,
    modified: u64,
}

/// Case-insensitive, with runs of digits compared as numbers ("2 x" before "10 x").
fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    fn digits(s: &str) -> (&str, &str) {
        let end = s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
        (s[..end].trim_start_matches('0'), &s[end..])
    }
    let (la, lb) = (a.to_lowercase(), b.to_lowercase());
    let (mut x, mut y) = (la.as_str(), lb.as_str());
    loop {
        let (Some(c), Some(d)) = (x.chars().next(), y.chars().next()) else {
            // Tie-break on the originals so the order never depends on the file system.
            return x.len().cmp(&y.len()).then_with(|| a.cmp(b));
        };
        let order = if c.is_ascii_digit() && d.is_ascii_digit() {
            let ((n, rest_x), (m, rest_y)) = (digits(x), digits(y));
            (x, y) = (rest_x, rest_y);
            n.len().cmp(&m.len()).then_with(|| n.cmp(m))
        } else {
            (x, y) = (&x[c.len_utf8()..], &y[d.len_utf8()..]);
            c.cmp(&d)
        };
        if order.is_ne() {
            return order;
        }
    }
}

fn is_hidden(entry: &std::fs::DirEntry) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
        if entry
            .metadata()
            .is_ok_and(|m| m.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0)
        {
            return true;
        }
    }
    entry.file_name().to_string_lossy().starts_with('.')
}

fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| AUDIO_EXTENSIONS.iter().any(|a| a.eq_ignore_ascii_case(e)))
}

/// The visible audio files and subfolders of `dir`. `file_type` does not follow
/// links, so symlinks and junctions are neither.
fn read_folder(dir: &Path) -> std::io::Result<(Vec<Track>, Vec<std::path::PathBuf>)> {
    let (mut tracks, mut folders) = (Vec::new(), Vec::new());
    for entry in std::fs::read_dir(dir)?.map_while(Result::ok) {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if is_hidden(&entry) {
            continue;
        }
        let path = entry.path();
        if kind.is_dir() {
            folders.push(path);
        } else if kind.is_file() && is_audio(&path) {
            if let (Some(name), Some(path)) =
                (path.file_stem().and_then(|n| n.to_str()), path.to_str())
            {
                let file = entry.metadata().ok();
                tracks.push(Track {
                    name: name.into(),
                    path: path.into(),
                    bytes: file.as_ref().map_or(0, |m| m.len()),
                    modified: file.as_ref().map_or(0, music::modified),
                });
            }
        }
    }
    tracks.sort_by(|a, b| natural_cmp(&a.name, &b.name));
    Ok((tracks, folders))
}

fn album(dir: &Path, tracks: Vec<Track>) -> Option<Album> {
    if tracks.is_empty() {
        return None;
    }
    // A drive root has no file name.
    let name = dir.file_name().unwrap_or(dir.as_os_str());
    Some(Album {
        name: name.to_string_lossy().into_owned(),
        path: dir.to_str()?.into(),
        tracks,
    })
}

/// The folder itself (if it has audio) and then its direct subfolders, one level only.
fn scan_audio(folder: &Path) -> Result<Vec<Album>, String> {
    let (tracks, folders) = read_folder(folder).map_err(|_| "Folder not found")?;
    let mut albums: Vec<Album> = folders
        .iter()
        .filter_map(|dir| album(dir, read_folder(dir).ok()?.0))
        .collect();
    albums.sort_by(|a, b| natural_cmp(&a.name, &b.name));
    if let Some(root) = album(folder, tracks) {
        albums.insert(0, root);
    }
    Ok(albums)
}

/// Async so that walking a big folder never blocks the UI thread.
#[tauri::command]
async fn list_audio(app: tauri::AppHandle, folder: String) -> Result<Vec<Album>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let albums = scan_audio(Path::new(&folder))?;
        let folders = albums.iter().map(|a| a.path.as_str().into());
        app.state::<music::Music>().list(folders);
        Ok(albums)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn reminder_task_has_no_time_limit() {
        let xml = reminder_task_xml(r"C:\A & B\vellum.exe", "09:30");
        assert!(xml.contains(r"<Command>C:\A &amp; B\vellum.exe</Command>"));
        assert!(xml.contains("T09:30:00</StartBoundary>"));
        // Windows would end a Vellum the user opened during the reminder run.
        assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
    }

    #[cfg(windows)]
    #[test]
    fn notifications_are_off_only_if_windows_says_so() {
        use windows::{core::Error, UI::Notifications::NotificationSetting as Setting};
        assert!(!turned_off(Ok(Setting::Enabled)));
        assert!(turned_off(Ok(Setting::DisabledForApplication)));
        assert!(turned_off(Ok(Setting::DisabledForUser)));
        assert!(!turned_off(Err(Error::empty())));
    }

    #[test]
    fn only_a_left_click_on_the_tray_icon_opens_vellum() {
        let click = |button, button_state| TrayIconEvent::Click {
            id: "tray".into(),
            position: Default::default(),
            rect: Default::default(),
            button,
            button_state,
        };
        assert!(opens_vellum(&click(
            MouseButton::Left,
            MouseButtonState::Up
        )));
        // The press comes before the release: once per click is enough.
        assert!(!opens_vellum(&click(
            MouseButton::Left,
            MouseButtonState::Down
        )));
        // The right button is for the menu.
        assert!(!opens_vellum(&click(
            MouseButton::Right,
            MouseButtonState::Up
        )));
    }

    #[test]
    fn a_test_copy_leaves_the_windows_entries_alone() {
        assert!(owns_windows_entries("com.osvaldo.vellum"));
        assert!(!owns_windows_entries("com.vellum.floattest"));
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert!(owns_windows_entries(conf["identifier"].as_str().unwrap()));
    }

    #[test]
    fn songs_come_with_their_size_and_time() {
        let dir = TempDir::new("bytes");
        let file = std::fs::File::create(dir.0.join("a.mp3")).unwrap();
        file.set_len(5).unwrap();
        file.set_modified(std::time::UNIX_EPOCH + Duration::from_millis(1_700_000_000_123))
            .unwrap();
        let song = &scan_audio(&dir.0).unwrap()[0].tracks[0];
        assert_eq!((song.bytes, song.modified), (5, 1_700_000_000_123));
    }

    /// A folder of its own per test, removed again on drop.
    pub(crate) struct TempDir(pub(crate) PathBuf);

    impl TempDir {
        pub(crate) fn new(tag: &str) -> Self {
            let nanos = std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos();
            let dir =
                std::env::temp_dir().join(format!("vellum-{tag}-{}-{nanos}", std::process::id()));
            std::fs::create_dir(&dir).unwrap();
            TempDir(dir)
        }

        fn file(&self, rel: &str) {
            let path = self.0.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, b"x").unwrap();
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// (album name, track names) pairs.
    fn names(albums: &[Album]) -> Vec<(&str, Vec<&str>)> {
        albums
            .iter()
            .map(|a| {
                let tracks = a.tracks.iter().map(|t| t.name.as_str()).collect();
                (a.name.as_str(), tracks)
            })
            .collect()
    }

    #[test]
    fn widget_titles_tell_the_windows_apart() {
        let titles: Vec<_> = WIDGETS.iter().map(|n| widget_title(n)).collect();
        assert_eq!(
            titles[..3],
            ["Vellum - To-Do", "Vellum - Calendar", "Vellum - Notes"]
        );
        assert_eq!(titles[7], "Vellum");
    }

    #[test]
    fn only_our_own_widgets_get_a_window() {
        let home = Url::parse("http://tauri.localhost").unwrap();
        let name = |url: &str| widget_name(&Url::parse(url).unwrap(), &home).map(String::from);
        for widget in WIDGETS {
            let url = format!("http://tauri.localhost/?w={widget}");
            assert_eq!(name(&url).as_deref(), Some(widget));
        }
        for url in [
            "http://tauri.localhost/",
            "http://tauri.localhost/?w=",
            "http://tauri.localhost/?w=other",
            "http://tauri.localhost/?w=todo&x=1",
            "http://tauri.localhost/x?w=todo",
            "https://tauri.localhost/?w=todo",
            "http://tauri.localhost:81/?w=todo",
            "http://tauri.localhost.evil.com/?w=todo",
            "https://example.com/?w=todo",
            "about:blank?w=todo",
        ] {
            assert_eq!(name(url), None, "{url}");
        }
    }

    #[test]
    fn natural_order_ignores_case_and_counts_numbers() {
        let mut v = ["10 x", "b", "2 x", "A", "a10", "a9", "a010b", "a10a"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, ["2 x", "10 x", "A", "a9", "a10", "a10a", "a010b", "b"]);
    }

    #[test]
    fn lists_root_first_then_subfolders_in_natural_order() {
        let dir = TempDir::new("albums");
        for f in [
            "10 end.mp3",
            "2 start.FLAC",
            "cover.jpg",
            "Set 10/a.m4a",
            "set 2/b.ogg",
            "set 2/c.opus",
            "set 2/d.Wav",
            "set 2/deeper/too deep.mp3",
            "notes/readme.txt",
        ] {
            dir.file(f);
        }
        std::fs::create_dir(dir.0.join("empty")).unwrap();

        let albums = scan_audio(&dir.0).unwrap();

        let root = dir.0.file_name().unwrap().to_str().unwrap();
        assert_eq!(
            names(&albums),
            vec![
                (root, vec!["2 start", "10 end"]),
                ("set 2", vec!["b", "c", "d"]),
                ("Set 10", vec!["a"]),
            ]
        );
        assert_eq!(albums[0].path, dir.0.to_str().unwrap());
        assert_eq!(
            albums[1].tracks[0].path,
            dir.0.join("set 2").join("b.ogg").to_str().unwrap()
        );
    }

    #[test]
    fn missing_folder_is_an_error_and_no_audio_is_empty() {
        let dir = TempDir::new("none");
        dir.file("a.txt");
        assert!(scan_audio(&dir.0).unwrap().is_empty());
        assert_eq!(
            scan_audio(&dir.0.join("gone")).unwrap_err(),
            "Folder not found"
        );
    }

    #[cfg(windows)]
    #[test]
    fn skips_hidden_entries_and_junctions() {
        let run = |args: &[&std::ffi::OsStr]| {
            let out = std::process::Command::new("cmd")
                .arg("/C")
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success(), "{out:?}");
        };
        let dir = TempDir::new("hidden");
        let outside = TempDir::new("outside");
        outside.file("far.mp3");
        for f in ["ok.mp3", "secret.mp3", ".dot.mp3", "Private/p.mp3"] {
            dir.file(f);
        }
        for name in ["secret.mp3", "Private"] {
            run(&["attrib".as_ref(), "+h".as_ref(), dir.0.join(name).as_ref()]);
        }
        run(&[
            "mklink".as_ref(),
            "/J".as_ref(),
            dir.0.join("link").as_ref(),
            outside.0.as_ref(),
        ]);

        let albums = scan_audio(&dir.0).unwrap();

        assert_eq!(albums.len(), 1);
        assert_eq!(names(&albums)[0].1, vec!["ok"]);
    }
}
