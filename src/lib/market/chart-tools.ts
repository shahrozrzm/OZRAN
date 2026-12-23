import type { Candle } from "./types";

/** Simple moving average of the closing price. Starts where a full window exists: nothing is guessed before it. */
export function sma(candles: Pick<Candle, "time" | "close">[], period: number): { time: number; value: number }[] {
  const out: { time: number; value: number }[] = [];
  let sum = 0;
  candles.forEach((c, i) => {
    sum += c.close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) out.push({ time: c.time, value: sum / period });
  });
  return out;
}

export type TradeMark = { time: number; side: "buy" | "sell" };

/** Puts each of the user's trades on the bar it happened in. Trades before the first bar or after the last one's end are left out. */
export function placeMarks(candles: Pick<Candle, "time">[], marks: TradeMark[]): TradeMark[] {
  if (candles.length < 2) return [];
  const step = Math.min(...candles.slice(1).map((c, i) => c.time - candles[i].time));
  const end = candles[candles.length - 1].time + step;
  return marks
    .filter((m) => m.time >= candles[0].time && m.time < end)
    .map((m) => {
      let lo = 0, hi = candles.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (candles[mid].time <= m.time) lo = mid; else hi = mid - 1; }
      return { side: m.side, time: candles[lo].time };
    })
    .sort((a, b) => a.time - b.time);
}
