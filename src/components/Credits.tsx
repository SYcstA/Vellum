import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import SOUNDS from "../assets/sounds/credits.json";
import { FREE_ALBUMS, LICENCE_URLS, RELEASED } from "../utils/albums";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";
/** Also what left the list: it may still be on disk, and then it needs its credit. */
const MUSIC = FREE_ALBUMS.map(({ id, name, tracks }) => ({ id, name, songs: [...tracks, ...(RELEASED[id] ?? []).filter((r) => !tracks.some((t) => t.title === r.title))] }));
const TABS = ["Music", "Sounds", "Libraries"] as const;

function Link({ href, children }: { href: string; children: string }) {
  return (
    <button role="link" className={`underline underline-offset-2 rounded cursor-pointer hover:text-white/90 ${RING}`} title={href}
      onClick={() => openUrl(href).catch((err) => console.error("openUrl failed:", err))}>
      {children}
    </button>
  );
}

/** Nearly a megabyte, so it is fetched only when asked for. */
function Libraries() {
  const [text, setText] = useState("");
  useEffect(() => {
    import("../../THIRD-PARTY-LICENSES.txt?raw").then((m) => setText(m.default), () => setText("Could not load"));
  }, []);
  return <pre className="whitespace-pre-wrap font-mono text-[10px]">{text || "Loading"}</pre>;
}

/** Who made the music, the ambient sounds and the libraries. */
function Credits() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Music");
  return (
    <div className="h-full flex flex-col text-[11px] leading-snug text-white/70">
      <div className="sound-tabs shrink-0 mb-2 mr-2">
        {TABS.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}
            className={`flex-1 select-none font-medium px-2 py-1 rounded-lg transition-colors cursor-pointer ${RING} ${tab === t ? "bg-white/10 text-white/90" : "text-white/60 hover:text-white/90"}`}>
            {t}
          </button>
        ))}
      </div>
      {/* A new element per list, so each one starts at its top. */}
      <div key={tab} className="flex-1 min-h-0 overflow-y-auto select-text cursor-text [overflow-wrap:anywhere]" tabIndex={0} role="region" aria-label="Credits">
        {tab === "Music" && MUSIC.map((a) => (
          <section key={a.id} className="pb-4">
            <h4 className="pb-0.5 text-xs font-semibold text-white/90">{a.name}</h4>
            <ul>
              {a.songs.map((t) => (
                <li key={t.title} className="pt-1.5">
                  "{t.title}" by {t.artist} · <Link href={t.source}>Source</Link> · <Link href={LICENCE_URLS[t.licence]}>{t.licence}</Link> · levelled, converted to AAC
                </li>
              ))}
            </ul>
          </section>
        ))}
        {tab === "Sounds" && (
          <ul>
            {SOUNDS.map((s) => (
              <li key={s.file} className="pb-1.5">
                {s.name}: "{s.title}" by {s.author} · <Link href={s.source}>Source</Link> · <Link href={s.licenceUrl}>{s.licence}</Link> · {s.changes}
              </li>
            ))}
          </ul>
        )}
        {tab === "Libraries" && <Libraries />}
      </div>
    </div>
  );
}

export default Credits;
