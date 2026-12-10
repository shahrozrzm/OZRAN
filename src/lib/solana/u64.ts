/**
 * 64-bit little-endian integers on plain byte arrays.
 *
 * Buffer#readBigUInt64LE and friends exist in Node, but not in the Buffer polyfill Next.js ships to browsers (buffer
 * v5), so code shared with the browser must not use them ("e.readBigUInt64LE is not a function"). DataView works
 * everywhere. tests/unit/u64.test.ts runs these with that polyfill, and a guard there keeps the Buffer methods out of src.
 */
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export const readU64LE = (b: Uint8Array, offset = 0): bigint => view(b).getBigUint64(offset, true);
export const readI64LE = (b: Uint8Array, offset = 0): bigint => view(b).getBigInt64(offset, true);

export function writeU64LE(b: Uint8Array, value: bigint, offset = 0): void {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) throw new RangeError(`u64 out of range: ${value}`);
  view(b).setBigUint64(offset, value, true);
}
export function writeI64LE(b: Uint8Array, value: bigint, offset = 0): void {
  if (value < -(2n ** 63n) || value >= 2n ** 63n) throw new RangeError(`i64 out of range: ${value}`);
  view(b).setBigInt64(offset, value, true);
}
