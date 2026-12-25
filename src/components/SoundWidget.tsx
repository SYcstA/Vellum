import { useEffect, useState } from "react";
import { useAlbumStore } from "../store/useAlbumStore";
import { useAppStore } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { MIN } from "../utils/layout";
import Bar from "./sound/Bar";
import { tintOf } from "./sound/Cover";
import { useLibrary } from "./sound/library";
import Panel from "./sound/Panel";
import { FormButton } from "./sound/parts";
import type { View } from "./sound/Views";
import WidgetFrame from "./WidgetFrame";

/** For an upgrade from v0.3: free of that version's own default places, else over Settings, which is mostly closed. */
const upgradePlace = () => ({ x: window.innerWidth >= 1720 ? 1330 : 100, y: 470, width: 360, height: 300 });

function SoundWidget() {
  const theme = useAppStore((s) => s.widgetThemeColor);
  const bar = useSoundStore((s) => s.form === "bar");
  const note = useAlbumStore((s) => s.note);
  const lib = useLibrary();
  const [view, go] = useState<View>({ at: "songs" });
  // A drive that was missing at start may be back, and albums may have been deleted outside Vellum.
  useEffect(() => {
    if (useSoundStore.getState().missing.length > 0) void useSoundStore.getState().refresh();
    void useAlbumStore.getState().load();
  }, []);

  const place = bar ? "soundBar" : "sound";
  const [minWidth, minHeight] = MIN[place];
  const parts = { lib, view, go };
  return (
    <WidgetFrame name="sound" place={place} bar={bar} title="Sound" minWidth={minWidth} minHeight={minHeight} fallback={bar ? undefined : upgradePlace()} divider="border-white/8"
      headerExtra={<FormButton />} style={{ isolation: "isolate", "--sound-tint": tintOf(lib.current?.id), "--sound-light": { "pure-black": "22%", light: "27%", dark: "32%" }[theme] } as React.CSSProperties}>
      {(up) => <>
        <p role="status" className="sr-only">{note}</p>
        {!bar && <span aria-hidden="true" className="sound-wash" />}
        {bar ? <Bar {...parts} up={up} /> : <Panel {...parts} />}
      </>}
    </WidgetFrame>
  );
}

export default SoundWidget;
