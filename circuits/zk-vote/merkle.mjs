import { buildPoseidon } from "circomlibjs";

export const TREE_DEPTH = 16;
export const TREE_CAPACITY = 1 << TREE_DEPTH;
export const LEAF_DOMAIN = 2026120901n;
export const NULLIFIER_DOMAIN = 2026120902n;
export const BN254_FR_MODULUS =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

function field(value, label) {
  const n = typeof value === "bigint" ? value : BigInt(value);
  if (n < 0n || n >= BN254_FR_MODULUS) {
    throw new RangeError(`${label} is not a canonical BN254 scalar`);
  }
  return n;
}

export function toHex32(value) {
  const n = field(value, "field element");
  return n.toString(16).padStart(64, "0");
}

export function fromHex32(value, label = "field element") {
  if (typeof value !== "string" || !/^(0x)?[0-9a-fA-F]{64}$/.test(value)) {
    throw new TypeError(`${label} must be exactly 32 bytes of hex`);
  }
  return field(BigInt(value.startsWith("0x") ? value : `0x${value}`), label);
}

export function generateSecret(cryptoApi = globalThis.crypto) {
  if (!cryptoApi?.getRandomValues) {
    throw new Error("WebCrypto getRandomValues is required");
  }
  for (let attempt = 0; attempt < 128; attempt++) {
    const bytes = new Uint8Array(32);
    cryptoApi.getRandomValues(bytes);
    let n = 0n;
    for (const byte of bytes) n = (n << 8n) | BigInt(byte);
    if (n > 0n && n < BN254_FR_MODULUS) return toHex32(n);
  }
  throw new Error("could not generate a canonical non-zero BN254 secret");
}

export async function createZkPrimitives() {
  const poseidon = await buildPoseidon();
  const hash = (...inputs) => {
    const normalized = inputs.map((v, i) => field(v, `Poseidon input ${i}`));
    return BigInt(poseidon.F.toString(poseidon(normalized)));
  };

  return {
    async leafFromSecret(secretHex) {
      const secret = fromHex32(secretHex, "secret");
      if (secret === 0n) throw new RangeError("secret must not be zero");
      return hash(secret, LEAF_DOMAIN);
    },
    async nullifierFromSecret(secretHex, proposalId) {
      const secret = fromHex32(secretHex, "secret");
      if (secret === 0n) throw new RangeError("secret must not be zero");
      const id = field(proposalId, "proposal_id");
      return hash(secret, id, NULLIFIER_DOMAIN);
    },
    hashPair(left, right) {
      return hash(field(left, "left node"), field(right, "right node"));
    },
  };
}

/**
 * Build a deterministic depth-16 Poseidon tree from the public commitment
 * leaves. The same sorted leaf order and zero padding must be used by every
 * client and by the operator that publishes the root.
 */
export async function buildMembershipTree(commitments) {
  if (!Array.isArray(commitments) || commitments.length === 0) {
    throw new Error("membership tree requires at least one credential commitment");
  }
  if (commitments.length > TREE_CAPACITY) {
    throw new RangeError(`membership tree capacity is ${TREE_CAPACITY}`);
  }

  const primitives = await createZkPrimitives();
  const leaves = commitments.map((item) => fromHex32(item, "credential commitment"));
  if (leaves.some((leaf) => leaf === 0n)) {
    throw new Error("zero is reserved for empty tree leaves");
  }
  const unique = new Set(leaves.map(String));
  if (unique.size !== leaves.length) {
    throw new Error("duplicate credential commitments are not allowed");
  }
  leaves.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  // Sparse construction is equivalent to a full 2^16 tree padded with
  // zero leaves, but hashes only occupied branches plus the 16 zero hashes.
  const levels = [new Map(leaves.map((leaf, index) => [index, leaf]))];
  const zeroHashes = [0n];
  for (let level = 0; level < TREE_DEPTH; level++) {
    zeroHashes.push(primitives.hashPair(zeroHashes[level], zeroHashes[level]));
    const previous = levels[level];
    const parents = new Map();
    const parentIndices = new Set([...previous.keys()].map((index) => Math.floor(index / 2)));
    for (const parent of parentIndices) {
      const left = previous.get(parent * 2) ?? zeroHashes[level];
      const right = previous.get(parent * 2 + 1) ?? zeroHashes[level];
      parents.set(parent, primitives.hashPair(left, right));
    }
    levels.push(parents);
  }

  const indexByLeaf = new Map(leaves.map((leaf, index) => [leaf.toString(), index]));
  const root = levels[TREE_DEPTH].get(0) ?? zeroHashes[TREE_DEPTH];

  return {
    depth: TREE_DEPTH,
    root: toHex32(root),
    commitments: leaves.map(toHex32),
    proofFor(commitment) {
      const leaf = fromHex32(commitment, "credential commitment");
      let index = indexByLeaf.get(leaf.toString());
      if (index === undefined) throw new Error("credential commitment is not in this tree");

      const pathElements = [];
      const pathIndices = [];
      for (let level = 0; level < TREE_DEPTH; level++) {
        pathElements.push(toHex32(levels[level].get(index ^ 1) ?? zeroHashes[level]));
        pathIndices.push(index & 1);
        index = Math.floor(index / 2);
      }
      return {
        path_elements: pathElements,
        path_indices: pathIndices,
      };
    },
  };
}

/** Build the exact private witness expected by main.circom. */
export async function createVoteWitness({ secret, proposalId, choice, tree }) {
  if (!tree || tree.depth !== TREE_DEPTH) throw new Error("invalid membership tree");
  if (![0, 1, 2].includes(Number(choice))) throw new RangeError("choice must be 0, 1, or 2");
  const primitives = await createZkPrimitives();
  const leaf = await primitives.leafFromSecret(secret);
  const path = tree.proofFor(toHex32(leaf));
  const nullifier = await primitives.nullifierFromSecret(secret, BigInt(proposalId));

  return {
    proposal_id: BigInt(proposalId).toString(),
    merkle_root: fromHex32(tree.root, "merkle_root").toString(),
    choice: String(choice),
    nullifier: nullifier.toString(),
    secret: fromHex32(secret, "secret").toString(),
    path_elements: path.path_elements.map((v) => fromHex32(v).toString()),
    path_indices: path.path_indices.map(String),
  };
}
