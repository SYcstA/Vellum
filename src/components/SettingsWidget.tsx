import { useState, useEffect, type ReactNode, useRef } from "react";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getVersion } from "@tauri-apps/api/app";
import { create } from "zustand";
import { shared } from "../store/shared";
import { invoke } from "@tauri-apps/api/core";
import { notificationsOff, TURNED_OFF } from "../utils/notify";
import { sendReminder } from "../utils/reminderToast";
import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { X, Trash2 } from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import { parseTimePart } from "../utils/timePart";
import { dailyCopy, exportBackup, importBackup, lastDailyCopy, pickBackup, resetEverything, showBackups } from "../store/backupIO";
import type { BackupV1 } from "../store/backup";
import { acceleratorFromEvent, describeShortcut, DEFAULT_GHOST_SHORTCUT, DEFAULT_NOTE_NEW_KEY, DEFAULT_NOTE_SEARCH_KEY } from "../utils/shortcut";
import { tidyFloating } from "../utils/floatWindows";
import { tidyDashboard } from "../utils/widgets";
import { dayName, useLocalToday } from "../utils/date";
import { newerVersion, RELEASE_PAGE } from "../utils/update";
import { SIZES } from "../utils/zoom";
import SecondCopy from "./SecondCopy";
import { HEADING, IconButton, Message, NUMBER, percent, PLAIN, QUIET, Slider, SMALL, SOFT, SOFT_DANGER, Switch, Tabs } from "./ui";
import WidgetFrame, { isFloating } from "./WidgetFrame";

/** `aside` is what the whole group is about: its value, or its one or two buttons. */
function Group({ name, aside, children }: { name: string; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h3 className={HEADING}>{name}</h3>
        {aside && <div className="shrink-0 -my-1 flex items-center gap-1.5">{aside}</div>}
      </div>
      {children && <div className="mt-2 space-y-1.5">{children}</div>}
    </section>
  );
}

const PAGES = [["look", "Look"], ["general", "General"], ["reminders", "Reminders"], ["data", "Data"]] as const;
/** The open page: kept while the app runs, not saved. */
const usePage = shared("useSettingsPage", () => create(() => ({ page: "look" as (typeof PAGES)[number][0] })));

const NOTE = "text-[11px] leading-snug text-white/60 break-words";
const ERROR = "text-[11px] leading-snug text-red-300 break-words";

/**
 * One row of the Shortcuts list: label + where it works, a click-to-rebind key
 * box and Reset. `apply` saves the new combo and
 * throws if it can't (taken by another app, duplicate, ...); the old one then
 * stays in force.
 */
function ShortcutRow({ label, hint, value, defaultValue, apply }: {
  label: string; hint: string; value: string; defaultValue: string;
  apply: (acc: string) => Promise<void>;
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

  const keys = capturing ? preview || "Press keys…" : describeShortcut(value);
  return (
    <div>
      {/* Long keys go below the name instead of squeezing it. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex-1 basis-28">
          <p className="text-xs text-white/90">{label}</p>
          <p className="text-[11px] leading-snug text-white/60">{hint}</p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {!capturing && value !== defaultValue && (
            <button onClick={() => save(defaultValue)} title={`Reset to ${describeShortcut(defaultValue)}`} aria-label={`Reset ${label}`} className={`${PLAIN} ${SMALL} !px-2 shrink-0`}>Reset</button>
          )}
          <button
            onKeyDown={capturing ? capture : undefined}
            onClick={() => { setCapturing(true); setError(""); setPreview(""); }}
            onBlur={() => { setCapturing(false); setPreview(""); }}
            title="Click, then press the new combo (Esc to cancel)" aria-label={`${label}: ${keys}`}
            className={`${capturing ? `${SOFT} border border-indigo-400` : QUIET} ${SMALL} shrink-0 min-w-24 tabular-nums`}
          >
            {keys}
          </button>
        </div>
      </div>
      {error && <p role="alert" className={`mt-1 ${ERROR}`}>{error}</p>}
    </div>
  );
}

/**
 * Typed 24-hour time ("HH" : "mm"). A native <input type="time"> follows the
 * Windows locale (12 h), so this is two small number boxes. Commits on blur or
 * Enter; anything invalid snaps back to the saved value.
 */
function TimePartInput({ value, max, label, onCommit }: {
  value: string; max: number; label: string; onCommit: (v: string) => void;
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
      value={draft} inputMode="numeric" maxLength={2} aria-label={label}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
      onBlur={commit}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className={NUMBER}
    />
  );
}

function TimeSelect24({ value, onChange }: {
  value: string; onChange: (hhmm: string) => void;
}) {
  const [h, m] = value.split(":");
  return (
    <div className="flex items-center gap-1" title="Reminder time, 24-hour. Type the hour and minute.">
      <TimePartInput value={h} max={23} label="Hour" onCommit={(v) => onChange(`${v}:${m}`)} />
      <span className="text-white/60">:</span>
      <TimePartInput value={m} max={59} label="Minute" onCommit={(v) => onChange(`${h}:${v}`)} />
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

  const askFirst = useFocusStore((s) => s.askFirst);
  const setAskFirst = useFocusStore((s) => s.setAskFirst);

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

  const notesDone = useAppStore((s) => s.notesDone);
  const setNotesDone = useAppStore((s) => s.setNotesDone);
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
  const today = useLocalToday();
  const [lastCopy, setLastCopy] = useState<string | null>(null);
  const copyFailed = useAppStore((s) => s.copyFailed);
  const copiesMade = useAppStore((s) => s.copiesMade);
  useEffect(() => { void lastDailyCopy().then(setLastCopy); }, [copyFailed, copiesMade]);
  /** The question before a factory reset, and the second one if there can be no copy. */
  const [resetAsk, setResetAsk] = useState<"first" | "no copy" | null>(null);
  const [resetError, setResetError] = useState("");
  const [autoStartEnabled, setAutoStartEnabled] = useState(false);
  const [autoStartError, setAutoStartError] = useState("");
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
      setAutoStartError(actual === autoStartEnabled ? "Could not be changed: Windows did not take it." : "");
    } catch (err) {
      console.error("Autostart toggle failed:", err);
      setAutoStartError(`Could not be changed: ${String(err)}`);
      // Resync on failure too.
      try { setAutoStartEnabled(await isEnabled()); }
      catch (resyncErr) { console.error("Autostart resync failed:", resyncErr); }
    }
  };

  const [reminderInfo, setReminderInfo] = useState("");
  const lastSent = (() => { try { return localStorage.getItem("vellum_last_reminder"); } catch { return null; } })();
  const lastCheck = (() => { try { return localStorage.getItem("vellum_reminder_status"); } catch { return null; } })();

  // Separates "Windows is not showing Vellum's toasts" from "no task qualified today".
  /** Says so if Windows shows no notifications of Vellum: what is sent would just not appear. */
  const blocked = async () => {
    const off = await notificationsOff();
    setReminderError(off ? TURNED_OFF : "");
    if (off) setReminderInfo("");
    return off;
  };
  // They may be turned off long after the summary was switched on. Coming back from Windows Settings gives a focus.
  useEffect(() => {
    if (!remindersEnabled && !reminderWhenClosed) return;
    const look = () => void notificationsOff().then((off) => setReminderError((now) => (off ? TURNED_OFF : now === TURNED_OFF ? "" : now)));
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [remindersEnabled, reminderWhenClosed]);
  const handleTestNotification = async () => {
    try {
      if (await blocked()) return;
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
      if (await blocked()) return;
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
      setBackupMsg({ ok: false, text: `Could not export. Choose another folder and try again. (${String(err)})` });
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
      setBackupMsg({ ok: false, text: `Import failed, nothing was changed: ${String(err)}` });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleFactoryReset = async (anyway: boolean) => {
    setResetAsk(null);
    setResetError("");
    try {
      if (await resetEverything(anyway)) toggleSettings();
      else setResetAsk("no copy");
    } catch (err) {
      setResetError(`Factory Reset failed, nothing was deleted: ${String(err)}`);
    }
  };

  const [version, setVersion] = useState("");
  useEffect(() => { getVersion().then(setVersion, (err) => console.error("getVersion failed:", err)); }, []);
  /** What the last check said: a newer version, or null for none. */
  const [update, setUpdate] = useState<"not asked" | "checking" | "failed" | { newer: string | null }>("not asked");
  const answer = useRef<HTMLDivElement>(null);
  // It comes below the last line, out of sight.
  useEffect(() => { if (update !== "not asked" && update !== "checking") answer.current?.scrollIntoView?.({ block: "nearest" }); }, [update]);
  const handleCheckUpdate = async () => {
    setUpdate("checking");
    try {
      setUpdate({ newer: await newerVersion(version) });
    } catch (err) {
      console.error("Update check failed:", err);
      setUpdate("failed");
    }
  };

  const page = usePage((s) => s.page);
  // Wallpaper, tidying and see-through widgets belong to the Dashboard.
  const inFloating = displayMode === "floating" || isFloating();
  return (
    <>
      <WidgetFrame name="settings" title="Settings" minWidth={280} minHeight={260} fallback={{ x: 50, y: 480, width: 320, height: 300 }}
        // A floating window already has its own Close button.
        headerExtra={!isFloating() && <IconButton icon={X} name="Close" small onClick={toggleSettings} />}>
          <div className="shrink-0 px-4 pt-2.5">
            <Tabs label="Settings pages" className="max-w-md [&>button]:!px-0.5" value={page} onChange={(page) => usePage.setState({ page })} options={PAGES} />
          </div>
          {/* A scroll of its own for every page. */}
          <div key={page} className="flex-1 overflow-y-auto pl-4 pr-2 pt-3 pb-4 [scrollbar-gutter:stable] fade-end">
            <div className="max-w-md space-y-4">
              {page === "look" && <>
                <Group name="Display">
                  <Tabs label="Display" value={displayMode} onChange={setDisplayMode} options={[["dashboard", "Dashboard"], ["floating", "Floating"]]} />
                  <button onClick={handleTidy} className={`${QUIET} ${SMALL}`}>Tidy up widgets</button>
                  {/* It opens a window: a pressed button for screen readers, not a setting. */}
                  <Switch on={isLogOpen} onChange={toggleLog} role={undefined} aria-checked={undefined} aria-pressed={isLogOpen} row>Activity Log</Switch>
                </Group>
                <Group name="Size">
                  <Tabs label="Size" className="[&>button]:!px-0" value={uiSize} onChange={setUiSize} options={SIZES.map((size) => [size, `${size}x`] as const)} />
                  <Switch on={fitToScreen} onChange={setFitToScreen} title="Keep the same share of the screen on another monitor" row>Fit to screen</Switch>
                </Group>
                <Group name="Widget Theme">
                  <Tabs label="Widget Theme" className="[&>button]:!px-1" value={widgetThemeColor} onChange={setWidgetThemeColor} options={[["dark", "Glass"], ["light", "Light"], ["pure-black", "Pure Black"]]} />
                </Group>
                {!inFloating && (
                  <Group name="Widget Opacity" aside={<span className="text-xs tabular-nums text-white/80">{percent(widgetOpacity)}</span>}>
                    <Slider min={0.1} max={1} step={0.05} value={widgetOpacity} onChange={(e) => setWidgetOpacity(Number(e.target.value))} className="level block w-full" aria-label="Widget opacity" title="Adjust widget opacity" />
                    <div className="!mt-0.5 flex justify-between text-[11px] text-white/60"><span>Transparent</span><span>Solid</span></div>
                  </Group>
                )}
                {!inFloating && (
                  <Group name="Wallpaper" aside={
                    <>
                      {wallpaperPath && <button onClick={() => setWallpaperPath(null)} title="Remove custom wallpaper" className={`${PLAIN} ${SMALL} !px-2`}>Reset</button>}
                      <button onClick={handleBrowseWallpaper} className={`${QUIET} ${SMALL}`}>{wallpaperPath ? "Change Image…" : "Choose Image…"}</button>
                    </>
                  }>
                    {wallpaperPath && <p className="text-[11px] text-white/60 truncate" title={wallpaperPath}>{wallpaperPath}</p>}
                  </Group>
                )}
              </>}
              {page === "general" && <>
                <Group name="Startup">
                  <Switch on={autoStartEnabled} onChange={handleToggleAutoStart} row>Launch on System Startup</Switch>
                  {autoStartError && <p role="alert" className={ERROR}>{autoStartError}</p>}
                </Group>
                <Group name="Focus">
                  <Switch on={askFirst} onChange={setAskFirst} row>Ask before focusing on a task</Switch>
                </Group>
                <Group name="Notes">
                  <p className="text-xs text-white/90">When linked tasks are done</p>
                  <Tabs label="When linked tasks are done" value={notesDone} onChange={setNotesDone} options={[["ask", "Ask"], ["archive", "Archive"], ["keep", "Keep"]]} />
                </Group>
                <Group name="Shortcuts">
                  <div className="space-y-2.5">
                    <ShortcutRow label="Ghost Mode" hint="Anywhere · click-through on/off" value={ghostShortcut} defaultValue={DEFAULT_GHOST_SHORTCUT} apply={applyGhost} />
                    <ShortcutRow label="New note" hint="While Notes is open" value={noteNewKey} defaultValue={DEFAULT_NOTE_NEW_KEY} apply={(acc) => applyNoteKey(acc, noteSearchKey, setNoteNewKey, "Search notes")} />
                    <ShortcutRow label="Search notes" hint="While Notes is open" value={noteSearchKey} defaultValue={DEFAULT_NOTE_SEARCH_KEY} apply={(acc) => applyNoteKey(acc, noteNewKey, setNoteSearchKey, "New note")} />
                  </div>
                  <p className={NOTE}>Click a key box, then press the new combo. Esc cancels.</p>
                </Group>
                <Group name={`Vellum ${version}`} aside={<button onClick={handleCheckUpdate} disabled={!version || update === "checking"} className={`${QUIET} ${SMALL}`}>Check for updates</button>}>
                  {update !== "not asked" && update !== "checking" && <div ref={answer}>{update === "failed" ? <Message wrong>Could not check for updates. Try again later.</Message>
                    : update.newer ? <Message action={["Open download page", () => { openUrl(RELEASE_PAGE).catch((err) => console.error("openUrl failed:", err)); }]}>{`Version ${update.newer} is available.`}</Message>
                    : <Message>You have the latest version.</Message>}</div>}
                </Group>
              </>}
              {page === "reminders" && <>
                <Group name="Deadline Reminder" aside={<TimeSelect24 value={reminderTime} onChange={setReminderTime} />}>
                  <Switch on={remindersEnabled} onChange={handleToggleReminders} row>Daily summary</Switch>
                  {remindersEnabled && (
                    <>
                      <div className="flex items-center justify-between gap-2 text-xs text-white/90">
                        Also include tasks due within
                        <div className="shrink-0 flex items-center gap-1.5">
                          <TimePartInput value={String(reminderLeadDays).padStart(2, "0")} max={30} label="Days ahead" onCommit={(v) => setReminderLeadDays(Number(v))} />
                          days
                        </div>
                      </div>
                      <p className={NOTE}>Last summary: {lastSent ?? "none yet"}</p>
                      {lastCheck && <p className={NOTE}>Last check: {lastCheck}</p>}
                    </>
                  )}
                  {/* Also for tasks with a "Remind on" day, which come without the summary. */}
                  <Switch on={reminderWhenClosed} onChange={handleToggleWhenClosed} row>Also remind when Vellum is closed</Switch>
                  <Switch on={reminderSoundInDnd} onChange={setReminderSoundInDnd} row>Play sound in Do Not Disturb</Switch>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-white/90">See and hear a reminder</span>
                    <button onClick={handleTestNotification} className={`${QUIET} ${SMALL}`}>Send test</button>
                  </div>
                  {reminderInfo && <p role="status" className="text-[11px] leading-snug text-white/90">{reminderInfo}</p>}
                  <p className={NOTE}>
                    Time is 24-hour: hour on the left, minute on the right. One toast a day for tasks due or past due. Tasks with a "Remind on" day come at this time too, also without the summary. {reminderWhenClosed ? "A Windows scheduled task wakes Vellum in the background at that time, even after Quit." : "Works while Vellum is running (the tray counts)."}
                  </p>
                  {reminderError && <p role="alert" className={ERROR}>{reminderError}</p>}
                </Group>
              </>}
              {page === "data" && <>
                <Group name="Backup" aside={([["Export…", handleExport], ["Import…", handlePickImport]] as const).map(([label, fn]) => (
                  <button key={label} onClick={fn} disabled={backupBusy} className={`${QUIET} ${SMALL}`}>{label}</button>
                ))}>
                  {backupMsg && <p role={backupMsg.ok ? "status" : "alert"} className={`${backupMsg.ok ? NOTE : ERROR} !break-all`}>{backupMsg.text}</p>}
                  <div className="flex items-center justify-between gap-2">
                    <span className={`${NOTE} tabular-nums`}>Last automatic copy: {lastCopy ? `${dayName(lastCopy.slice(0, 10), today)}, ${lastCopy.slice(11)}` : "none yet"}</span>
                    <button onClick={() => showBackups().catch((err) => setBackupMsg({ ok: false, text: `The folder could not be opened: ${String(err)}` }))} className={`${QUIET} ${SMALL}`}>Open folder</button>
                  </div>
                  {copyFailed !== undefined && <Message wrong action={["Try again", () => void dailyCopy().catch(() => {})]}>{`Today's copy could not be saved: ${copyFailed}`}</Message>}
                  <p className={NOTE}>Vellum saves a copy of all data once a day and keeps the last 7.</p>
                  <SecondCopy />
                </Group>
                <Group name="Danger Zone">
                  <button onClick={() => setResetAsk("first")} className={`${SOFT_DANGER} ${SMALL} !bg-red-500/15 hover:!bg-red-500/25`}><Trash2 size={13} strokeWidth={1.75} />Factory Reset — Delete All Data</button>
                  {resetError && <p role="alert" className={ERROR}>{resetError}</p>}
                </Group>
              </>}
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
      <ConfirmModal careful open={resetAsk === "first"} title="Factory Reset" message="Are you sure you want to delete ALL data? A copy is saved in the backups folder first." confirmLabel="Delete Everything" onConfirm={() => void handleFactoryReset(false)} onCancel={() => setResetAsk(null)} />
      <ConfirmModal careful open={resetAsk === "no copy"} title="No copy was saved" message="The copy of your data could not be saved. Nothing was deleted yet. Without a copy this cannot be undone." confirmLabel="Delete without a copy" onConfirm={() => void handleFactoryReset(true)} onCancel={() => setResetAsk(null)} />
    </>
  );
}

export default SettingsWidget;