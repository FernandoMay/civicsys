#!/usr/bin/env node
/**
 * Builds the LedgerKey XDR for a contract record and, with --check, asks the
 * network whether that entry exists and when it expires.
 *
 * This is the missing primitive behind C6: `stellar contract extend` and
 * `contract restore` accept raw-XDR keys (`--key-xdr`), but a composite
 * `DataKey::Proposal(u64)` has to be encoded correctly first. Getting it wrong
 * is silent: the CLI would extend a key that holds nothing.
 *
 * The encoding is verified against the deployed contracts, not assumed: with
 * --check the SDK asks `getLedgerEntries` for the exact key and reports the
 * entry's liveUntilLedgerSeq. If the key were wrong the answer would be empty.
 *
 * Usage:
 *   node scripts/ttl-key.ts <contract> <variant> [args...] [--check]
 *
 *   identity          Credential <address>
 *   proposal          Proposal <id>
 *   vote              Tally <id> | Root <id> | PublicVote <id> <address> |
 *                     Nullifier <id> <32-byte-hex>
 *   accountability    Report <id>
 *
 * Without --check it prints the base64 LedgerKey and the extend/restore
 * commands an operator with a funded signer would run. It never sends one.
 */
import { readFileSync } from "node:fs";
import { Address, hash, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";

interface Record_ {
  network: string;
  contracts: Record<string, { contract_id: string }>;
}

const record = JSON.parse(
  readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
) as Record_;
const args = process.argv.slice(2);
const check = args.includes("--check");
const [contractName, variant, ...rest] = args.filter((a) => a !== "--check");

if (!contractName || !variant) {
  console.error("usage: node scripts/ttl-key.ts <contract> <variant> [args...] [--check]");
  process.exit(2);
}
const recordName = Object.keys(record.contracts).find(
  (k) => k === contractName || k === `brujula-${contractName}`,
);
const contractId = recordName ? record.contracts[recordName]?.contract_id : undefined;
if (!contractId) {
  console.error(`unknown contract '${contractName}'; known: ${Object.keys(record.contracts).join(", ")}`);
  process.exit(2);
}
const shortName = recordName!.replace(/^brujula-/, "");

function u64(raw: string | undefined): xdr.ScVal {
  if (!raw || !/^\d+$/.test(raw)) throw new Error("expected a non-negative integer id");
  return nativeToScVal(BigInt(raw), { type: "u64" });
}
function address(raw: string | undefined): xdr.ScVal {
  if (!raw) throw new Error("expected an address");
  return new Address(raw).toScVal();
}
function bytes32(raw: string | undefined): xdr.ScVal {
  if (!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error("expected 32 bytes as hex");
  return xdr.ScVal.scvBytes(Buffer.from(raw, "hex"));
}

const shapes: Record<string, Record<string, () => xdr.ScVal[]>> = {
  identity: { Credential: () => [address(rest[0])] },
  proposal: { Proposal: () => [u64(rest[0])] },
  vote: {
    Tally: () => [u64(rest[0])],
    Root: () => [u64(rest[0])],
    PublicVote: () => [u64(rest[0]), address(rest[1])],
    Nullifier: () => [u64(rest[0]), bytes32(rest[1])],
  },
  accountability: { Report: () => [u64(rest[0])] },
};

const shape = shapes[shortName]?.[variant];
if (!shape) {
  console.error(
    `unknown variant '${variant}' for ${shortName}; known: ${Object.keys(shapes[shortName] ?? {}).join(", ")}`,
  );
  process.exit(2);
}
const fields = shape();

// A #[contracttype] enum variant is a ScVal vec: [Symbol(variant), fields...].
const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant), ...fields]);
const ledgerKey = xdr.LedgerKey.contractData(
  new xdr.LedgerKeyContractData({
    contract: new Address(contractId).toScAddress(),
    key,
    durability: xdr.ContractDataDurability.persistent,
  }),
);
const keyXdr = Buffer.from(ledgerKey.toXDR()).toString("base64");

console.log(`contract: ${contractName} ${contractId}`);
console.log(`variant:  ${variant}(${rest.join(", ")})`);
console.log(`key-xdr:  ${keyXdr}`);

if (!check) {
  console.log("\n# with a funded signer (never run from this environment):");
  console.log(`stellar contract extend --id ${contractId} --key-xdr '${keyXdr}' \\`);
  console.log("  --ledgers-to-extend 1000000 --source-account <SIGNER> --network testnet");
  process.exit(0);
}

const server = new rpc.Server(
  process.env.BRUJULA_CIVICA_RPC_URL ?? "https://soroban-testnet.stellar.org",
);
const { entries, latestLedger } = await server.getLedgerEntries(ledgerKey);
if (entries.length === 0) {
  console.log("\nentry:    NOT FOUND (the key is wrong, or the record was evicted)");
  process.exit(1);
}
const entry = entries[0]!;
const liveUntil = entry.liveUntilLedgerSeq ?? 0;
console.log(`\nentry:    FOUND at ledger ${entry.lastModifiedLedgerSeq}`);
console.log(`value:    sha256 ${Buffer.from(hash(entry.val.toXDR())).toString("hex")}`);
if (liveUntil > 0) {
  const remaining = liveUntil - latestLedger;
  console.log(`ttl:      live until ${liveUntil} (${remaining} ledgers ≈ ${(remaining * 5 / 86400).toFixed(1)} days)`);
} else {
  console.log("ttl:      not reported by this RPC (liveUntilLedgerSeq = 0); a TTL change");
  console.log("          has to be proven by an executed extend + value read-back, not by this read.");
}
