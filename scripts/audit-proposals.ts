#!/usr/bin/env node
/**
 * Audits every on-chain proposal against the content CID it anchors.
 *
 * For each proposal it resolves the CID through the same verifier the dashboard
 * uses (`apps/dashboard/src/lib/content.ts`), so this cannot drift from what a
 * citizen sees: the object must parse, match `brujula-civica/proposal-content@1`
 * and reproduce the title/description/metadata hashes stored in Soroban.
 *
 * It is an AUDIT, not a fix: a MISMATCH is reported and the exit code stays 0,
 * because the chain is allowed to hold an unreadable object and the honest
 * answer is the finding. A chain read that fails is different, and exits 1.
 *
 * Usage: node scripts/audit-proposals.ts [--json]
 */
import { readFile } from "node:fs/promises";
import { BrujulaReader } from "@brugulacivica/sdk";
import { verifyProposalContent } from "../apps/dashboard/src/lib/content.ts";

const record = JSON.parse(
  await readFile(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
) as ConstructorParameters<typeof BrujulaReader>[0];
const reader = new BrujulaReader(record);
const asJson = process.argv.includes("--json");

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
  });
}

if (asJson) {
  console.log(JSON.stringify({ checked_at: new Date().toISOString(), proposals: rows }, null, 2));
} else {
  for (const row of rows) {
    console.log(`#${row.id}  ${row.status.toUpperCase().padEnd(8)}  ${row.cid}`);
    if (row.detail) console.log(`     ${row.detail}`);
  }
  const readable = rows.filter((r) => r.status === "verified").length;
  console.log(`\n${readable}/${rows.length} proposals have readable, hash-matching content.`);
}
