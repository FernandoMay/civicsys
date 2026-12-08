# Evidence and report references

Status: **design, partially closable without a redeploy**. Recorded 2026-12-08.

The requirement is one path for every off-chain object:

```
chain record → CID → retrieved bytes → SHA-256 → matching on-chain hash
```

Today the contracts anchor hashes but not CIDs for evidence or reports. What can
be closed depends on which record the object hangs from.

## Proposals: closable by convention, no contract change

`BrujulaProposal.create` anchors `title_hash`, `description_hash`,
`metadata_hash` and `content_cid`. The dashboard verifies all three by fetching
`content_cid` and re-hashing the `brujula-civica/proposal-content@1` object.

`metadata` is a free-form string committed by `metadata_hash`. If it is a JSON
document with an explicit evidence list, the on-chain hash commits to every
reference:

```json
{
  "summary": "...",
  "evidence": [
    { "label": "acta", "cid": "bafy...", "sha256": "hex" },
    { "label": "presupuesto", "cid": "bafy...", "sha256": "hex" }
  ]
}
```

Retrieval is then: read proposal → fetch `content_cid` → verify the three
hashes → parse `metadata` → for each evidence CID fetch bytes, check sha256 and
re-check that the CID resolves to those bytes. A tampered metadata document
changes `metadata_hash` and is rejected before any evidence is followed.

This is a **convention plus a verifier**, not a chain guarantee: nothing forces a
proposer to include the list. The verifier can report `NO_EVIDENCE_REFERENCES`
when it is absent, which is an honest answer rather than a failure.

## Accountability reports: needs a contract change

`BrujulaAccountability.anchor` stores `report_hash` and `evidence_hash` only.
A reader holding a report hash cannot discover which CID contains the report:
IPFS resolves content by CID, not by SHA-256, and a hash is not a locator.

Options, in the order this document recommends them:

1. **Add `report_cid` and `evidence_cid` to `anchor` (or a companion
   `attach_cid(report_id, cid)` admin entrypoint).** This is the direct fix and
   requires a contract change, a new deployment and re-anchoring. It is the only
   option that makes an old report retrievable from chain data alone.
2. **Anchor a manifest whose CID is derived from the report hash.** Only works
   if the manifest is pinned under a deterministic CID that the reader can
   compute from the hash. CIDv1 of a raw block is `b` + base32(multihash), so a
   reader can construct it from the sha256 without any on-chain pointer. The
   remaining trust problem is that anyone can pin a different object under that
   CID only by breaking sha256, so this is sound; it is listed second only
   because it depends on the pinning service preserving the raw block layout.
3. **Off-chain index by the operator.** Rejected as the primary answer: it
   makes the operator necessary, which is exactly what the verification path is
   supposed to avoid.

## What is implemented now

- `pnpm audit:proposals` reuses the dashboard verifier to check every live
  proposal against its CID and reports MISMATCH/UNKNOWN per proposal. When a
  proposal verifies, it also parses the evidence list and checks every
  referenced object's sha256 (`packages/sdk/src/evidence.ts`, 7 tests).
- `pnpm verify:onchain-wasm` compares the local artifact, the committed record
  and the executable actually stored on chain. All four contracts match.
- The dashboard composer accepts the metadata document in a text field, so an
  operator can paste the evidence list today; it is not generated
  automatically yet.
- No report CID exists anywhere yet; option 1 needs a redeploy and is blocked on
  deployment keys.

## Acceptance for this area

A third person, with no help from the developer, can take a chain record, find
the object, fetch it and reproduce the anchored hash. For proposals that is one
command after the composer emits the evidence list. For reports it stays open
until a CID is anchored on-chain.
