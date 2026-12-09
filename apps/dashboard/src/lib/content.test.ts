import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { blockCid, CODEC_RAW, sha256Utf8 } from "@brugulacivica/sdk";
import { verifyProposalContent } from "./content.js";

const payload = {
  schema: "brujula-civica/proposal-content@1",
  title: "Presupuesto participativo 2026",
  description: "Destinar el 5% del presupuesto a proyectos elegidos por votación.",
  metadata: '{"district":"00"}',
  created_at: "2026-10-11T00:00:00.000Z",
};

const originalFetch = globalThis.fetch;
let responder: () => Promise<Response>;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => responder()));
});

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = originalFetch;
});

async function recordFor(value: unknown = payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const [title_hash, description_hash, metadata_hash] = await Promise.all([
    sha256Utf8((value as typeof payload).title),
    sha256Utf8((value as typeof payload).description),
    sha256Utf8((value as typeof payload).metadata),
  ]);
  return {
    content_cid: await blockCid(CODEC_RAW, bytes),
    title_hash,
    description_hash,
    metadata_hash,
  };
}

describe("verifyProposalContent — CID, integridad y semántica", () => {
  it("verifies raw block bytes against the CID before accepting schema and chain hashes", async () => {
    const record = await recordFor();
    responder = async () => new Response(JSON.stringify(payload), { status: 200 });
    const verdict = await verifyProposalContent(record);

    expect(verdict.status).toBe("verified");
    if (verdict.status === "verified") {
      expect(verdict.availability).toBe("available");
      expect(verdict.integrity).toBe("verified");
      expect(verdict.semantic).toBe("valid");
      expect(verdict.title).toBe(payload.title);
    }
  });

  it("reports integrity failure when a gateway returns bytes that do not hash to the CID", async () => {
    const record = await recordFor();
    responder = async () => new Response(JSON.stringify({ ...payload, title: "tampered" }), { status: 200 });
    const verdict = await verifyProposalContent(record);

    expect(verdict.status).toBe("mismatch");
    if (verdict.status === "mismatch") {
      expect(verdict.availability).toBe("available");
      expect(verdict.integrity).toBe("failed");
      expect(verdict.semantic).toBe("not-checked");
    }
  });

  it("distinguishes authenticated bytes with an invalid proposal schema", async () => {
    const invalid = { ...payload, schema: "another/schema@1" };
    const record = await recordFor(invalid);
    responder = async () => new Response(JSON.stringify(invalid), { status: 200 });
    const verdict = await verifyProposalContent(record);

    expect(verdict.status).toBe("mismatch");
    if (verdict.status === "mismatch") {
      expect(verdict.availability).toBe("available");
      expect(verdict.integrity).toBe("verified");
      expect(verdict.semantic).toBe("invalid");
    }
  });

  it("separates a valid CID and schema from field hashes that disagree with Soroban", async () => {
    const record = await recordFor();
    responder = async () => new Response(JSON.stringify(payload), { status: 200 });
    const verdict = await verifyProposalContent({ ...record, title_hash: "0".repeat(64) });

    expect(verdict.status).toBe("mismatch");
    if (verdict.status === "mismatch") {
      expect(verdict.availability).toBe("available");
      expect(verdict.integrity).toBe("chain-mismatch");
      expect(verdict.semantic).toBe("valid");
    }
  });

  it("distinguishes gateway unavailability from an integrity mismatch", async () => {
    responder = async () => new Response("", { status: 504 });
    const verdict = await verifyProposalContent(await recordFor());

    expect(verdict.status).toBe("unknown");
    if (verdict.status === "unknown") {
      expect(verdict.availability).toBe("unavailable");
      expect(verdict.integrity).toBe("not-checked");
      expect(verdict.semantic).toBe("not-checked");
    }
  });

  it("does not make a network request for a malformed CID", async () => {
    responder = async () => new Response(JSON.stringify(payload), { status: 200 });
    const record = await recordFor();
    const verdict = await verifyProposalContent({ ...record, content_cid: "not-a-cid" });

    expect(verdict.status).toBe("unknown");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rejects authenticated content over the 64 KiB proposal limit", async () => {
    const oversized = { ...payload, description: "x".repeat(70 * 1024) };
    const record = await recordFor(oversized);
    responder = async () => new Response(JSON.stringify(oversized), { status: 200 });
    const verdict = await verifyProposalContent(record);

    expect(verdict.status).toBe("mismatch");
    if (verdict.status === "mismatch") {
      expect(verdict.integrity).toBe("verified");
      expect(verdict.semantic).toBe("not-checked");
    }
  });
});
