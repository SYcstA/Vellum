import { useState, useEffect } from "react";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { sendReminder } from "../utils/reminderToast";
import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { useTagStore } from "../store/useTagStore";
import { X, Check, ScrollText, Trash2 } from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import { parseTimePart } from "../utils/timePart";
import { exportBackup, pickBackup, importBackup } from "../store/backupIO";
import type { BackupV1 } from "../store/backup";
import { acceleratorFromEvent, describeShortcut, DEFAULT_GHOST_SHORTCUT, DEFAULT_NOTE_NEW_KEY, DEFAULT_NOTE_SEARCH_KEY } from "../utils/shortcut";
import { tidyFloating } from "../utils/floatWindows";
import { tidyDashboard } from "../utils/widgets";
import { SIZES } from "../utils/zoom";
import WidgetFrame, { isFloating } from "./WidgetFrame";

/**
 * One row of the Shortcuts list: label + where it works, a click-to-rebind key
 * box and Reset. `apply` saves the new combo and
 * throws if it can't (taken by another app, duplicate, ...); the old one then
 * stays in force.
 */
function ShortcutRow({ label, hint, value, defaultValue, apply, isLight }: {
  label: string; hint: string; value: string; defaultValue: string;
  apply: (acc: string) => Promise<void>; isLight: boolean;
}) {
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");

  const save = async (acc: string) => {
    try {
      await apply(acc);
      setError("");
      setCapturing(false);
      setPreview("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  // Esc cancels; otherwise build the accelerator from the pressed combo and show
  // the held modifiers live so the user sees what is being captured.
  const capture = async (e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation(); // keep the window-level app hotkeys from also firing
    if (e.key === "Escape") { setCapturing(false); setPreview(""); setError(""); return; }
    const r = acceleratorFromEvent(e.nativeEvent);
    setPreview(r.preview);
    if (r.error) { setError(r.error); return; }
    if (r.acc) await save(r.acc);
  };

  const sub = isLight ? "text-gray-400" : "text-white/30";
  const small = `text-[10px] font-medium transition-colors px-2 py-1.5 rounded-lg border ${isLight ? "bg-gray-100 text-gray-500 border-gray-300 hover:text-gray-800" : "bg-white/5 text-white/50 border-white/10 hover:text-white/90 hover:border-white/30"}`;
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0">
          <p className={`text-xs ${isLight ? "text-gray-700" : "text-white/80"}`}>{label}</p>
          <p className={`text-[10px] ${sub}`}>{hint}</p>
        </div>
        <button
          onKeyDown={capturing ? capture : undefined}
          onClick={() => { setCapturing(true); setError(""); setPreview(""); }}
          onBlur={() => { setCapturing(false); setPreview(""); }}
          title="Click, then press the new combo (Esc to cancel)"
          className={`min-w-24 text-xs font-medium transition-colors px-2 py-1.5 rounded-lg border ${capturing ? "bg-indigo-500/30 text-indigo-200 border-indigo-400/60" : `${isLight ? "bg-gray-100 text-gray-700 border-gray-300 hover:border-gray-400" : "bg-white/5 text-white/70 border-white/10 hover:border-white/30"}`}`}
        >
          <span className="font-mono">{capturing ? (preview || "Press keys…") : describeShortcut(value)}</span>
        </button>
        {!capturing && value !== defaultValue && (
          <button onClick={() => save(defaultValue)} title={`Reset to ${describeShortcut(defaultValue)}`} className={small}>Reset</button>
        )}
      </div>
      {error && <p className="text-[10px] text-red-400 mt-1">{error}</p>}
    </div>
  );
}

/**
 * Typed 24-hour time ("HH" : "mm"). A native <input type="time"> follows the
 * Windows locale (12 h), so this is two small number boxes. Commits on blur or
 * Enter; anything invalid snaps back to the saved value.
 */
function TimePartInput({ value, max, label, disabled, onCommit, cls }: {
  value: string; max: number; label: string; disabled: boolean; onCommit: (v: string) => void; cls: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const ok = parseTimePart(draft, max);
    if (ok) onCommit(ok);
    else setDraft(value);
  };
  return (
    <input
      value={draft} disabled={disabled} inputMode="numeric" maxLength={2} aria-label={label}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
      onBlur={commit}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className={`${cls} w-9 text-center`}
    />
  );
}

function TimeSelect24({ value, disabled, onChange, isLight }: {
  value: string; disabled: boolean; onChange: (hhmm: string) => void; isLight: boolean;
}) {
  const [h, m] = value.split(":");
  const cls = `text-xs font-mono px-1 py-2 rounded-lg border outline-none disabled:opacity-40 ${isLight ? "bg-gray-100 text-gray-700 border-gray-300" : "bg-white/5 text-white/80 border-white/10"}`;
  return (
    <div className="flex items-center gap-1" title="Reminder time, 24-hour. Type the hour and minute.">
      <TimePartInput value={h} max={23} label="Hour" disabled={disabled} onCommit={(v) => onChange(`${v}:${m}`)} cls={cls} />
      <span className={isLight ? "text-gray-500" : "text-white/40"}>:</span>
      <TimePartInput value={m} max={59} label="Minute" disabled={disabled} onCommit={(v) => onChange(`${h}:${v}`)} cls={cls} />
    </div>
  );
}

function SettingsWidget() {
  const toggleSettings = useAppStore((s) => s.toggleSettings);
  const isLogOpen = useAppStore((s) => s.isLogOpen);
  const toggleLog = useAppStore((s) => s.toggleLog);
  const displayMode = useAppStore((s) => s.displayMode);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);
  const uiSize = useAppStore((s) => s.uiSize);
  const setUiSize = useAppStore((s) => s.setUiSize);
  const fitToScreen = useAppStore((s) => s.fitToScreen);
  const setFitToScreen = useAppStore((s) => s.setFitToScreen);
  const resetAllData = useAppStore((s) => s.resetAllData);
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);
  const setWidgetThemeColor = useAppStore((s) => s.setWidgetThemeColor);
  const widgetOpacity = useAppStore((s) => s.widgetOpacity);
  const setWidgetOpacity = useAppStore((s) => s.setWidgetOpacity);
  const wallpaperPath = useAppStore((s) => s.wallpaperPath);
  const setWallpaperPath = useAppStore((s) => s.setWallpaperPath);
  const ghostShortcut = useAppStore((s) => s.ghostShortcut);
  const setGhostShortcut = useAppStore((s) => s.setGhostShortcut);
  const noteNewKey = useAppStore((s) => s.noteNewKey);
  const setNoteNewKey = useAppStore((s) => s.setNoteNewKey);
  const noteSearchKey = useAppStore((s) => s.noteSearchKey);
  const setNoteSearchKey = useAppStore((s) => s.setNoteSearchKey);

  const applyGhost = async (acc: string) => {
    await invoke("set_ghost_shortcut", { accelerator: acc });
    setGhostShortcut(acc);
  };
  // In-app (Notes) keys are matched by Vellum itself, so no OS registration:
  // just refuse the Win key (not seen by the matcher) and clashes with the sibling key.
  const applyNoteKey = async (acc: string, other: string, save: (a: string) => void, otherLabel: string) => {
    if (acc.includes("Super")) throw new Error("The Win key can't be used for in-app shortcuts.");
    if (acc === other) throw new Error(`Already used by "${otherLabel}".`);
    save(acc);
  };

  const handleTidy = () => {
    if (displayMode === "floating") tidyFloating().catch((err) => console.error("Tidying up failed:", err));
    else tidyDashboard();
  };

  const remindersEnabled = useAppStore((s) => s.remindersEnabled);
  const setRemindersEnabled = useAppStore((s) => s.setRemindersEnabled);
  const reminderTime = useAppStore((s) => s.reminderTime);
  const reminderWhenClosed = useAppStore((s) => s.reminderWhenClosed);
  const reminderLeadDays = useAppStore((s) => s.reminderLeadDays);
  const setReminderLeadDays = useAppStore((s) => s.setReminderLeadDays);
  const setReminderWhenClosed = useAppStore((s) => s.setReminderWhenClosed);
  const reminderSoundInDnd = useAppStore((s) => s.reminderSoundInDnd);
  const setReminderSoundInDnd = useAppStore((s) => s.setReminderSoundInDnd);
  const setReminderTime = useAppStore((s) => s.setReminderTime);
  const [reminderError, setReminderError] = useState("");
  const [pendingImport, setPendingImport] = useState<BackupV1 | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [autoStartEnabled, setAutoStartEnabled] = useState(false);
  const handleBrowseWallpaper = async () => {
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }],
      });
      if (typeof selected === "string") setWallpaperPath(selected);
    } catch (err) {
      console.error("Wallpaper selection failed:", err);
    }
  };

  // Sync the toggle to the plugin's real state every time the widget opens —
  // covers cases where the user enabled autostart via OS or a previous session.
  useEffect(() => {
    isEnabled()
      .then(setAutoStartEnabled)
      .catch((err) => console.error("isEnabled() failed:", err));
  }, []);

  const handleToggleAutoStart = async () => {
    try {
      if (autoStartEnabled) await disable();
      else await enable();
      // Re-query authoritative state — never trust the optimistic flip alone.
      const actual = await isEnabled();
      setAutoStartEnabled(actual);
    } catch (err) {
      console.error("Autostart toggle failed:", err);
      // Resync on failure too.
      try { setAutoStartEnabled(await isEnabled()); }
      catch (resyncErr) { console.error("Autostart resync failed:", resyncErr); }
    }
  };

  const [reminderInfo, setReminderInfo] = useState("");
  const lastSent = (() => { try { return localStorage.getItem("vellum_last_reminder"); } catch { return null; } })();
  const lastCheck = (() => { try { return localStorage.getItem("vellum_reminder_status"); } catch { return null; } })();

  // Separates "Windows is not showing Vellum's toasts" from "no task qualified today".
  const handleTestNotification = async () => {
    try {
      const ok = (await isPermissionGranted()) || (await requestPermission()) === "granted";
      if (!ok) { setReminderError("Notifications are blocked for Vellum."); return; }
      sendReminder({ title: "Vellum", body: "Test: your deadline reminders will look like this." });
      setReminderError("");
      setReminderInfo("Test sent. If nothing appeared: Windows Settings → System → Notifications → turn on Vellum, and switch Do Not Disturb / Focus off, or add Vellum there under Set priority notifications.");
    } catch (err) {
      setReminderError(String(err));
    }
  };

  const handleToggleWhenClosed = async () => {
    try {
      await invoke("set_reminder_task", { enabled: !reminderWhenClosed, time: reminderTime });
      setReminderWhenClosed(!reminderWhenClosed);
      setReminderError("");
    } catch (err) {
      setReminderError(String(err));
    }
  };

  const handleToggleReminders = async () => {
    if (remindersEnabled) { setRemindersEnabled(false); return; }
    try {
      const ok = (await isPermissionGranted()) || (await requestPermission()) === "granted";
      if (!ok) { setReminderError("Notifications are blocked. Allow them for Vellum in Windows Settings."); return; }
      setReminderError("");
      setRemindersEnabled(true);
    } catch (err) {
      setReminderError(String(err));
    }
  };

  const handleExport = async () => {
    setBackupBusy(true);
    try {
      const path = await exportBackup();
      if (path) setBackupMsg({ ok: true, text: `Exported to ${path}` });
    } catch (err) {
      setBackupMsg({ ok: false, text: `Export failed: ${String(err)}` });
    } finally {
      setBackupBusy(false);
    }
  };

  // Parse + validate first; nothing is touched until the user confirms.
  const handlePickImport = async () => {
    setBackupBusy(true);
    try {
      const picked = await pickBackup();
      if (picked) { setPendingImport(picked.backup); setBackupMsg(null); }
    } catch (err) {
      setBackupMsg({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    const backup = pendingImport;
    setPendingImport(null);
    if (!backup) return;
    setBackupBusy(true);
    try {
      const safetyPath = await importBackup(backup);
      setBackupMsg({ ok: true, text: `Imported. Previous data saved to ${safetyPath}` });
    } catch (err) {
      setBackupMsg({ ok: false, text: `Import failed: ${String(err)}. Data may be incomplete; restore from the backups folder in the app data directory.` });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleFactoryReset = async () => {
    // First: a floating Settings window may be closed before the wipe is done.
    useFocusStore.getState().reset();
    void useTagStore.getState().forget();
    await resetAllData();
    setShowResetConfirm(false);
    toggleSettings();
  };

  const isLight = widgetThemeColor === "light";
  const textPrimary = isLight ? "text-gray-900" : "text-white/90";
  const textSecondary = isLight ? "text-gray-500" : "text-white/50";
  // Wallpaper, tidying and see-through widgets belong to the Dashboard.
  const inFloating = displayMode === "floating" || isFloating();
  const choice = (on: boolean) => `flex-1 text-xs font-medium transition-colors px-2 py-1.5 rounded-lg border ${on ? "bg-indigo-500/30 text-indigo-200 border-indigo-400/40" : `${isLight ? "bg-gray-100 text-gray-600 border-gray-300" : "bg-white/5 text-white/60 border-white/10"} hover:border-white/30`}`;

  return (
    <>
      <WidgetFrame name="settings" title="Settings" minWidth={280} minHeight={260} fallback={{ x: 50, y: 480, width: 320, height: 300 }} titleClass={textPrimary}
        // A floating window already has its own Close button.
        headerExtra={isFloating() ? null : <button onClick={toggleSettings} className={`${isLight ? "text-gray-500 hover:text-gray-800" : "text-white/40 hover:text-white/80"} transition-colors flex items-center`} title="Close"><X size={14} strokeWidth={2} /></button>}>
          <div className="flex-1 p-4 space-y-4 overflow-y-auto">
            {/* Display mode */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Display</p>
              <div className="flex gap-1" role="group" aria-label="Display">
                {(["dashboard", "floating"] as const).map((mode) => (
                  <button key={mode} aria-pressed={displayMode === mode} onClick={() => setDisplayMode(mode)}
                    className={`${choice(displayMode === mode)} outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}>
                    {mode === "dashboard" ? "Dashboard" : "Floating"}
                  </button>
                ))}
              </div>
            </div>
            {/* Size */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Size</p>
              <div className="flex gap-1" role="group" aria-label="Size">
                {SIZES.map((size) => (
                  <button key={size} aria-pressed={uiSize === size} onClick={() => setUiSize(size)}
                    className={`${choice(uiSize === size)} !px-0 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}>
                    {size}x
                  </button>
                ))}
              </div>
              <button role="switch" aria-checked={fitToScreen} onClick={() => setFitToScreen(!fitToScreen)} title="Keep the same share of the screen on another monitor"
                className={`mt-1.5 w-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-2 rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${fitToScreen ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : isLight ? "bg-gray-100 text-gray-600 border-gray-300" : "bg-white/5 text-white/60 border-white/10 hover:border-white/30"}`}>
                {fitToScreen && <Check size={13} strokeWidth={2.5} />}Fit to screen
              </button>
            </div>
            {/* Widget Theme */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Widget Theme</p>
              <div className="flex gap-1">
                {(["dark", "light", "pure-black"] as const).map((c) => (
                  <button key={c} onClick={() => setWidgetThemeColor(c)}
                    className={choice(widgetThemeColor === c)}>
                    {c === "dark" ? "Glass" : c === "light" ? "Light" : "Pure Black"}
                  </button>
                ))}
              </div>
              <button onClick={handleTidy} className={`mt-1.5 w-full text-xs font-medium transition-colors px-3 py-2 rounded-lg border ${isLight ? "bg-gray-100 text-gray-700 border-gray-300 hover:border-gray-400" : "bg-white/5 text-white/70 border-white/10 hover:border-white/30"}`}>
                Tidy up widgets
              </button>
            </div>
            {/* Widget Opacity */}
            {!inFloating && (
              <div>
                <p className={`text-xs ${textSecondary} mb-2`}>Widget Opacity</p>
                <input type="range" min={0.1} max={1.0} step={0.05} value={widgetOpacity} onChange={(e) => setWidgetOpacity(Number(e.target.value))} className="w-full accent-indigo-500" title="Adjust widget opacity" />
                <div className="flex justify-between text-[10px] mt-0.5"><span className={isLight ? "text-gray-400" : "text-white/30"}>Transparent</span><span className={`font-mono ${textPrimary}`}>{Math.round(widgetOpacity * 100)}%</span><span className={isLight ? "text-gray-400" : "text-white/30"}>Solid</span></div>
              </div>
            )}
            {/* Wallpaper */}
            {!inFloating && (
              <div>
                <p className={`text-xs ${textSecondary} mb-2`}>Wallpaper</p>
                <div className="flex gap-1.5">
                  <button onClick={handleBrowseWallpaper} className={`flex-1 text-xs font-medium transition-colors px-3 py-2 rounded-lg border ${isLight ? "bg-gray-100 text-gray-700 border-gray-300 hover:border-gray-400" : "bg-white/5 text-white/70 border-white/10 hover:border-white/30"}`}>
                    {wallpaperPath ? "Change Image…" : "Choose Image…"}
                  </button>
                  {wallpaperPath && (
                    <button onClick={() => setWallpaperPath(null)} title="Remove custom wallpaper" className={`text-xs font-medium transition-colors px-3 py-2 rounded-lg border ${isLight ? "bg-gray-100 text-gray-500 border-gray-300 hover:text-gray-800" : "bg-white/5 text-white/50 border-white/10 hover:text-white/90 hover:border-white/30"}`}>
                      Reset
                    </button>
                  )}
                </div>
                {wallpaperPath && (
                  <p className={`text-[10px] mt-1.5 truncate ${isLight ? "text-gray-400" : "text-white/30"}`} title={wallpaperPath}>{wallpaperPath}</p>
                )}
              </div>
            )}
            {/* Autostart */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Startup</p>
              <button onClick={handleToggleAutoStart} className={`w-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-2 rounded-lg border ${autoStartEnabled ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : `${isLight ? "bg-gray-100 text-gray-600 border-gray-300" : "bg-white/5 text-white/60 border-white/10 hover:border-white/30"}`}`}>
                {autoStartEnabled && <Check size={13} strokeWidth={2.5} />}Launch on System Startup
              </button>
            </div>
            {/* Shortcuts */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Shortcuts</p>
              <div className="space-y-2.5">
                <ShortcutRow label="Ghost Mode" hint="Anywhere · click-through on/off" value={ghostShortcut} defaultValue={DEFAULT_GHOST_SHORTCUT} apply={applyGhost} isLight={isLight} />
                <ShortcutRow label="New note" hint="While Notes is open" value={noteNewKey} defaultValue={DEFAULT_NOTE_NEW_KEY} apply={(acc) => applyNoteKey(acc, noteSearchKey, setNoteNewKey, "Search notes")} isLight={isLight} />
                <ShortcutRow label="Search notes" hint="While Notes is open" value={noteSearchKey} defaultValue={DEFAULT_NOTE_SEARCH_KEY} apply={(acc) => applyNoteKey(acc, noteNewKey, setNoteSearchKey, "New note")} isLight={isLight} />
              </div>
              <p className={`text-[10px] mt-1 ${isLight ? "text-gray-400" : "text-white/30"}`}>Click a key box, then press the new combo. Esc cancels.</p>
            </div>
            {/* Deadline reminders */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Deadline Reminder</p>
              <div className="flex gap-1.5">
                <button onClick={handleToggleReminders} className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-2 rounded-lg border ${remindersEnabled ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : `${isLight ? "bg-gray-100 text-gray-600 border-gray-300" : "bg-white/5 text-white/60 border-white/10 hover:border-white/30"}`}`}>
                  {remindersEnabled && <Check size={13} strokeWidth={2.5} />}Daily summary
                </button>
                <TimeSelect24 value={reminderTime} disabled={!remindersEnabled} onChange={setReminderTime} isLight={isLight} />
              </div>
              {remindersEnabled && (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className={`text-[11px] ${isLight ? "text-gray-600" : "text-white/60"}`}>Also include tasks due within</span>
                  <div className="flex items-center gap-1">
                    <TimePartInput value={String(reminderLeadDays).padStart(2, "0")} max={30} label="Days ahead" disabled={false}
                      onCommit={(v) => setReminderLeadDays(Number(v))}
                      cls={`text-xs font-mono px-1 py-1.5 rounded-lg border outline-none ${isLight ? "bg-gray-100 text-gray-700 border-gray-300" : "bg-white/5 text-white/80 border-white/10"}`} />
                    <span className={`text-[11px] ${isLight ? "text-gray-600" : "text-white/60"}`}>days</span>
                  </div>
                </div>
              )}
              {remindersEnabled && (
                <button onClick={handleToggleWhenClosed} className={`mt-1.5 w-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-1.5 rounded-lg border ${reminderWhenClosed ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : `${isLight ? "bg-gray-100 text-gray-600 border-gray-300" : "bg-white/5 text-white/60 border-white/10 hover:border-white/30"}`}`}>
                  {reminderWhenClosed && <Check size={13} strokeWidth={2.5} />}Also remind when Vellum is closed
                </button>
              )}
              {remindersEnabled && (
                <button role="switch" aria-checked={reminderSoundInDnd} onClick={() => setReminderSoundInDnd(!reminderSoundInDnd)}
                  className={`mt-1.5 w-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-1.5 rounded-lg border ${reminderSoundInDnd ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : isLight ? "bg-gray-100 text-gray-600 border-gray-300" : "bg-white/5 text-white/60 border-white/10 hover:border-white/30"}`}>
                  {reminderSoundInDnd && <Check size={13} strokeWidth={2.5} />}Play sound in Do Not Disturb
                </button>
              )}
              {remindersEnabled && (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className={`text-[10px] ${isLight ? "text-gray-400" : "text-white/30"}`}>
                    Last notification: {lastSent ?? "none yet"}
                  </span>
                  <button onClick={handleTestNotification} className={`text-[10px] font-medium px-2 py-1 rounded-lg border transition-colors ${isLight ? "bg-gray-100 text-gray-600 border-gray-300 hover:text-gray-800" : "bg-white/5 text-white/60 border-white/10 hover:text-white/90 hover:border-white/30"}`}>Send test</button>
                </div>
              )}
              {remindersEnabled && lastCheck && (
                <p className={`text-[10px] mt-1 break-words ${isLight ? "text-gray-400" : "text-white/30"}`}>Last check: {lastCheck}</p>
              )}
              {reminderInfo && <p className={`text-[10px] mt-1 ${isLight ? "text-gray-500" : "text-white/50"}`}>{reminderInfo}</p>}
              <p className={`text-[10px] mt-1 ${isLight ? "text-gray-400" : "text-white/30"}`}>
                Time is 24-hour: hour on the left, minute on the right. One toast a day for tasks due or past due. {reminderWhenClosed ? "A Windows scheduled task wakes Vellum in the background at that time, even after Quit." : "Works while Vellum is running (the tray counts)."}
              </p>
              {reminderError && <p className="text-[10px] text-red-400 mt-1">{reminderError}</p>}
            </div>
            {/* Backup */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Backup</p>
              <div className="flex gap-1.5">
                {([["Export…", handleExport], ["Import…", handlePickImport]] as const).map(([label, fn]) => (
                  <button key={label} onClick={fn} disabled={backupBusy}
                    className={`flex-1 text-xs font-medium transition-colors px-3 py-2 rounded-lg border disabled:opacity-50 ${isLight ? "bg-gray-100 text-gray-700 border-gray-300 hover:border-gray-400" : "bg-white/5 text-white/70 border-white/10 hover:border-white/30"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {backupMsg && (
                <p className={`text-[10px] mt-1 break-all ${backupMsg.ok ? (isLight ? "text-gray-500" : "text-white/50") : "text-red-400"}`}>{backupMsg.text}</p>
              )}
            </div>
            <button aria-pressed={isLogOpen} onClick={toggleLog} className={`${choice(isLogOpen)} w-full flex items-center justify-center gap-1.5 !py-2 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}>
              <ScrollText size={13} strokeWidth={1.75} />Activity Log
            </button>
            {/* Danger Zone */}
            <div>
              <p className={`text-xs ${textSecondary} mb-2`}>Danger Zone</p>
              <button onClick={() => setShowResetConfirm(true)} className="w-full flex items-center justify-center gap-1.5 text-xs font-medium text-red-300 bg-red-500/20 hover:bg-red-500/30 transition-colors px-3 py-2 rounded-lg border border-red-500/30"><Trash2 size={13} strokeWidth={1.75} /> Factory Reset — Delete All Data</button>
            </div>
          </div>
      </WidgetFrame>
      <ConfirmModal
        open={pendingImport !== null}
        title="Import backup"
        message={pendingImport
          ? `This replaces ALL current data with the file's ${pendingImport.tasks.length} tasks, ${pendingImport.notes.length} notes, ${pendingImport.categories.length} tags, ${pendingImport.logs.length} log entries (exported ${pendingImport.exportedAt.slice(0, 10)}). Your current data is saved to a safety copy first.`
          : ""}
        confirmLabel="Replace data"
        confirmTone="primary"
        onConfirm={handleConfirmImport}
        onCancel={() => setPendingImport(null)}
      />
      <ConfirmModal open={showResetConfirm} title="Factory Reset" message="Are you sure you want to delete ALL data? This action cannot be undone." confirmLabel="Delete Everything" onConfirm={handleFactoryReset} onCancel={() => setShowResetConfirm(false)} />
    </>
  );
}

export default SettingsWidget;