import { describe, expect, it, vi } from "vitest";
import { blockCid, CODEC_DAG_PB, CODEC_RAW, decodeCid, encodeCidV1, verifyCidContent } from "../src/cid.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function varint(value: number): Uint8Array {
  const out: number[] = [];
  let n = value;
  do {
    const byte = n % 128;
    n = Math.floor(n / 128);
    out.push(n > 0 ? byte | 0x80 : byte);
  } while (n > 0);
  return Uint8Array.from(out);
}

/** Protobuf length-delimited field. */
const bytesField = (field: number, value: Uint8Array) =>
  concat(varint((field << 3) | 2), varint(value.length), value);
/** Protobuf varint field. */
const varintField = (field: number, value: number) => concat(varint(field << 3), varint(value));

interface FixtureLink {
  hash: Uint8Array;
  name: string;
  size: number;
  tsize: number;
}

/** Builds a dag-pb UnixFS file node and its real CID. */
async function fileNode(options: {
  data: Uint8Array;
  type?: number;
  filesize?: number | null;
  links?: FixtureLink[];
}): Promise<{ node: Uint8Array; cid: string }> {
  const { data, type = 2, filesize = data.length, links = [] } = options;
  const unixfs = concat(
    varintField(1, type),
    bytesField(2, data),
    ...(filesize === null ? [] : [varintField(3, filesize)]),
    ...links.map((link) => varintField(4, link.size)),
  );
  const node = concat(
    bytesField(1, unixfs),
    ...links.map((link) =>
      bytesField(
        2,
        concat(bytesField(1, link.hash), bytesField(2, enc.encode(link.name)), varintField(3, link.tsize)),
      ),
    ),
  );
  return { node, cid: await blockCid(CODEC_DAG_PB, node) };
}

describe("CID decoding", () => {
  // Generated independently with Python: sha256("hello world") wrapped as a
  // raw CIDv1 and base32-encoded. It pins the decoder against our own encoder.
  const RAW_HELLO = "bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e";

  it("decodes an independently generated raw CID", () => {
    const decoded = decodeCid(RAW_HELLO);
    expect(decoded.version).toBe(1);
    expect(decoded.codec).toBe(CODEC_RAW);
    expect(decoded.multihash.code).toBe(0x12);
    expect([...decoded.multihash.digest]).toEqual([
      0xb9, 0x4d, 0x27, 0xb9, 0x93, 0x4d, 0x3e, 0x08, 0xa5, 0x2e, 0x52, 0xd7, 0xda, 0x7d, 0xab, 0xfa,
      0xc4, 0x84, 0xef, 0xe3, 0x7a, 0x53, 0x80, 0xee, 0x90, 0x88, 0xf7, 0xac, 0xe2, 0xef, 0xcd, 0xe9,
    ]);
  });

  it("verifies a raw block against that CID", async () => {
    const got = await verifyCidContent(RAW_HELLO, async () => enc.encode("hello world"));
    expect(dec.decode(got)).toBe("hello world");
  });
});

describe("verifyCidContent", () => {
  const data = enc.encode('{"schema":"brujula-civica/proposal-content@1"}');

  it("returns the UnixFS file data of a single-block node", async () => {
    const { node, cid } = await fileNode({ data });
    const got = await verifyCidContent(cid, async () => node);
    expect(dec.decode(got)).toBe(dec.decode(data));
  });

  it("rejects a block whose bytes do not hash to the CID", async () => {
    const { cid } = await fileNode({ data });
    await expect(verifyCidContent(cid, async () => enc.encode("different"))).rejects.toThrow(
      /does not hash to the CID/,
    );
  });

  it("rejects an unavailable block", async () => {
    const { cid } = await fileNode({ data });
    await expect(verifyCidContent(cid, async () => null)).rejects.toThrow(/unavailable/);
  });

  it("rejects a directory instead of treating it as a file", async () => {
    const { node, cid } = await fileNode({ data, type: 1, filesize: null });
    await expect(verifyCidContent(cid, async () => node)).rejects.toThrow(/not a file/);
  });

  it("rejects a multi-block DAG rather than partially trusting it", async () => {
    const child = enc.encode("child");
    const childCid = await blockCid(CODEC_RAW, child);
    const childHash = Uint8Array.from([0x12, 0x20, ...decodeCid(childCid).multihash.digest]);
    const { node, cid } = await fileNode({
      data: new Uint8Array(),
      filesize: child.length,
      links: [{ hash: childHash, name: "", size: child.length, tsize: child.length }],
    });
    await expect(verifyCidContent(cid, async () => node)).rejects.toThrow(/multi-block/);
  });

  it("rejects a declared filesize that disagrees with the data", async () => {
    const { node, cid } = await fileNode({ data, filesize: data.length + 1 });
    await expect(verifyCidContent(cid, async () => node)).rejects.toThrow(/filesize/);
  });

  it("enforces the content limit", async () => {
    const { node, cid } = await fileNode({ data });
    await expect(
      verifyCidContent(cid, async () => node, { maxContentBytes: data.length - 1 }),
    ).rejects.toThrow(/exceeds/);
  });

  it("rejects an unsupported multihash before fetching anything", async () => {
    const notSha256 = encodeCidV1(CODEC_DAG_PB, Uint8Array.from([0x00, 0x20, ...new Uint8Array(32)]));
    await expect(verifyCidContent(notSha256, async () => null)).rejects.toThrow(/unsupported multihash/);
  });

  it("rejects an unsupported codec before fetching any block", async () => {
    const bytes = enc.encode("x");
    const cid = await blockCid(0x99, bytes);
    const fetchBlock = vi.fn(async () => bytes);
    await expect(verifyCidContent(cid, fetchBlock)).rejects.toThrow(/unsupported codec/);
    expect(fetchBlock).not.toHaveBeenCalled();
  });

  it("rejects a sha2-256 multihash with a non-32-byte digest before fetching", async () => {
    const malformed = encodeCidV1(CODEC_RAW, Uint8Array.from([0x12, 0x01, 0x00]));
    const fetchBlock = vi.fn(async () => enc.encode("unused"));
    await expect(verifyCidContent(malformed, fetchBlock)).rejects.toThrow(/exactly 32/);
    expect(fetchBlock).not.toHaveBeenCalled();
  });

  it("rejects declared blocksizes when there are no links", async () => {
    const unixfs = concat(
      varintField(1, 2),
      bytesField(2, data),
      varintField(3, data.length),
      varintField(4, data.length),
    );
    const node = bytesField(1, unixfs);
    const cid = await blockCid(CODEC_DAG_PB, node);
    await expect(verifyCidContent(cid, async () => node)).rejects.toThrow(/blocksizes/);
  });
});
