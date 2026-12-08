# Testnet reconciliation

Status: **open**. Recorded 2026-12-08 against the deployments in
`deployments/testnet.json`.

## What the chain says

Read with `stellar contract invoke --send=no` against
`CC5M2DNOAOG4J3IT3XZPXZXLKBZRABTTIY5XJPDNYBUEAJE5SEZRDHAI` (brujula-proposal).
All four proposals exist and are readable.

| # | content_cid | title_hash (first 16) | description_hash (first 16) | metadata_hash (first 16) |
|---|---|---|---|---|
| 1 | `bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi` | `08f877c33ab12465` | `140a5bf9a3d42a0a` | `99ecf3c2197caf61` |
| 2 | `bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi` | `62e1cea61840c9db` | `a99990c36e27e847` | `6463a6809358955e` |
| 3 | `bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi` | `08f877c33ab12465` | `140a5bf9a3d42a0a` | `99ecf3c2197caf61` |
| 4 | `bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi` | `971f58e15323e58c` | `f3e52a9930dacf7d` | `0c62cfd164d2dc38` |

Every proposal anchors the **same** CID.

## What the CID resolves to

Fetched independently from three gateways that answered:

| Gateway | HTTP | Content-Type | Bytes | sha256 |
|---|---|---|---|---|
| `gateway.pinata.cloud` | 200 | `image/jpeg` | 119,762 | `c7d01489080858c500065836c658f847a6ca67c4864619212be4f8200e4bbace` |
| `4everland.io` | 200 | `image/jpeg` | 119,762 | `c7d01489080858c500065836c658f847a6ca67c4864619212be4f8200e4bbace` |
| `ipfs.filebase.io` | 200 | `image/jpeg` | 119,762 | `c7d01489080858c500065836c658f847a6ca67c4864619212be4f8200e4bbace` |

The object is a JPEG, not `brujula-civica/proposal-content@1` JSON, and it is
larger than the 64 KiB ceiling the pinning function and the viewer enforce. The
dashboard is therefore right to report `MISMATCH` for all four.

`pnpm audit:proposals` reproduces this verdict using the same verifier the
dashboard uses (`apps/dashboard/src/lib/content.ts`), so the CLI and the UI
cannot drift:

```
#1  MISMATCH  bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi
     El contenido supera el límite admitido de 64 KiB.
...
0/4 proposals have readable, hash-matching content.
```

## Why it cannot be closed from this environment

- The proposal contract has no update entrypoint: content is fixed at
  `create`. Reconciliation means creating new proposals with correct content
  and cancelling the old ones, which needs the proposer and admin keys.
- Publishing needs `PINATA_JWT` with the `pinFileToIPFS` permission.
- The deployment keys are deliberately not in the repository.

## Procedure to close it

1. Build the JSON with the dashboard's composer (or `ProposalComposer` tests as
   the reference for the exact shape):

   ```json
   { "schema": "brujula-civica/proposal-content@1",
     "title": "...", "description": "...", "metadata": "...",
     "created_at": "..." }
   ```

2. Pin it through the Pinata function with production credentials.
3. Fetch the CID back through two gateways and recompute the three hashes.
4. `stellar contract invoke ... -- create` with the proposer key, the three
   hashes, the new CID, the evidence root and the window.
5. Cancel the superseded proposal with the admin key (evented, reason hash).
6. Re-run `pnpm audit:proposals` until every live proposal reports `VERIFIED`.
7. Re-run the smoke test and commit the new `deployments/smoke-test.json`.

Steps 2–5 are the blocked ones. Steps 1, 6 and 7 are already automated.
