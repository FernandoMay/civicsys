import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import ProposalContent from "./ProposalContent.js";
import type { ProposalView } from "../lib/chain.js";

vi.mock("@brugulacivica/sdk", () => ({
  CODEC_RAW: 0x55,
  CODEC_DAG_PB: 0x70,
  sha256Utf8: vi.fn(async () => "f".repeat(64)),
  decodeCid: (cid: string) => {
    if (!cid.startsWith("b")) throw new Error("CID inválido");
    return { version: 1, codec: 0x55, multihash: { code: 0x12, digest: new Uint8Array(32) } };
  },
  verifyCidContent: async (_cid: string, fetchBlock: (cid: string) => Promise<Uint8Array | null>) => {
    const bytes = await fetchBlock(_cid);
    if (bytes === null) throw new Error("block unavailable from every source");
    return bytes;
  },
}));

const proposal: ProposalView = {
  id: 1n,
  proposer: "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVW",
  title_hash: "a".repeat(64),
  description_hash: "b".repeat(64),
  metadata_hash: "c".repeat(64),
  content_cid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
  evidence_root: "d".repeat(64),
  created_at: 1_700_000_000n,
  opens_at: 1_700_000_000n,
  closes_at: 1_700_003_600n,
  cancelled: false,
  cancel_reason_hash: null,
  evidence: [],
};

afterEach(() => vi.unstubAllGlobals());

describe("ProposalContent — CID-backed evidence", () => {
  it("does not fetch when the anchored CID cannot be parsed", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<ProposalContent proposal={{ ...proposal, content_cid: "not-a-cid" }} />);
    expect(await screen.findByText("[UNKNOWN] Evidencia no verificable")).toBeInTheDocument();
    expect(screen.getByText(/CID inválido/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not render content as verified when the anchored field hashes differ", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        schema: "brujula-civica/proposal-content@1",
        title: "Contenido manipulado",
        description: "Texto no comprometido",
        metadata: "{}",
        created_at: "2026-10-11T00:00:00.000Z",
      }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ProposalContent proposal={proposal} />);
    expect(await screen.findByText("[MISMATCH] Evidencia no válida")).toBeInTheDocument();
    expect(screen.getByText("CID válido; hashes de cadena no coinciden")).toBeInTheDocument();
    expect(screen.getByText("Esquema válido")).toBeInTheDocument();
    expect(screen.queryByText("Contenido manipulado")).toBeNull();
  });
});
