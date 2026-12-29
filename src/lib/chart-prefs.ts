import type { Timeframe } from "@/lib/market/types";

/** How a price chart is drawn. */
export const CHART_MODES = ["candles", "line", "area"] as const;
export type ChartMode = (typeof CHART_MODES)[number];
/** Offered as the default in the settings; a chart that does not support the choice falls back to 1h. */
export const DEFAULT_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d", "1w"];
