# Groth16 evidence (development setup)

Circuit: `main.circom`, depth 16, 4450 non-linear constraints.
Compiled with Circom 2.1.6; setup and proof with `snarkjs@0.7.6`.

The `ptau` was generated locally (powers of tau, power 13) because the public
downloads answered 403 from this environment. It is a DEVELOPMENT ceremony,
not a production trusted setup: the `zkey` here must not be used for a real
deployment without a documented multi-party ceremony.

## Results

- `snarkjs groth16 verify verification_key.json public.json proof.json`: **OK**
- Same verification with `choice` changed in `public.json`: **Invalid proof**

Public inputs of the valid proof (proposal_id, merkle_root, choice, nullifier):

```
[
 "42",
 "2207614182654898064725242323541687208710004220009175292671766151229193855098",
 "2",
 "15230615227897376652644776263513105920662962034279698342434096198783117012306"
]```

The witness and the voter secret are deliberately NOT committed.

## Hashes

| artifact | sha256 |
|---|---|
| `build/main.r1cs` | `8e90199ad9cb6a07b379491b9f6220ffc35ff6a9cc72b201fd2aad7124f24db0` |
| `build/main_js/main.wasm` | `1fc2b9450add8f309ad9ccdb0fc1e4a7bfc9ff81faf8f65643985886b8086681` |
| `evidence/verification_key.json` | `fc606c933bf622956d1feb315a1715c1f233efaa12d1f33750e040d0ec3ef46a` |
| `evidence/proof.json` | `75e28eb96c4ea3a75a846b74489e708d7f1a05c3036de8e5ce66243eaf3277ef` |
| `evidence/public.json` | `25c17e52400e23529dfa5df0437dec963c13bd7a44172b699bd5261a43fa2436` |
| `evidence/main_final.zkey` | `21b5ed11d4a8bb592f52b20cf2883bbb706c1295450d090c43d0049874dbe256` |
| `/tmp/pot13_final.ptau` | `a76b6a219ac1aee210c858f29db7bb6291d633570adc5fe52a634ee58b63f468` |
