#!/usr/bin/env node
/**
 * Audits every on-chain proposal against the content CID it anchors.
 *
 * For each proposal it resolves the CID through the same verifier the dashboard
 * uses (`apps/dashboard/src/lib/content.ts`), so this cannot drift from what a
 * citizen sees: the object must parse, match `brujula-civica/proposal-content@1`
 * and reproduce the title/description/metadata hashes stored in Soroban.
 *
 * If the verified metadata follows the evidence convention
 * (`docs/evidence-references.md`) each referenced object is fetched and its
 * sha256 compared with the one committed inside metadata, which is itself
 * protected by `metadata_hash` on chain:
 *
 *   { "evidence": [ { "label": "...", "cid": "bafy...", "sha256": "hex" } ] }
 *
 * It is an AUDIT, not a fix: a MISMATCH is reported and the exit code stays 0,
 * because the chain is allowed to hold an unreadable object and the honest
 * answer is the finding. A chain read that fails is different, and exits 1.
 *
 * Usage: node scripts/audit-proposals.ts [--json]
 */
import { readFile } from "node:fs/promises";
import {
  BrujulaReader,
  isValidCid,
  parseEvidenceReferences,
  verifyEvidenceReferences,
  type EvidenceCheck,
} from "@brugulacivica/sdk";
import { verifyProposalContent } from "../apps/dashboard/src/lib/content.ts";

/** Same gateways the dashboard tries, in the same order. */
const GATEWAYS = ["https://gateway.pinata.cloud/ipfs/", "https://ipfs.io/ipfs/"] as const;
const MAX_BYTES = 64 * 1024;
const TIMEOUT_MS = 12_000;

const record = JSON.parse(
  await readFile(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
) as ConstructorParameters<typeof BrujulaReader>[0];
const reader = new BrujulaReader(record);
const asJson = process.argv.includes("--json");

/** Fetches the bytes behind a CID from the first gateway that answers. */
async function fetchCid(cid: string): Promise<Uint8Array | null> {
  if (!isValidCid(cid)) return null;
  for (const gateway of GATEWAYS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${gateway}${encodeURIComponent(cid)}`, {
        signal: controller.signal,
      });
      if (!response.ok) continue;
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.byteLength > MAX_BYTES ? null : bytes;
    } catch {
      /* try the next gateway */
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

interface EvidenceResult {
  status: "no-metadata-json" | "no-evidence-references" | "checked";
  items: EvidenceCheck[];
}

async function verifyEvidence(metadata: string): Promise<EvidenceResult> {
  const parsed = parseEvidenceReferences(metadata);
  if (parsed.status !== "references") return { status: parsed.status, items: [] };
  return { status: "checked", items: await verifyEvidenceReferences(parsed.references, fetchCid) };
}

const next = await reader.nextProposalId();
if (next.status !== "ok") {
  console.error(`cannot read next proposal id: ${next.reason}`);
  process.exit(1);
}

const rows: {
  id: number;
  cid: string;
  status: string;
  detail: string;
  evidence: EvidenceResult;
}[] = [];

for (let id = 1n; id < next.value; id++) {
  const read = await reader.getProposal(id);
  if (read.status !== "ok") {
    console.error(`proposal ${id}: chain read failed: ${read.reason}`);
    process.exit(1);
  }
  if (read.value === null) continue;
  const p = read.value;
  const verdict = await verifyProposalContent(p);
  const evidence =
    verdict.status === "verified"
      ? await verifyEvidence(verdict.metadata)
      : { status: "no-evidence-references" as const, items: [] };
  rows.push({
    id: Number(id),
    cid: p.content_cid,
    status: verdict.status,
    detail:
      verdict.status === "verified"
        ? verdict.title
        : verdict.status === "loading"
          ? ""
          : verdict.reason,
    evidence,
  });
}

if (asJson) {
  console.log(JSON.stringify({ checked_at: new Date().toISOString(), proposals: rows }, null, 2));
} else {
  for (const row of rows) {
    console.log(`#${row.id}  ${row.status.toUpperCase().padEnd(8)}  ${row.cid}`);
    if (row.detail) console.log(`     ${row.detail}`);
    if (row.evidence.status === "checked") {
      const ok = row.evidence.items.filter((i) => i.status === "verified").length;
      console.log(`     evidencia: ${ok}/${row.evidence.items.length} verificada`);
      for (const item of row.evidence.items) {
        if (item.status !== "verified") {
          console.log(`       ${item.status.toUpperCase()}  ${item.label}  ${item.cid}`);
        }
      }
    } else if (row.evidence.items.length === 0 && row.status === "verified") {
      console.log(`     evidencia: ${row.evidence.status}`);
    }
  }
  const readable = rows.filter((r) => r.status === "verified").length;
  console.log(`\n${readable}/${rows.length} proposals have readable, hash-matching content.`);
}
