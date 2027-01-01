import { Editor } from "@tinymce/tinymce-react";
import { linkEndingAtCaret } from "../utils/linkCaret";
import { runAppHotkeyFromEditor } from "../utils/hotkeys";
import { floating } from "../store/shared";
import { useAppStore } from "../store/useAppStore";
import { openUrl } from "@tauri-apps/plugin-opener";
import { __iconNode as disc } from "lucide-react/dist/esm/icons/disc-3.mjs";
import { __iconNode as noImage } from "lucide-react/dist/esm/icons/image-off.mjs";
import { __iconNode as music } from "lucide-react/dist/esm/icons/music.mjs";
import { __iconNode as play } from "lucide-react/dist/esm/icons/play.mjs";
import { useSheet } from "./Overlay";

// Self-hosted TinyMCE (offline, no CDN / API key).
import "tinymce/tinymce";
import "tinymce/models/dom/model";
import "tinymce/themes/silver";
import "tinymce/plugins/lists";
import "tinymce/plugins/advlist";
import "tinymce/plugins/link";
import "tinymce/plugins/autolink";
import "tinymce/plugins/searchreplace";
import "tinymce/plugins/wordcount";

import { svg } from "./editorIcons";
import "./editorSkin.css";
import contentUiCss from "tinymce/skins/ui/oxide/content.min.css?inline";
import contentCss from "tinymce/skins/content/default/content.min.css?inline";

/** Nothing in a note is fetched: the page would tell a site when the note is opened, and a \\server path would sign in there. What is in the text stays in it. */
const POLICY = "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; form-action 'none'";

type Provider = "youtube" | "ytmusic" | "spotify";

function providerOf(href: string): Provider | null {
  let host = "";
  try { host = new URL(href).hostname.toLowerCase(); } catch { return null; }
  if (host === "music.youtube.com") return "ytmusic";
  if (host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com")) return "youtube";
  if (host === "open.spotify.com" || host === "spotify.link") return "spotify";
  return null;
}

/** Stamp data-provider on recognised links so CSS can badge them. */
function tagLinks(editor: { dom: any; getBody: () => HTMLElement; undoManager: any }) {
  const anchors = editor.getBody().querySelectorAll("a[href]");
  editor.undoManager.ignore(() => {
    anchors.forEach((a) => {
      const p = providerOf(a.getAttribute("href") || "");
      if (p) { if (a.getAttribute("data-provider") !== p) a.setAttribute("data-provider", p); }
      else if (a.hasAttribute("data-provider")) a.removeAttribute("data-provider");
    });
  });
}

/** App.css does not reach into the editor's page. Everything a note can hold: also what was pasted, or written in an older version. */
const pageCss = (dark: boolean) => {
  const ink = (alpha: number) => `rgba(${dark ? "255, 255, 255" : "0, 0, 0"}, ${alpha})`;
  const badge = (provider: Provider, color: string, icon: typeof play) => `
  a[data-provider="${provider}"] { --badge: ${color}; --icon: url("data:image/svg+xml,${encodeURIComponent(svg(icon))}"); }`;
  /** Stands where something from the web is not loaded (POLICY). Drawn over it, as the text itself must stay as it is. */
  const notShown = (words: string, width: number) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28">`
    + `<rect width="${width}" height="28" rx="6" fill="${dark ? "#fff" : "#000"}" fill-opacity="0.06"/><svg x="7" y="6.5" color="${dark ? "#fff" : "#000"}" opacity="0.6">${svg(noImage)}</svg>`
    + `<text x="28" y="18" font-family="system-ui" font-size="12" fill="${dark ? "#fff" : "#000"}" fill-opacity="${dark ? 0.6 : 0.64}">${words}</text></svg>`)}")`;
  return `
  body {
    margin: 0; padding: 12px max(16px, 100% - 90ch) 16px 16px; background: transparent; color: ${ink(dark ? 0.9 : 0.88)};
    font: 14px/1.6 ${getComputedStyle(document.documentElement).getPropertyValue("--font-sans") || "system-ui"}; letter-spacing: -0.011em; overflow-wrap: anywhere;
    -webkit-font-smoothing: antialiased; caret-color: ${dark ? "#a5b4fc" : "#4338ca"};
  }
  ::selection { background: ${dark ? "rgba(129, 140, 248, 0.45)" : "rgba(79, 70, 229, 0.24)"}; color: ${dark ? "#fff" : "#000"}; }
  p, ul, ol, dl, pre, table, figure, blockquote { margin: 0 0 0.75em; }
  h1, h2, h3, h4, h5, h6 { margin: 1.2em 0 0.4em; font-size: 14px; font-weight: 600; line-height: 1.35; }
  h1 { font-size: 20px; } h2 { font-size: 17px; } h3 { font-size: 15px; }
  body > :first-child { margin-top: 0; }
  strong, b { font-weight: 600; }
  ul, ol { padding-left: 24px; } li > ul, li > ol { margin-bottom: 0; }
  li + li, li > ul, li > ol { margin-top: 0.2em; }
  li::marker { color: ${ink(dark ? 0.6 : 0.64)}; font-variant-numeric: tabular-nums; }
  .mce-content-body:not([dir=rtl]) blockquote { margin-left: 0; padding-left: 12px; border-left: 2px solid ${ink(0.2)}; color: ${ink(0.7)}; }
  code, pre { border-radius: 6px; background: ${ink(dark ? 0.08 : 0.06)}; font-family: "Cascadia Code", Consolas, monospace; font-size: 13px; }
  code { padding: 1px 4px; } pre { padding: 8px 12px; white-space: pre-wrap; } pre code { padding: 0; background: none; }
  hr { margin: 1.2em 0; border: 0; border-top: 1px solid ${ink(0.15)}; }
  .mce-content-body[data-mce-placeholder]:not(.mce-visualblocks)::before { left: 16px !important; color: ${ink(dark ? 0.6 : 0.64)}; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  img:is([srcset], :not([src^="data:"], [src^="blob:"])), picture:has(source) img { content: ${notShown("Picture from the web, not shown", 214)}; }
  img:is([srcset], :not([src^="data:"], [src^="blob:"])):not([width="0"], [width="1"], [height="0"], [height="1"]) { width: auto !important; height: auto !important; border-radius: 0; vertical-align: middle; }
  iframe, object, embed, video, audio { box-sizing: border-box; width: 176px !important; height: 28px !important; vertical-align: middle; padding: 28px 0 0; border: 0; border-radius: 0; background: ${notShown("From the web, not shown", 176)} no-repeat; }
  table { max-width: 100%; }
  table td, table th { border-color: ${ink(0.2)} !important; vertical-align: top; }
  th { font-weight: 600; text-align: left; }
  figure figcaption { color: ${ink(dark ? 0.6 : 0.64)}; font-size: 12px; }

  a { cursor: pointer; color: ${dark ? "#a5b4fc" : "#4338ca"}; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 50%, transparent); text-underline-offset: 3px; }
  a:hover { text-decoration-color: currentColor; }
  .mce-content-body a[data-mce-selected] { border-radius: 3px; background: ${ink(0.08)}; box-shadow: 0 0 0 2px ${ink(0.08)}; }
  .mce-content-body a[data-provider] {
    padding: 2px 7px 2px 5px; border-radius: 6px; background: color-mix(in srgb, var(--badge) 12%, transparent); box-shadow: none;
    color: var(--badge); font-size: 13px; font-weight: 500; text-decoration: none; -webkit-box-decoration-break: clone; box-decoration-break: clone;
  }
  .mce-content-body a[data-provider]:is(:hover, [data-mce-selected]) { background: color-mix(in srgb, var(--badge) 18%, transparent); }
  a[data-provider]::before { content: ""; display: inline-block; width: 13px; height: 13px; margin-right: 4px; vertical-align: -2px; background: currentColor; -webkit-mask: var(--icon) center / contain no-repeat; mask: var(--icon) center / contain no-repeat; }
  ${badge("youtube", dark ? "#fca5a5" : "#991b1b", play)}
  ${badge("ytmusic", dark ? "#fdba74" : "#7c2d12", disc)}
  ${badge("spotify", dark ? "#86efac" : "#14532d", music)}

  .mce-content-body .mce-match-marker { background: ${dark ? "rgba(252, 211, 77, 0.3)" : "rgba(217, 119, 6, 0.25)"}; color: inherit; }
  .mce-content-body .mce-match-marker-selected { background: ${dark ? "#fcd34d" : "#b45309"}; color: ${dark ? "#18181b" : "#fff"}; }

  ::-webkit-scrollbar { width: 8px; height: 8px; }
  ::-webkit-scrollbar-thumb { background: ${ink(dark ? 0.12 : 0.18)}; border-radius: 999px; }
  ::-webkit-scrollbar-thumb:hover { background: ${ink(dark ? 0.22 : 0.3)}; }
  ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
`;
};

type Props = {
  value: string;
  onChange: (html: string) => void;
  dark: boolean;
  /** Shown while there is no text. */
  placeholder?: string;
};

export default function RichTextEditor({ value, onChange, dark, placeholder }: Props) {
  const sheet = useSheet().backgroundColor;
  return (<>
    {/* Menus and dialogs hang outside the window, and Glass and Pure Black differ only in this. */}
    <style>{`.tox { --sheet: ${sheet}; }`}</style>
    <Editor
      // init (and its baked-in content_style text colour) is only read on mount,
      // so remount when the theme flips or the text stays the old colour.
      key={dark ? "dark" : "light"}
      licenseKey="gpl"
      value={value}
      onEditorChange={(html) => onChange(html)}
      init={{
        height: "100%",
        placeholder,
        menubar: false,
        statusbar: false,
        branding: false,
        skin: false,
        icons: "vellum",
        content_css: false,
        content_security_policy: POLICY,
        plugins: "lists advlist link autolink searchreplace wordcount",
        toolbar:
          "undo redo | bold italic underline | bullist numlist | link | removeformat",
        content_style: [
          contentCss,
          contentUiCss,
          pageCss(dark),
        ].join("\n"),

        // Link dialog: strip confusing fields, auto-prefix https://
        link_title: false,
        link_target_list: false,
        // 'https' prefixes silently; `true` pops a "add https:// prefix?" dialog.
        link_assume_external_targets: "https",
        // Right-click a link -> Link… / Open link / Remove link.
        contextmenu: "vellumlink",
        default_link_target: "_blank",
        // Show quick toolbar (URL + edit/remove) when cursor lands on a link
        link_context_toolbar: true,

        setup: (editor) => {
          // Right-click on a link: Edit link… / Open link / Remove link. (The
          // stock "link" menu only says "Link…", which reads as "insert".)
          editor.ui.registry.addMenuItem("vellumeditlink", {
            icon: "edit-block",
            text: "Edit link…",
            onAction: () => { editor.execCommand("mceLink"); },
          });
          editor.ui.registry.addContextMenu("vellumlink", {
            update: (element) => (editor.dom.getParent(element, "a[href]") ? "vellumeditlink openlink unlink" : ""),
          });

          // Override window.open inside the TinyMCE iframe so every "open link"
          // action (context toolbar button, keyboard shortcut, etc.) routes
          // through Tauri's shell opener instead of the sandboxed WebView.
          editor.on("init", () => {
            const win = editor.getWin() as Window & { open: typeof window.open };
            const open = (url?: string | URL) => {
              if (url) openUrl(String(url)).catch((err) => console.error("openUrl failed:", err));
              return null;
            };
            // The context-toolbar "Open link" button calls the OUTER window.open,
            // which does nothing in the Tauri webview — patch both windows.
            win.open = open;
            window.open = open;
            tagLinks(editor);
          });

          // Find and Replace hangs from the text's right edge and is wider than the text in a small window: bring it back inside.
          editor.on("OpenWindow", () => {
            const box = document.querySelector<HTMLElement>(".tox-dialog-inline")?.parentElement;
            if (!box) return;
            document.body.scrollLeft = document.body.scrollTop = 0; // the focus on its field had moved the whole window
            const { left, top, right, bottom } = box.firstElementChild!.getBoundingClientRect();
            box.style.left = `${box.offsetLeft - Math.max(0, Math.min(left, right + 8 - innerWidth))}px`;
            box.style.top = `${box.offsetTop - Math.max(0, Math.min(top, bottom + 8 - innerHeight))}px`;
          });

          // A plain click on a link opens it in the default browser / app.
          // (Edit a link via right-click -> Link, the toolbar Link button, or Ctrl+K
          // with the cursor placed on it using the keyboard.)
          editor.on("click", (e) => {
            const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
            if (!a) return;
            e.preventDefault();
            const href = a.getAttribute("href");
            if (href && /^(https?:|mailto:)/i.test(href)) openUrl(href).catch((err) => console.error("openUrl failed:", err));
          });

          // Neither do presses and focus, which put the widget in front of the others.
          if (!floating) editor.on("mousedown focus", () => useAppStore.getState().toFront("notes"));

          // Key presses in this iframe never reach the window, so forward the app
          // hotkeys (New note, ...) ourselves. Ctrl+F stays TinyMCE's Find & Replace.
          editor.on("keydown", (e) => {
            if (runAppHotkeyFromEditor(e)) e.preventDefault();
          });

          // Typing at the very end of a link must NOT grow the link (it would swallow
          // the rest of the sentence). Put the typed character in a plain text node
          // right after it. Edit a link via right-click -> Link, or Ctrl+K.
          editor.on("keydown", (e) => {
            if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
            const a = linkEndingAtCaret(editor.selection.getRng());
            if (!a) return;
            e.preventDefault();
            const doc = a.ownerDocument;
            const text = doc.createTextNode(e.key);
            editor.undoManager.transact(() => {
              a.after(text);
              const r = doc.createRange();
              r.setStart(text, text.length);
              r.collapse(true);
              editor.selection.setRng(r);
            });
            editor.nodeChanged();
            editor.dispatch("input"); // lets the React wrapper report the new content
          });

          // Recognise YouTube / YouTube Music / Spotify links and badge them.
          editor.on("SetContent input change NodeChange", () => tagLinks(editor));
        },
      }}
    />
  </>);
}
