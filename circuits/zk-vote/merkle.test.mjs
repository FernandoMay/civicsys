import test from "node:test";
import assert from "node:assert/strict";
import {
  BN254_FR_MODULUS,
  buildMembershipTree,
  createVoteWitness,
  createZkPrimitives,
  generateSecret,
  toHex32,
} from "./merkle.mjs";

test("generates canonical non-zero secrets", () => {
  const bytes = new Uint8Array(32);
  let calls = 0;
  const fakeCrypto = {
    getRandomValues(target) {
      calls++;
      target.set(bytes);
      if (calls === 1) target[31] = 0;
      else target[31] = 7;
      return target;
    },
  };
  const secret = generateSecret(fakeCrypto);
  const n = BigInt(`0x${secret}`);
  assert.ok(n > 0n && n < BN254_FR_MODULUS);
});

test("derives a leaf and per-proposal nullifier deterministically", async () => {
  const primitives = await createZkPrimitives();
  const secret = toHex32(123456789n);
  const leafA = await primitives.leafFromSecret(secret);
  const leafB = await primitives.leafFromSecret(secret);
  const nullifierA = await primitives.nullifierFromSecret(secret, 7n);
  const nullifierB = await primitives.nullifierFromSecret(secret, 8n);
  assert.equal(leafA, leafB);
  assert.notEqual(nullifierA, nullifierB);
});

test("builds a fixed-depth membership path and exact circuit witness", async () => {
  const primitives = await createZkPrimitives();
  const secrets = [11n, 22n, 33n].map(toHex32);
  const leaves = [];
  for (const secret of secrets) leaves.push(toHex32(await primitives.leafFromSecret(secret)));

  const tree = await buildMembershipTree(leaves);
  const witness = await createVoteWitness({
    secret: secrets[1],
    proposalId: 42n,
    choice: 2,
    tree,
  });

  assert.equal(tree.depth, 16);
  assert.equal(witness.merkle_root, BigInt(`0x${tree.root}`).toString());
  assert.equal(witness.proposal_id, "42");
  assert.equal(witness.choice, "2");
  assert.equal(witness.path_elements.length, 16);
  assert.equal(witness.path_indices.length, 16);
  assert.ok(BigInt(witness.nullifier) > 0n);
});

test("rejects duplicate commitments and unknown leaves", async () => {
  const primitives = await createZkPrimitives();
  const secret = toHex32(99n);
  const leaf = toHex32(await primitives.leafFromSecret(secret));
  await assert.rejects(() => buildMembershipTree([leaf, leaf]), /duplicate/);
  const tree = await buildMembershipTree([leaf]);
  await assert.rejects(() => tree.proofFor(toHex32(123n)), /not in this tree/);
});
