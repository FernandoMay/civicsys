# Brújula Cívica — Groth16 anonymous membership circuit

This directory contains the first circuit version authorized by
BRUJULA-CIVICA-ARCH-002.

## Statement

The circuit proves that the voter knows a secret whose domain-separated
Poseidon leaf is included in the proposal's public depth-16 membership tree.
It derives a per-proposal nullifier without exposing the leaf, secret, or
Merkle path.

Public input order is fixed and must match the verifier and vote contract:

1. proposal_id
2. merkle_root
3. choice
4. nullifier

Private witness:

- secret
- path_elements[16]
- path_indices[16]

The leaf domain is 2026120901 and the nullifier domain is 2026120902.
Choice is constrained to 0, 1, or 2. Proposal ID is constrained to 64 bits.

Changing any domain, depth, hash parameters, or public input order requires a
new circuit version, new setup, new verification key, and redeployment.

## Build

Install the pinned dependencies in this directory, then compile with Circom
2.1.6:

```sh
npm install
mkdir -p build
circom main.circom --r1cs --wasm --sym -l node_modules -o build
```

The compiler must resolve circomlib from this directory's node_modules.

## Groth16 setup

Do not use a one-person, undocumented setup for production. Use a public
BN254 Powers of Tau transcript with at least one honest contributor, then
perform and document a circuit-specific phase-2 contribution.

A reproducible local flow (for development only):

```sh
snarkjs powersoftau new bn128 16 pot16_0000.ptau
snarkjs powersoftau contribute pot16_0000.ptau pot16_0001.ptau --name="contributor-1" -e="$PTAU_ENTROPY"
snarkjs powersoftau prepare phase2 pot16_0001.ptau pot16_final.ptau
snarkjs groth16 setup build/main.r1cs pot16_final.ptau vote_0000.zkey
snarkjs zkey contribute vote_0000.zkey vote_final.zkey --name="circuit-contributor" -e="$ZKEY_ENTROPY"
snarkjs zkey export verificationkey vote_final.zkey verification_key.json
```

For production, publish the source of entropy instructions, contributor
identities or pseudonyms, transcript, final zkey digest, verification-key
digest, and independent transcript checks. A local one-person ceremony is not
a production trust ceremony.

## Prove and verify

The browser prover must generate the witness locally. It must not upload the
secret, witness, or Merkle path to the relayer.

```sh
snarkjs groth16 prove vote_final.zkey witness.wtns proof.json public.json
snarkjs groth16 verify verification_key.json public.json proof.json
```

The four public signals in public.json must be in the order listed above.
Before a release, the same proof must pass both local snarkjs verification and
the deployed Soroban verifier.

## Important privacy boundary

A valid proof hides which credential leaf was used, but a direct transaction
still exposes its source account. The anonymous UI path must use the shared
relayer. The choice remains public. This is membership unlinkability, not a
secret ballot.
