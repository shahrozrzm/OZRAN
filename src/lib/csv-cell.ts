/** RFC 4180 quoting plus spreadsheet formula-injection guard (cells starting with = + - @ tab CR). */
export function csvCell(v: unknown) {
  let s = v instanceof Date ? v.toISOString() : String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
