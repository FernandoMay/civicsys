# ZK anonymity (Phase 4b)

Status: **not implemented**. No `zk_v1` mode exists and none is claimed. The UI
says "Anonimato ZK: NO EXISTE" and that statement stays until a verifier is
deployed and tested.

## What exists instead

`commitment_v1` hides the wallet from the tally, but membership is unproven and
the nullifier is caller-chosen, so it is **not** one person, one vote and not
anonymous. It must not be used for a binding decision.

## What a real `zk_v1` requires

1. **Circuit statement.**
   - Public: `proposal_id`, `merkle_root`, `choice`, `nullifier`.
   - Private: voter secret and attributes, Merkle path.
   - Constraints: `leaf = H(domain ‖ secret ‖ attrs)`; the path verifies to the
     root; `nullifier = H(secret ‖ proposal_id)`; `choice` is in the allowed set;
     the nullifier is unique per proposal (enforced by storage, not the circuit).
2. **A proof system and a Soroban verifier.** Groth16 (small proofs, per-circuit
   trusted setup), UltraHonk/Noir (universal setup, easier iteration) or Halo2.
   The verifier must run inside Soroban's resource budget. This is the first
   unknown and it is a spike, not a plan: pick one, measure a real pairing check
   on Testnet, and stop if it does not fit.
3. **A contract change.** `cast_zk(proof, public_inputs)` in BrujulaVote (or a
   separate verifier contract called by it) and `zk_v1` written to the tally only
   after the verifier returns true. This is a set-wide redeploy, because vote
   stores the other contract addresses.
4. **Setup and ceremony.** If the scheme needs a trusted setup, it needs a
   documented ceremony and its transcript. A universal setup avoids it.
5. **Independent audit** of the circuit and verifier, before any claim.

## Acceptance criteria

- A valid proof is accepted and the tally records `zk_v1`.
- Negative tests all rejected: wrong path, wrong root, wrong nullifier, reused
  nullifier, malformed proof, proof for another proposal or choice.
- The verifier is deterministic and its public inputs are exactly the on-chain
  values.
- Gas/resource cost measured on Testnet.
- The dashboard shows `zk_v1` only when the contract says so, and keeps
  `UNVERIFIED_COMMITMENT` otherwise.

## Honest ordering

The first unit is the **verifier feasibility spike**, not the circuit. Writing a
circuit before knowing the verifier fits Soroban would produce a proof nobody
can check on chain, which is the same fake guarantee in a more expensive form.
