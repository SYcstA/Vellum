import type { ReactNode } from "react";
import { FAVORITES } from "../../store/useSoundStore";

/** Dark at the top, light at the bottom, and a small scene. */
type Art = [top: string, bottom: string, scene: ReactNode];

const dots = (points: [number, number, number][], fill: string, opacity = 1) =>
  points.map(([cx, cy, r]) => <circle key={`${cx} ${cy}`} cx={cx} cy={cy} r={r} fill={fill} opacity={opacity} />);
const boxes = (list: [number, number, number, number][], fill: string, rx = 0) =>
  list.map(([x, y, width, height]) => <rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} rx={rx} fill={fill} />);
const line = (d: string, stroke: string, strokeWidth: number, opacity = 1) =>
  <path d={d} fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} />;

/* Drawn on 64 x 64. A tile shows the middle 48 of the height, with a button at its right top. */
const ART: Record<string, Art> = {
  [FAVORITES]: ["#8f5f24", "#d9a751", <>
    {dots([[11, 20, 1.3], [53, 45, 1.6], [16, 49, 1], [49, 17, 1]], "#fff1cc", 0.7)}
    <path d="M32 14.5l5.3 10.9 12 1.7-8.7 8.4 2.1 11.9L32 41.8l-10.7 5.6 2.1-11.9-8.7-8.4 12-1.7z" fill="#fff1cc" stroke="#fff1cc" strokeWidth="2.5" strokeLinejoin="round" />
  </>],
  "lounge": ["#5a3044", "#a8637a", <>
    <path d="M23 21L4 64h56L41 21z" fill="#ffd9a0" opacity="0.2" />
    {line("M32 0v13", "#2e1722", 1.6)}
    <path d="M21 22c1-7 5-10 11-10s10 3 11 10z" fill="#f2c188" />
    <path d="M22 32h20L32 43z" fill="#fff" opacity="0.92" />
    {line("M32 43v9.5M26 52.5h12", "#fff", 2, 0.92)}
    <circle cx="35" cy="35.4" r="2.1" fill="#7d9b58" />
  </>],
  "late-night-lounge": ["#1f2348", "#676ba6", <>
    {dots([[45, 18, 1.2], [53, 29, 0.9], [38, 27, 0.8], [10, 15, 0.9], [49, 39, 1]], "#f7ecc6", 0.9)}
    <path d="M27 13a12.5 12.5 0 1 0 9.5 20.5A12 12 0 0 1 27 13z" fill="#f7e6b4" />
    <path d="M0 49q15-10 31-2t33-5v22H0z" fill="#3a3e72" />
    <path d="M0 56q18-7 36-1t28-2v11H0z" fill="#262a55" />
  </>],
  "sunny-beats": ["#c9673f", "#f0b45c", <>
    <circle cx="32" cy="35" r="18" fill="#ffe3a3" opacity="0.28" />
    <circle cx="32" cy="35" r="12" fill="#ffe9b3" />
    <path d="M0 38h64v26H0z" fill="#2f7f86" />
    {line("M22 43h20M26 48h12M24 53h16", "#ffe9b3", 1.8, 0.75)}
  </>],
  "city-nights": ["#1b2c49", "#5b87a8", <>
    <circle cx="15" cy="17" r="4.5" fill="#f5e6bd" />
    {boxes([[5, 34, 13, 30], [36, 29, 12, 35]], "#294565")}
    {boxes([[17, 24, 14, 40], [47, 36, 13, 28], [29, 42, 10, 22]], "#14233b")}
    {boxes([[20, 28, 3, 3], [25, 28, 3, 3], [25, 34, 3, 3], [20, 40, 3, 3], [25, 46, 3, 3], [8, 38, 3, 3], [12, 44, 3, 3], [40, 33, 3, 3], [50, 40, 3, 3], [54, 46, 3, 3], [32, 46, 3, 3]], "#ffd98a", 0.6)}
  </>],
  "acoustic-morning": ["#a56f3e", "#e0b67c", <>
    <circle cx="33" cy="32" r="17" fill="none" stroke="#7a4a26" strokeWidth="1.4" />
    <circle cx="33" cy="32" r="13" fill="#3b2415" />
    {line("M0 24h64M0 29.3h64M0 34.6h64M0 40h64", "#fdf0d8", 1.1, 0.85)}
    <rect x="6" y="19" width="5" height="26" rx="1.5" fill="#4b2d19" />
  </>],
  "deep-focus": ["#173f42", "#4b9489", <>
    <circle cx="32" cy="35" r="25" fill="#dff3e4" opacity="0.07" />
    <circle cx="32" cy="35" r="17" fill="#dff3e4" opacity="0.09" />
    {line("M16 38v-4a16 16 0 0 1 32 0v4", "#e6f4e6", 3.6)}
    {boxes([[12, 34, 10, 16], [42, 34, 10, 16]], "#e6f4e6", 4.5)}
    {boxes([[19, 35.5, 4, 13], [41, 35.5, 4, 13]], "#e39a6b", 2)}
  </>],
  "quiet-piano": ["#4e567c", "#a3abc9", <>
    <path d="M48 12C31 13 19 25 18 44c13 1 21-5 23-12l-5 .5 7-5.500C46 22 48 17 48 12z" fill="#f4f3fb" opacity="0.94" />
    {line("M42 19C32 27 22 38 16 53", "#6a729a", 1.5)}
  </>],
  "cafe-jazz": ["#4a2b21", "#a8745a", <>
    {line("M26 26q-4-4 0-8t0-7M36 26q-4-4 0-8t0-7", "#f8e3cb", 2, 0.6)}
    <path d="M43 34h3.500a5.5 5.5 0 0 1 0 11H42" fill="none" stroke="#f8e9d8" strokeWidth="2.8" />
    <path d="M17 31h27v9a11 11 0 0 1-11 11h-5a11 11 0 0 1-11-11z" fill="#f8e9d8" />
    <ellipse cx="30.5" cy="54" rx="18" ry="2.2" fill="#2c1711" opacity="0.6" />
  </>],
  "lofi": ["#3f2f5b", "#a17cc0", <>
    <rect x="10" y="17" width="44" height="30" rx="4" fill="#f0dfca" />
    <path d="M14 21h36v5H14z" fill="#e08e76" />
    <rect x="17" y="28.5" width="30" height="10" rx="5" fill="#3f2f5b" />
    {dots([[23, 33.5, 3.3], [41, 33.5, 3.3]], "#f0dfca")}
    {dots([[23, 33.5, 1.2], [41, 33.5, 1.2]], "#3f2f5b")}
    <path d="M20 47l2.5-5h19l2.5 5z" fill="#b89f88" />
  </>],
  "lofi-chill": ["#33513f", "#93b592", <>
    {line("M32 43V24M32 36q-7-1-10-6M32 33q6-1 10-7", "#274131", 1.8)}
    <path d="M32 27c-6-3-7-9-3-15 6 3 8 9 3 15zM23 32c-7 1-11-2-13-8 7-1 12 2 13 8zM41 28c0-6 4-10 11-10 1 7-4 11-11 10z" fill="#d3e5b4" />
    <path d="M22 41h20l-2.5 14h-15z" fill="#d08a62" />
    <path d="M20.5 40h23v4.500h-23z" fill="#e3a57e" />
  </>],
  "piano": ["#2c3442", "#7f90a8", <>
    {boxes([[-1, 22, 12.4, 44], [12.4, 22, 12.4, 44], [25.8, 22, 12.4, 44], [39.2, 22, 12.4, 44], [52.6, 22, 12.4, 44]], "#f3f1ea", 1.5)}
    {boxes([[8, 20, 7.6, 22], [21.4, 20, 7.6, 22], [48.2, 20, 7.6, 22]], "#222936", 1.5)}
    <path d="M0 17h64v5H0z" fill="#a4504c" />
  </>],
  "christmas": ["#5b2530", "#b8685d", <>
    {dots([[11, 18, 1.4], [18, 31, 1.1], [51, 26, 1.2], [47, 14, 1], [55, 42, 1.4], [9, 42, 1.2]], "#fff", 0.8)}
    <path d="M32 14l9 13h-4l8 11h-4.500l7.5 11H16l7.5-11H19l8-11h-4z" fill="#2f6650" />
    {dots([[29, 27, 1.5], [36, 34, 1.5], [27, 40, 1.5], [38, 45, 1.5]], "#ffd98a")}
    <circle cx="32" cy="13.5" r="2.6" fill="#ffd98a" />
    <path d="M0 51q16-6 32-2t32-1v16H0z" fill="#f6eeee" />
  </>],
};

/** What is the user's own is a record; its colour stays the same for an album. */
const LABELS = [["#39466b", "#8896bd"], ["#4c3b57", "#a187ad"], ["#2c5058", "#79a6b0"], ["#54432f", "#b0946f"], ["#3a5238", "#8bab86"], ["#5a3643", "#b87f90"]];
function artOf(id = ""): Art {
  if (ART[id]) return ART[id];
  const [top, bottom] = LABELS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % LABELS.length];
  return [top, bottom, <>
    <circle cx="32" cy="32" r="21" fill="#17181f" />
    {[17.5, 14, 10.5].map((r) => <circle key={r} cx="32" cy="32" r={r} fill="none" stroke="#fff" strokeWidth="0.7" opacity="0.16" />)}
    <path d="M32 32L20 16.500A19.5 19.5 0 0 1 28 12.800zM32 32l12 15.500a19.5 19.5 0 0 1-8 3.700z" fill="#fff" opacity="0.13" />
    <circle cx="32" cy="32" r="7.5" fill={bottom} />
    <circle cx="32" cy="32" r="1.5" fill="#17181f" />
  </>];
}
/** The light an album throws on the player. */
export const tintOf = (id: string | undefined) => (id === undefined ? "transparent" : artOf(id)[1]);

/** `picture`, or without one a scene drawn in code. `id` may be a path. */
function Cover({ id, className = "", faded = false, picture }: { id?: string; className?: string; faded?: boolean; picture?: string }) {
  const [top, bottom, scene] = artOf(id);
  return (
    <span aria-hidden="true" className={`sound-cover shrink-0 ${faded ? "is-faded" : ""} ${className}`} style={{ background: `linear-gradient(170deg, ${top}, ${bottom})` }}>
      {picture ? <img src={picture} alt="" draggable={false} className="block w-full h-full object-cover" /> : <svg viewBox="0 0 64 64" preserveAspectRatio="xMidYMid slice" focusable="false">{scene}</svg>}
    </span>
  );
}

export default Cover;
