"use client";
/** The city for devices that cannot draw it: one shape per stop, layered in CSS 3D. No canvas, almost no work. */
import { cn } from "@/lib/utils";

const HEX = "M50 0 95 25v50L50 100 5 75V25zM50 13 17 31.500v37L50 87l33-18.500v-37zM50 30l18 10v20L50 70 32 60V40z";
const CANDLES = [[4, 58, 20], [20, 46, 24], [36, 52, 18], [52, 34, 26], [68, 38, 20], [84, 16, 30]];
const SHAPES: { front: string; side: string; path: string }[] = [
  { front: "#ff5a36", side: "#b5321a", path: HEX },
  { front: "#ffffff", side: "#2b62d9", path: "M50 3a47 47 0 1 0 .01 0zm0 7a40 40 0 1 1-.01 0zM50 24l22 13v26L50 76 28 63V37z" },
  { front: "#ffffff", side: "#c2331a", path: "M50 2c15 13 20 31 20 47 0 12-3 21-7 28H37c-4-7-7-16-7-28 0-16 5-34 20-47zm0 30a8 8 0 1 0 .01 0zM28 50C16 57 13 69 14 82l16-9zM72 50c12 7 15 19 14 32l-16-9zM42 81h16l-8 18z" },
  { front: "#4dffab", side: "#17805a", path: CANDLES.map(([x, y, h]) => `M${x} ${y}h12v${h}H${x}zM${x + 4.5} ${y - 9}h3v9h-3zM${x + 4.5} ${y + h}h3v9h-3z`).join("") },
  { front: "#ffffff", side: "#c98a12", path: "M50 6 96 32H4zM8 82h84v9H8zM14 72h72v7H14zM16 36h11v33H16zM35 36h11v33H35zM54 36h11v33H54zM73 36h11v33H73z" },
];
const LAYERS = 9;

export function CityLight({ stop, moving }: { stop: number; moving: boolean }) {
  return (
    <div className={cn("city-light", !moving && "city-light-still")}>
      {SHAPES.map((s, i) => (
        <div key={i} className="city-shape" data-on={i === stop || undefined}>
          {Array.from({ length: LAYERS }, (_, k) => (
            <svg key={k} viewBox="0 0 100 100" style={{ transform: `translateZ(${(k - LAYERS / 2) * 5}px)` }}>
              <path d={s.path} fillRule="evenodd" fill={k === LAYERS - 1 ? s.front : s.side} />
            </svg>
          ))}
        </div>
      ))}
    </div>
  );
}
