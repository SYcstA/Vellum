import { beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.fn((_o: unknown) => {});
const isPermissionGranted = vi.fn(async () => true);
const requestPermission = vi.fn(async () => "granted");
vi.mock("@tauri-apps/plugin-notification", () => ({ sendNotification, isPermissionGranted, requestPermission }));

beforeEach(() => vi.clearAllMocks());

describe("toast sound", () => {
  // Windows gets <audio silent="true"/> unless a sound is named.
  it("a deadline reminder names a sound", async () => {
    const { sendReminder } = await import("./notify");
    sendReminder({ title: "Vellum", body: "2 tasks due today" });
    expect(sendNotification.mock.calls).toEqual([[{ title: "Vellum", body: "2 tasks due today", sound: "Default" }]]);
  });

  it("a focus toast stays silent, the chime is its sound", async () => {
    const { notify } = await import("./notify");
    await notify("Focus done", "25 min.");
    expect(sendNotification.mock.calls).toEqual([[{ title: "Focus done", body: "25 min." }]]);
  });
});
