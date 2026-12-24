import { beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.fn((_o: unknown) => {});
const isPermissionGranted = vi.fn(async () => true);
const requestPermission = vi.fn(async () => "granted");
vi.mock("@tauri-apps/plugin-notification", () => ({ sendNotification, isPermissionGranted, requestPermission }));

const playChime = vi.fn((_kind: string, _sound: string) => {});
vi.mock("./chime", () => ({ playChime }));
const state = { reminderSoundInDnd: false };
const focus = { sound: "gong" };
vi.mock("../store/useAppStore", () => ({ useAppStore: { getState: () => state } }));
vi.mock("../store/useFocusStore", () => ({ useFocusStore: { getState: () => focus } }));

beforeEach(() => { vi.clearAllMocks(); state.reminderSoundInDnd = false; focus.sound = "gong"; });

describe("toast sound", () => {
  // Windows gets <audio silent="true"/> unless a sound is named.
  it("a deadline reminder names a sound", async () => {
    const { sendReminder } = await import("./reminderToast");
    sendReminder({ title: "Vellum", body: "2 tasks due today" });
    expect(playChime).not.toHaveBeenCalled();
    expect(sendNotification.mock.calls).toEqual([[{ title: "Vellum", body: "2 tasks due today", sound: "Default" }]]);
  });

  it.each([["gong", "gong"], ["off", "bell"]])("with the Do Not Disturb choice on, Vellum rings itself and the toast is silent (Focus sound %s)", async (chosen, rings) => {
    state.reminderSoundInDnd = true;
    focus.sound = chosen;
    const { sendReminder } = await import("./reminderToast");
    sendReminder({ title: "Vellum", body: "x" });
    expect(sendNotification.mock.calls).toEqual([[{ title: "Vellum", body: "x" }]]);
    expect(playChime.mock.calls).toEqual([["focus-done", rings]]);
  });

  it("a focus toast stays silent, the chime is its sound", async () => {
    const { notify } = await import("./notify");
    await notify("Focus done", "25 min.");
    expect(sendNotification.mock.calls).toEqual([[{ title: "Focus done", body: "25 min." }]]);
  });
});
