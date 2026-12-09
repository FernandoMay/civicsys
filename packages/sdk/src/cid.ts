/**
 * Content-addressed verification of IPFS blocks.
 *
 * A gateway is untrusted: it may return any bytes for a CID. This module turns
 * "the file downloaded" into "the bytes hash to the CID that was asked for", and
 * for UnixFS it additionally parses the file node instead of trusting the
 * gateway's idea of the file.
 *
 * Scope, stated honestly: single-block UnixFS files are supported, which covers
 * the 64 KiB proposal JSON this project pins. A node with links is REFUSED, not
 * partially trusted, until a full DAG traversal lands.
 */

import { sha256Bytes } from "./hash.js";

/** dag-pb, the UnixFS container codec. */
export const CODEC_DAG_PB = 0x70;
/** raw, a leaf block. */
export const CODEC_RAW = 0x55;
/** sha2-256 multihash. */
const MULTIHASH_SHA2_256 = 0x12;

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export interface DecodedCid {
  version: number;
  codec: number;
  multihash: { code: number; digest: Uint8Array };
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]*$/i.test(hex) || hex.length % 2 !== 0) throw new Error("not hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readVarint(bytes: Uint8Array, at: number): [number, number] {
  let value = 0;
  let shift = 0;
  let pos = at;
  while (pos < bytes.length) {
    const byte = bytes[pos++]!;
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return [value, pos];
    shift += 7;
    if (shift > 49) throw new Error("varint is too long");
  }
  throw new Error("truncated varint");
}

function writeVarint(value: number): Uint8Array {
  const out: number[] = [];
  let n = value;
  do {
    const byte = n % 128;
    n = Math.floor(n / 128);
    out.push(n > 0 ? byte | 0x80 : byte);
  } while (n > 0);
  return Uint8Array.from(out);
}

function base32Encode(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of text.toLowerCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error(`invalid base32 character ${JSON.stringify(char)}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

function base58Decode(text: string): Uint8Array {
  let value = 0n;
  for (const char of text) {
    const index = BASE58.indexOf(char);
    if (index < 0) throw new Error(`invalid base58 character ${JSON.stringify(char)}`);
    value = value * 58n + BigInt(index);
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.unshift(Number(value % 256n));
    value /= 256n;
  }
  for (const char of text) {
    if (char !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

/** Parses a CIDv0 (`Qm…`) or CIDv1 (`b…`) into codec and multihash. */
export function decodeCid(cid: string): DecodedCid {
  if (cid.startsWith("Qm")) {
    const mh = base58Decode(cid);
    const [code, p1] = readVarint(mh, 0);
    const [len, p2] = readVarint(mh, p1);
    if (p2 + len !== mh.length) throw new Error("CIDv0 multihash length does not match");
    return { version: 0, codec: CODEC_DAG_PB, multihash: { code, digest: mh.slice(p2) } };
  }
  if (!cid.startsWith("b")) throw new Error("unsupported CID multibase: only base32 CIDv1 and base58 CIDv0");
  const bytes = base32Decode(cid.slice(1));
  const [version, p1] = readVarint(bytes, 0);
  if (version !== 1) throw new Error(`unsupported CID version ${version}`);
  const [codec, p2] = readVarint(bytes, p1);
  const [code, p3] = readVarint(bytes, p2);
  const [len, p4] = readVarint(bytes, p3);
  if (p4 + len !== bytes.length) throw new Error("CID multihash length does not match");
  return { version, codec, multihash: { code, digest: bytes.slice(p4) } };
}

/** Encodes a CIDv1 in base32 for a codec and a multihash. */
export function encodeCidV1(codec: number, multihash: Uint8Array): string {
  return "b" + base32Encode(Uint8Array.from([1, ...writeVarint(codec), ...multihash]));
}

/** The CIDv1 that addresses these block bytes under a codec. */
export async function blockCid(codec: number, bytes: Uint8Array): Promise<string> {
  const digest = hexToBytes(await sha256Bytes(bytes));
  return encodeCidV1(codec, Uint8Array.from([MULTIHASH_SHA2_256, digest.length, ...digest]));
}

interface PbLink {
  hash: Uint8Array;
  name: string;
  tsize: number;
}

function decodePbNode(block: Uint8Array): { data: Uint8Array; links: PbLink[] } {
  let data: Uint8Array = new Uint8Array();
  const links: PbLink[] = [];
  let pos = 0;
  while (pos < block.length) {
    const [tag, p1] = readVarint(block, pos);
    const field = tag >>> 3;
    const wire = tag & 7;
    if (wire !== 2) throw new Error(`dag-pb: unsupported wire type ${wire}`);
    const [len, p2] = readVarint(block, p1);
    if (p2 + len > block.length) throw new Error("dag-pb: truncated field");
    const value = block.subarray(p2, p2 + len);
    pos = p2 + len;
    if (field === 1) {
      data = value;
    } else if (field === 2) {
      let hash: Uint8Array = new Uint8Array();
      let name = "";
      let tsize = 0;
      let lp = 0;
      while (lp < value.length) {
        const [ltag, q1] = readVarint(value, lp);
        const lfield = ltag >>> 3;
        const lwire = ltag & 7;
        if (lwire !== 2 && !(lfield === 3 && lwire === 0)) throw new Error("dag-pb: bad link field");
        if (lwire === 2) {
          const [llen, q2] = readVarint(value, q1);
          if (q2 + llen > value.length) throw new Error("dag-pb: truncated link field");
          const lvalue = value.subarray(q2, q2 + llen);
          if (lfield === 1) hash = lvalue;
          else if (lfield === 2) name = new TextDecoder().decode(lvalue);
          lp = q2 + llen;
        } else {
          const [tsizeValue, q2] = readVarint(value, q1);
          if (lfield === 3) tsize = tsizeValue;
          lp = q2;
        }
      }
      links.push({ hash, name, tsize });
    }
  }
  return { data, links };
}

interface UnixFsData {
  type: number;
  data: Uint8Array;
  filesize: number | null;
  blocksizes: number[];
}

function decodeUnixFs(bytes: Uint8Array): UnixFsData {
  let type = 0;
  let data: Uint8Array = new Uint8Array();
  let filesize: number | null = null;
  const blocksizes: number[] = [];
  let pos = 0;
  while (pos < bytes.length) {
    const [tag, p1] = readVarint(bytes, pos);
    const field = tag >>> 3;
    const wire = tag & 7;
    if (wire === 0) {
      const [value, p2] = readVarint(bytes, p1);
      if (field === 1) type = value;
      else if (field === 3) filesize = value;
      else if (field === 4) blocksizes.push(value);
      pos = p2;
    } else if (wire === 2) {
      const [len, p2] = readVarint(bytes, p1);
      if (p2 + len > bytes.length) throw new Error("unixfs: truncated field");
      if (field === 2) data = bytes.subarray(p2, p2 + len);
      pos = p2 + len;
    } else {
      throw new Error(`unixfs: unsupported wire type ${wire}`);
    }
  }
  return { type, data, filesize, blocksizes };
}

export interface CidLimits {
  /** Largest block accepted from a gateway. */
  maxBlockBytes?: number;
  /** Largest reconstructed file accepted. */
  maxContentBytes?: number;
}

const DEFAULT_LIMITS: Required<CidLimits> = {
  maxBlockBytes: 2 * 1024 * 1024,
  maxContentBytes: 64 * 1024,
};

/** Fetches one raw block by CID, or null when no source could serve it. */
export type BlockFetcher = (cid: string) => Promise<Uint8Array | null>;

/**
 * Fetches the root block of `cid`, checks that its bytes hash to the CID, and
 * returns the UnixFS file content (or the raw block for a raw CID).
 *
 * Fails closed: an unavailable block, a multihash that does not match, a
 * non-file UnixFS type, a declared size that disagrees with the data, a
 * multi-block DAG (not supported yet) or a limit exceeded all throw. There is
 * no path that returns unverified bytes.
 */
export async function verifyCidContent(
  cid: string,
  fetchBlock: BlockFetcher,
  limits: CidLimits = {},
): Promise<Uint8Array> {
  const { maxBlockBytes, maxContentBytes } = { ...DEFAULT_LIMITS, ...limits };
  const decoded = decodeCid(cid);
  if (decoded.multihash.code !== MULTIHASH_SHA2_256) {
    throw new Error(`unsupported multihash 0x${decoded.multihash.code.toString(16)}`);
  }
  if (decoded.multihash.digest.byteLength !== 32) {
    throw new Error("sha2-256 multihash must contain exactly 32 digest bytes");
  }
  // Reject unsupported codecs before contacting an untrusted gateway.
  if (decoded.codec !== CODEC_RAW && decoded.codec !== CODEC_DAG_PB) {
    throw new Error(`unsupported codec 0x${decoded.codec.toString(16)}`);
  }

  const block = await fetchBlock(cid);
  if (block === null) throw new Error("block unavailable from every source");
  if (block.byteLength > maxBlockBytes) throw new Error(`block exceeds ${maxBlockBytes} bytes`);

  const digest = hexToBytes(await sha256Bytes(block));
  if (bytesToHex(digest) !== bytesToHex(decoded.multihash.digest)) {
    throw new Error("block does not hash to the CID");
  }

  if (decoded.codec === CODEC_RAW) {
    if (block.byteLength > maxContentBytes) throw new Error(`content exceeds ${maxContentBytes} bytes`);
    return block;
  }
  if (decoded.codec !== CODEC_DAG_PB) throw new Error(`unsupported codec 0x${decoded.codec.toString(16)}`);

  const node = decodePbNode(block);
  if (node.links.length > 0) {
    throw new Error("multi-block UnixFS is not supported by this verifier");
  }
  const unixfs = decodeUnixFs(node.data);
  // 2 = file, 0 = raw. Directories, symlinks and HAMT shards are not files.
  if (unixfs.type !== 2 && unixfs.type !== 0) {
    throw new Error(`UnixFS type ${unixfs.type} is not a file`);
  }
  if (unixfs.blocksizes.length > 0) {
    // blocksizes describe the children of a multi-block file; there are none here.
    throw new Error("UnixFS declares blocksizes without links");
  }
  if (unixfs.filesize !== null && unixfs.filesize !== unixfs.data.length) {
    throw new Error("UnixFS filesize does not match the data");
  }
  if (unixfs.data.length > maxContentBytes) throw new Error(`content exceeds ${maxContentBytes} bytes`);
  return unixfs.data;
}
