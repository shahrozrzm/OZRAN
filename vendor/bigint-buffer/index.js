'use strict';
/*
 * Drop-in replacement for bigint-buffer@1.1.5 (Apache-2.0), wired in through "overrides" in package.json.
 *
 * The published package ships a native addon whose toBigIntLE() can read past the end of the buffer
 * (GHSA-3gc7-fjrx-p6mg, no fixed release). Its pure-JS fallback, which browsers always use, is correct. This file
 * is that fallback, unchanged in behaviour (tests/unit/bigint-buffer.test.ts compares it with outputs recorded from
 * the original package), with no native code and no dependencies.
 */
Object.defineProperty(exports, '__esModule', { value: true });

/** Little-endian buffer → BigInt. */
function toBigIntLE(buf) {
  const reversed = Buffer.from(buf);
  reversed.reverse();
  const hex = reversed.toString('hex');
  if (hex.length === 0) return BigInt(0);
  return BigInt('0x' + hex);
}

/** Big-endian buffer → BigInt. */
function toBigIntBE(buf) {
  const hex = Buffer.from(buf).toString('hex');
  if (hex.length === 0) return BigInt(0);
  return BigInt('0x' + hex);
}

/** BigInt → little-endian buffer of `width` bytes (same truncation as the original for oversized values). */
function toBufferLE(num, width) {
  const hex = num.toString(16);
  const buffer = Buffer.from(hex.padStart(width * 2, '0').slice(0, width * 2), 'hex');
  buffer.reverse();
  return buffer;
}

/** BigInt → big-endian buffer of `width` bytes. */
function toBufferBE(num, width) {
  const hex = num.toString(16);
  return Buffer.from(hex.padStart(width * 2, '0').slice(0, width * 2), 'hex');
}

exports.toBigIntLE = toBigIntLE;
exports.toBigIntBE = toBigIntBE;
exports.toBufferLE = toBufferLE;
exports.toBufferBE = toBufferBE;
