#!/usr/bin/env node
/**
 * Reports the admin surface of the four deployed contracts, read-only.
 *
 * It answers three questions a governance review has to ask before trusting
 * the N-of-N story:
 *
 *   - how many signers does each contract actually have on chain?
 *   - is a rotation scheduled, and when would it execute?
 *   - what delay is the contract enforcing?
 *
 * A single signer means N-of-N is supported but not applied: one key controls
 * the contract. A pending rotation is public by design and must be explained.
 * Both are FLAGS, not failures: the deployed state is a governance decision.
 * `--strict` turns a flag into a non-zero exit so a pipeline can refuse it.
 *
 * Usage: node scripts/audit-admin.ts [--strict]
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

interface Record_ {
  network: string;
  source_account: string;
  contracts: Record<string, { contract_id: string }>;
}

const record = JSON.parse(
  readFileSync(
    new URL(
      process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "../deployments/testnet.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Record_;
const network = process.env.BRUJULA_CIVICA_NETWORK ?? record.network;
// Any existing account can be the simulation source; nothing is signed.
const source = process.env.BRUJULA_CIVICA_SOURCE_ACCOUNT ?? record.source_account;
const strict = process.argv.includes("--strict");

function invoke(contractId: string, fn: string): string {
  const r = spawnSync(
    "stellar",
    [
      "contract", "invoke",
      "--id", contractId,
      "--network", network,
      "--source-account", source,
      "--send=no",
      "--", fn,
    ],
    { encoding: "utf8" },
  );
  if (r.error) throw new Error(`cannot run stellar CLI: ${r.error.message}`);
  if (r.status !== 0) {
    throw new Error(`${fn} on ${contractId} failed: ${(r.stderr || r.stdout).trim().split("\n").slice(-2).join(" ")}`);
  }
  return r.stdout.trim();
}

let flagged = 0;
console.log(`network=${network} source=${source}\n`);

for (const [name, { contract_id }] of Object.entries(record.contracts)) {
  const signersRaw = invoke(contract_id, "admin_signers");
  const pendingRaw = invoke(contract_id, "pending_admin_rotation");
  const delay = invoke(contract_id, "admin_rotation_delay");

  const signers = JSON.parse(signersRaw) as string[];
  const pending = JSON.parse(pendingRaw) as [string, number] | null;
  const flags: string[] = [];
  if (signers.length === 1) flags.push("SINGLE_SIGNER");
  if (pending !== null) flags.push("PENDING_ROTATION");
  flagged += flags.length;

  console.log(`${name}  ${contract_id}`);
  console.log(`  signers (${signers.length}): ${signers.join(", ")}`);
  console.log(`  rotation delay: ${delay}s`);
  console.log(
    `  pending rotation: ${
      pending === null
        ? "none"
        : `${pending[0]} at ${new Date(pending[1] * 1000).toISOString()}`
    }`,
  );
  console.log(`  ${flags.length ? `FLAGS: ${flags.join(" ")}` : "no flags"}\n`);
}

if (flagged > 0) {
  console.log(`${flagged} governance flag(s). Single signer = one key controls the contract;`);
  console.log("pending rotation = a public change is waiting to be executed or cancelled.");
  if (strict) process.exit(1);
}
