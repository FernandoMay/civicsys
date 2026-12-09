#!/usr/bin/env node
/**
 * Builds a real witness input for main.circom from the project's own Merkle
 * helpers, so the proof is over the circuit we compiled and not a fixture.
 *
 * Usage: node make-input.mjs [choice]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { buildMembershipTree, createVoteWitness, createZkPrimitives, toHex32 } from "./merkle.mjs";

const choice = Number(process.argv[2] ?? 2);
const primitives = await createZkPrimitives();
// Three credentials; the second one is the voter whose secret we prove.
const secrets = [11n, 22n, 33n].map(toHex32);
const leaves = [];
for (const secret of secrets) leaves.push(toHex32(await primitives.leafFromSecret(secret)));

const tree = await buildMembershipTree(leaves);
const witness = await createVoteWitness({
  secret: secrets[1],
  proposalId: 42n,
  choice,
  tree,
});

mkdirSync(new URL("./build/", import.meta.url), { recursive: true });
writeFileSync(new URL("./build/input.json", import.meta.url), JSON.stringify(witness, null, 2));
console.log(`wrote build/input.json (choice=${choice}, root=${tree.root})`);
