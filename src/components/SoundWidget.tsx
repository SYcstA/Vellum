import { useEffect, useState } from "react";
import { useAlbumStore } from "../store/useAlbumStore";
import { useAppStore } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { useTagStore } from "../store/useTagStore";
import { MIN } from "../utils/layout";
import Bar from "./sound/Bar";
import { useLibrary } from "./sound/library";
import Panel from "./sound/Panel";
import { FormButton } from "./sound/parts";
import type { View } from "./sound/Views";
import WidgetFrame from "./WidgetFrame";

/** For an upgrade from v0.3: free of that version's own default places, else over Settings, which is mostly closed. */
const upgradePlace = () => ({ x: window.innerWidth >= 1720 ? 1330 : 100, y: 470, width: 360, height: 300 });

function SoundWidget() {
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  const bar = useSoundStore((s) => s.form === "bar");
  const note = useAlbumStore((s) => s.note);
  const lib = useLibrary();
  const [view, go] = useState<View>({ at: "songs" });
  // A drive that was missing at start may be back, and albums may have been deleted outside Vellum.
  useEffect(() => {
    if (useSoundStore.getState().missing.length > 0) void useSoundStore.getState().refresh();
    void useAlbumStore.getState().load();
  }, []);

  const albums = useSoundStore((s) => s.albums);
  const free = useAlbumStore((s) => s.paths);
  useEffect(() => { void useTagStore.getState().read(); }, [albums, free]);

  const place = bar ? "soundBar" : "sound";
  const [minWidth, minHeight] = MIN[place];
  const parts = { lib, view, go };
  return (
    <WidgetFrame name="sound" place={place} bar={bar} title="Sound" minWidth={minWidth} minHeight={minHeight} fallback={bar ? undefined : upgradePlace()} divider="border-white/8"
      headerExtra={<FormButton />} style={isLight ? ({ "--range-rest": "rgb(0 0 0 / 0.15)" } as React.CSSProperties) : undefined}>
      {(up) => <>
        <p role="status" className="sr-only">{note}</p>
        {bar ? <Bar {...parts} up={up} /> : <Panel {...parts} />}
      </>}
    </WidgetFrame>
  );
}

export default SoundWidget;
