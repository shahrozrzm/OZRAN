import { PublicKey, TransactionInstruction, SystemProgram } from "@solana/web3.js";
import bs58 from "bs58";
import { METADATA_PROGRAM_ID } from "./constants";

/**
 * Minimal, dependency-free encoder/decoder for the Metaplex Token Metadata program
 * (CreateMetadataAccountV3 = 33, UpdateMetadataAccountV2 = 15). Unit-tested.
 */
export const METADATA_PROGRAM = new PublicKey(METADATA_PROGRAM_ID);

export function metadataPda(mint: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("metadata"), METADATA_PROGRAM.toBuffer(), mint.toBuffer()], METADATA_PROGRAM)[0];
}

class Writer {
  private parts: Buffer[] = [];
  u8(v: number) { this.parts.push(Buffer.from([v])); return this; }
  u16(v: number) { const b = Buffer.alloc(2); b.writeUInt16LE(v); this.parts.push(b); return this; }
  bool(v: boolean) { return this.u8(v ? 1 : 0); }
  str(s: string) { const d = Buffer.from(s, "utf8"); const l = Buffer.alloc(4); l.writeUInt32LE(d.length); this.parts.push(l, d); return this; }
  pubkey(p: PublicKey) { this.parts.push(p.toBuffer()); return this; }
  none() { return this.u8(0); }
  buf() { return Buffer.concat(this.parts); }
}

export interface DataV2 { name: string; symbol: string; uri: string; sellerFeeBasisPoints?: number }

function writeDataV2(w: Writer, d: DataV2) {
  w.str(d.name).str(d.symbol).str(d.uri).u16(d.sellerFeeBasisPoints ?? 0);
  w.none(); // creators
  w.none(); // collection
  w.none(); // uses
}

export function createMetadataV3Instruction(p: { mint: PublicKey; mintAuthority: PublicKey; payer: PublicKey; updateAuthority: PublicKey; data: DataV2; isMutable: boolean }) {
  const w = new Writer().u8(33);
  writeDataV2(w, p.data);
  w.bool(p.isMutable).none(); // collectionDetails
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: metadataPda(p.mint), isSigner: false, isWritable: true },
      { pubkey: p.mint, isSigner: false, isWritable: false },
      { pubkey: p.mintAuthority, isSigner: true, isWritable: false },
      { pubkey: p.payer, isSigner: true, isWritable: true },
      { pubkey: p.updateAuthority, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: w.buf(),
  });
}

export function updateMetadataV2Instruction(p: { mint: PublicKey; updateAuthority: PublicKey; data?: DataV2; newUpdateAuthority?: PublicKey | null; isMutable?: boolean }) {
  const w = new Writer().u8(15);
  if (p.data) { w.u8(1); writeDataV2(w, p.data); } else w.none();
  if (p.newUpdateAuthority) w.u8(1).pubkey(p.newUpdateAuthority); else w.none();
  w.none(); // primarySaleHappened
  if (p.isMutable === undefined) w.none(); else w.u8(1).bool(p.isMutable);
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: metadataPda(p.mint), isSigner: false, isWritable: true },
      { pubkey: p.updateAuthority, isSigner: true, isWritable: false },
    ],
    data: w.buf(),
  });
}

export interface DecodedMetadata { updateAuthority: string; mint: string; name: string; symbol: string; uri: string; sellerFeeBasisPoints: number; primarySaleHappened: boolean; isMutable: boolean }

export function decodeMetadata(data: Buffer): DecodedMetadata {
  let o = 0;
  const key = data[o]; o += 1;
  if (key !== 4) throw new Error("Not a MetadataV1 account");
  const updateAuthority = bs58.encode(data.subarray(o, o + 32)); o += 32;
  const mint = bs58.encode(data.subarray(o, o + 32)); o += 32;
  const str = () => { const l = data.readUInt32LE(o); o += 4; const s = data.subarray(o, o + l).toString("utf8").replace(/\0/g, ""); o += l; return s; };
  const name = str(); const symbol = str(); const uri = str();
  const sellerFeeBasisPoints = data.readUInt16LE(o); o += 2;
  if (data[o++] === 1) { const n = data.readUInt32LE(o); o += 4 + n * 34; } // creators
  const primarySaleHappened = data[o++] === 1;
  const isMutable = data[o++] === 1;
  return { updateAuthority, mint, name, symbol, uri, sellerFeeBasisPoints, primarySaleHappened, isMutable };
}
