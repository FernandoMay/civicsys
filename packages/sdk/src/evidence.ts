/**
 * Evidence references committed inside proposal metadata.
 *
 * `BrujulaProposal` anchors `metadata_hash`, so a metadata document that lists
 * evidence objects commits to them without a contract change:
 *
 *   { "evidence": [ { "label": "acta", "cid": "bafy...", "sha256": "hex" } ] }
 *
 * The reader path is: chain record → content CID → verified metadata →
 * evidence CID → retrieved bytes → sha256 → the hash committed in metadata.
 * Nothing here trusts a gateway: a response is only evidence once its bytes
 * hash to the value that was committed on chain.
 */

import { isSha256Hex, sha256Bytes } from "./hash.js";

/** One evidence object as committed in metadata. */
export interface EvidenceReference {
  label: string;
  cid: string;
  sha256: string;
}

export type ParsedEvidence =
  | { status: "no-metadata-json" }
  | { status: "no-evidence-references" }
  | { status: "references"; references: EvidenceReference[] };

/** CIDv0 (`Qm...`) or CIDv1 (`b...`) in the encodings this project uses. */
export function isValidCid(cid: string): boolean {
  return /^b[a-z2-7]{20,}$/.test(cid) || /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(cid);
}

/**
 * Reads the evidence list out of a metadata string.
 *
 * An absent list is not an error: metadata is free-form and most proposals will
 * not carry one. It is reported as its own status so a caller can say
 * "no references" instead of "nothing found".
 */
export function parseEvidenceReferences(metadata: string): ParsedEvidence {
  let parsed: unknown;
  try {
    parsed = JSON.parse(metadata);
  } catch {
    return { status: "no-metadata-json" };
  }
  const raw = (parsed as { evidence?: unknown } | null)?.evidence;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { status: "no-evidence-references" };
  }
  const references: EvidenceReference[] = raw.map((item) => {
    const r = (item ?? {}) as Record<string, unknown>;
    return {
      label: typeof r.label === "string" ? r.label : "(sin etiqueta)",
      cid: typeof r.cid === "string" ? r.cid : "",
      sha256: typeof r.sha256 === "string" ? r.sha256.toLowerCase() : "",
    };
  });
  return { status: "references", references };
}

/** Fetches the bytes behind a CID, or `null` when no gateway produced them. */
export type ByteFetcher = (cid: string) => Promise<Uint8Array | null>;

export interface EvidenceCheck extends EvidenceReference {
  status: "verified" | "mismatch" | "unreachable" | "invalid-reference";
  /** The hash of the retrieved bytes, present whenever bytes were retrieved. */
  actual?: string;
}

/**
 * Retrieves every reference and compares it with the committed hash.
 *
 * `unreachable` is not `mismatch`: a gateway that does not answer is not
 * evidence that the object is wrong. The fetcher is injected so the same code
 * runs in the browser, in Node scripts and in tests with no network.
 */
export async function verifyEvidenceReferences(
  references: EvidenceReference[],
  fetchBytes: ByteFetcher,
): Promise<EvidenceCheck[]> {
  const checks: EvidenceCheck[] = [];
  for (const ref of references) {
    if (!isValidCid(ref.cid) || !isSha256Hex(ref.sha256)) {
      checks.push({ ...ref, status: "invalid-reference" });
      continue;
    }
    const bytes = await fetchBytes(ref.cid);
    if (bytes === null) {
      checks.push({ ...ref, status: "unreachable" });
      continue;
    }
    const actual = await sha256Bytes(bytes);
    checks.push({ ...ref, status: actual === ref.sha256 ? "verified" : "mismatch", actual });
  }
  return checks;
}
