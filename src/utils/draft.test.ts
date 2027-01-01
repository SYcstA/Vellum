import { beforeEach, describe, expect, it } from "vitest";
import { clearDraft, loadDraft, saveDraft } from "./draft";

const KEY = "vellum_note_draft";

beforeEach(() => localStorage.clear());

describe("note draft storage", () => {
  it("round-trips a draft", () => {
    saveDraft({ title: "Ideas", content: "<p>hi</p>" });
    expect(loadDraft()).toEqual({ title: "Ideas", content: "<p>hi</p>" });
  });

  it("takes what v0.5.3 and older stored for the plain text it was", () => {
    localStorage.setItem(KEY, JSON.stringify({ title: "Old", content: "if a<b && b>c\r\nthen <i>", parked: true }));
    expect(loadDraft()).toEqual({ title: "Old", content: "if a&lt;b &amp;&amp; b&gt;c<br>then &lt;i&gt;", parked: true });
  });

  it("leaves out the pictures in it when it is too large, and says so", () => {
    const picture = `<img alt="x" src="data:image/png;base64,${"A".repeat(2_000_000)}">`;
    expect(saveDraft({ title: "x", content: `<p>a${picture}b</p>` })).toBe(false);
    expect(loadDraft()).toEqual({ title: "x", content: "<p>ab</p>" });
    expect(saveDraft({ title: "x", content: '<p>a<img src="data:image/png;base64,AA">b</p>' })).toBe(true);
    expect(loadDraft()!.content).toContain("base64,AA");
  });

  it("returns null when nothing is saved", () => {
    expect(loadDraft()).toBeNull();
  });

  it("returns null for corrupt JSON", () => {
    localStorage.setItem(KEY, "{not json");
    expect(loadDraft()).toBeNull();
  });

  it("returns null when the stored value has the wrong shape", () => {
    localStorage.setItem(KEY, JSON.stringify({ title: 5 }));
    expect(loadDraft()).toBeNull();
  });

  it("removes the key when both fields are blank", () => {
    saveDraft({ title: "x", content: "y" });
    saveDraft({ title: "  ", content: "<p>&nbsp;</p>\n<p><br></p>" });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("clearDraft removes the key", () => {
    saveDraft({ title: "x", content: "" });
    clearDraft();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
