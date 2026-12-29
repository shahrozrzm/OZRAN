import "server-only";
import { csvCell } from "@/lib/csv-cell";

export function csvResponse(filename: string, header: string[], rows: unknown[][]) {
  const body = [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" } });
}

export { csvCell };
