import { describe, expect, it } from "vitest";
import {
  isValidCid,
  parseEvidenceReferences,
  verifyEvidenceReferences,
  type ByteFetcher,
  type EvidenceReference,
} from "../src/evidence.js";
import { sha256Bytes, utf8Bytes } from "../src/hash.js";

const JPEG_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

describe("isValidCid", () => {
  it("accepts CIDv0 and CIDv1 shapes and rejects prose", () => {
    expect(isValidCid(JPEG_CID)).toBe(true);
    expect(isValidCid("QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG")).toBe(true);
    expect(isValidCid("https://example.com/object.json")).toBe(false);
    expect(isValidCid("")).toBe(false);
  });
});

describe("parseEvidenceReferences", () => {
  it("reports metadata that is not JSON", () => {
    expect(parseEvidenceReferences("not json")).toEqual({ status: "no-metadata-json" });
  });

  it("reports JSON without an evidence list", () => {
    expect(parseEvidenceReferences("{}")).toEqual({ status: "no-evidence-references" });
    expect(parseEvidenceReferences('{"evidence":[]}')).toEqual({ status: "no-evidence-references" });
  });

  it("normalises the references and the optional label", () => {
    const parsed = parseEvidenceReferences(
      JSON.stringify({ evidence: [{ cid: JPEG_CID, sha256: "AB".repeat(32) }, { label: "acta", cid: "x", sha256: "y" }] }),
    );
    expect(parsed.status).toBe("references");
    if (parsed.status !== "references") return;
    expect(parsed.references[0]).toEqual({ label: "(sin etiqueta)", cid: JPEG_CID, sha256: "ab".repeat(32) });
    expect(parsed.references[1]?.label).toBe("acta");
  });
});

describe("verifyEvidenceReferences", () => {
  const bytes = utf8Bytes("budget 2026");
  const ref = async (): Promise<EvidenceReference> => ({
    label: "presupuesto",
    cid: JPEG_CID,
    sha256: await sha256Bytes(bytes),
  });

  it("verifies when the retrieved bytes hash to the committed value", async () => {
    const fetchBytes: ByteFetcher = async () => bytes;
    const [check] = await verifyEvidenceReferences([await ref()], fetchBytes);
    expect(check?.status).toBe("verified");
    expect(check?.actual).toBe(await sha256Bytes(bytes));
  });

  it("distinguishes a wrong object from an unreachable one", async () => {
    const wrong: ByteFetcher = async () => utf8Bytes("different bytes");
    const missing: ByteFetcher = async () => null;
    const [mismatch] = await verifyEvidenceReferences([await ref()], wrong);
    const [unreachable] = await verifyEvidenceReferences([await ref()], missing);
    expect(mismatch?.status).toBe("mismatch");
    expect(unreachable?.status).toBe("unreachable");
  });

  it("refuses a malformed reference without fetching anything", async () => {
    let called = 0;
    const fetchBytes: ByteFetcher = async () => {
      called++;
      return bytes;
    };
    const checks = await verifyEvidenceReferences(
      [
        { label: "bad cid", cid: "not-a-cid", sha256: "a".repeat(64) },
        { label: "bad hash", cid: JPEG_CID, sha256: "nope" },
      ],
      fetchBytes,
    );
    expect(checks.map((c) => c.status)).toEqual(["invalid-reference", "invalid-reference"]);
    expect(called).toBe(0);
  });
});
