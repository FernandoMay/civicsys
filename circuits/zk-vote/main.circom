pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";

template BrujulaAnonymousVote(depth) {
    // Circom rejects top-level `var`, so the domain constants live here, where
    // they are used.
    var LEAF_DOMAIN = 2026120901;
    var NULLIFIER_DOMAIN = 2026120902;

    // Public inputs, in the exact order consumed by the Soroban verifier:
    // proposal_id, merkle_root, choice, nullifier.
    signal input proposal_id;
    signal input merkle_root;
    signal input choice;
    signal input nullifier;

    // Private witness. The secret is never sent to the contract or relayer.
    signal input secret;
    signal input path_elements[depth];
    signal input path_indices[depth];

    component proposal_id_bits = Num2Bits(64);
    proposal_id_bits.in <== proposal_id;

    component secret_zero = IsZero();
    secret_zero.in <== secret;
    secret_zero.out === 0;

    // The identity issuer stores only this leaf commitment against the
    // existing credential. The voter retains secret privately.
    component leaf_hash = Poseidon(2);
    leaf_hash.inputs[0] <== secret;
    leaf_hash.inputs[1] <== LEAF_DOMAIN;

    signal nodes[depth + 1];
    nodes[0] <== leaf_hash.out;

    component path_hash[depth];
    for (var i = 0; i < depth; i++) {
        // Direction bits are constrained, not trusted witness metadata.
        path_indices[i] * (path_indices[i] - 1) === 0;

        path_hash[i] = Poseidon(2);
        path_hash[i].inputs[0] <==
            nodes[i] + path_indices[i] * (path_elements[i] - nodes[i]);
        path_hash[i].inputs[1] <==
            path_elements[i] + path_indices[i] * (nodes[i] - path_elements[i]);
        nodes[i + 1] <== path_hash[i].out;
    }
    nodes[depth] === merkle_root;

    // Domain-separated per-proposal nullifier. The contract enforces uniqueness.
    component nullifier_hash = Poseidon(3);
    nullifier_hash.inputs[0] <== secret;
    nullifier_hash.inputs[1] <== proposal_id;
    nullifier_hash.inputs[2] <== NULLIFIER_DOMAIN;
    nullifier_hash.out === nullifier;

    // The product's only valid choices are 0 (A favor), 1 (En contra),
    // and 2 (Abstención). Choice remains public; this is not a secret ballot.
    // Circom only allows quadratic constraints: split the cubic product.
    signal choice01;
    choice01 <== choice * (choice - 1);
    choice01 * (choice - 2) === 0;
}

component main {public [proposal_id, merkle_root, choice, nullifier]} =
    BrujulaAnonymousVote(16);
