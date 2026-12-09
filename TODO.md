# Brújula Cívica — working notes

Legend: `[x]` done and verified · `[~]` implemented, not accepted end-to-end ·
`[ ]` open. A `[~]` item is never presented as finished.

## Verified

- [x] `pnpm --filter @brugulacivica/sdk test` — 88 offline tests (verifier,
      chain-shape normalisers, hashing, Merkle membership)
- [x] `pnpm --filter @brugulacivica/hermes test` — 49 deterministic-evidence
      tests, including retrieval against a real HTTP server
- [x] `pnpm --filter @brugulacivica/dashboard test` — 125 fail-closed
      rendering, wallet-boundary, publishing and commitment-disclosure tests
- [x] `pnpm test:functions` — 21 tests for the Pinata pinning function
- [x] `pnpm --filter @brugulacivica/sdk test:live` — live testnet reads
- [x] `pnpm --filter @brugulacivica/sdk test:funding` — funded neighbours vs
      Horizon
- [x] `pnpm hermes:anchor` — real retrieval → deterministic report → on-chain
      anchor, verified by reading it back
- [x] `pnpm commitment:demo` — full `commitment_v1` flow: Merkle root
      published, commitment ballot cast, tally read back
- [x] `./scripts/verify-deployment.sh deployments/testnet.json --live`
- [x] `./scripts/ttl-keeper.sh` — instance + wasm TTL refresh for all four
      contracts
- [x] Admin key hardening (T8), partially: N-of-N signer sets on all four
      contracts with a public 24h rotation delay and cancel. Single-key
      compromise is neutralised; a full signer-set compromise is still fatal.
      `stellar contract invoke` cannot drive a multi-signer contract, so
      `pnpm admin:signers` exists for that.

## Partial

- [~] **Smoke test.** `./scripts/smoke-test.sh` implements the full loop
      (credential → proposal → vote → tally → anchored report), but the
      committed `deployments/smoke-test.json` is not independent evidence of a
      fresh run: proposal #4 reused, null transaction hashes for the creation
      steps, and the only vote attributed to the admin. Re-run it with the
      deployment keys and commit the new record.
- [~] **IPFS proposal pipeline (Phase 2), first UI slice.** The dashboard has a
      Pinata-backed Netlify Function and a proposal composer, plus off-chain
      re-derivation of title/description/metadata hashes. Requires
      `PINATA_JWT`, has not been run end-to-end in this environment, and the
      current per-instance upload limit is not a durable distributed abuse
      control.
- [~] **Per-record TTL refresh (T14).** Instance + wasm are refreshed by
      `scripts/ttl-keeper.sh`. Individual records rely on extend-on-write.
      The pinned CLI does accept composite keys as raw XDR (`--key-xdr`) and
      has `contract restore`, so the blocker is not the key shape: Soroban has
      no key iteration, so a keeper needs an index of live keys and a funded
      signer, and the extend/restore path has not been executed.
      `pnpm ttl:key` builds and checks the key XDR against live entries
      (Proposal/Report/Tally resolve); the public RPC reports no TTL value, so
      closure needs an executed extend plus a value read-back.
      `docs/governance-and-persistence-review.md` records the analysis.

## Open

- [ ] **CI baseline.** GitHub Actions cannot start any job: the account is
      locked for a billing issue, so every job fails with zero steps. The
      workflow itself is sound; restore billing (or use a runner the account can
      use) and get a real green run.
- [ ] **Republish the four on-chain proposals.** Every deployed proposal
      anchors the same CID, and that object is a 117 kB JPEG, not
      `brujula-civica/proposal-content@1`. The detail view therefore reports
      MISMATCH for all four, which is the honest answer but means no live
      proposal is readable from the UI. Publish real content and re-anchor it.
- [ ] **Evidence/report content references.** The deployed contracts anchor
      evidence/report hashes but do not persist a CID for each object. Design
      and deploy an explicit reference/index path before claiming the browser
      can retrieve and verify these objects end-to-end.
- [ ] **Browser end-to-end acceptance.** With a funded testnet wallet and
      `PINATA_JWT`, exercise proposal creation, CID readback, hash mismatch,
      closed-window voting, duplicate-vote rejection, and tally re-read from a
      real browser.
- [ ] **Durable upload abuse controls.** Replace the in-memory IP rate limit in
      the proposal pinning function with a shared store and configure
      provider-side quotas/alerts.
- [ ] **Independent Soroban audit** of the four contracts.
- [ ] **ZK verifier → `zk_v1` (Phase 4b).** Not attempted on purpose. A real
      proof system is a research-grade dependency; shipping anything labelled
      `zk_v1` without one is exactly the fake-anonymity claim RFC §0.2 forbids.
      The residual risk stays open and is disclosed in the UI.
- [ ] **Automatic claim extraction (Phase 3).** Today the operator declares
      the literal claims to check. There is no extraction from unstructured
      prose.
- [x] One design source: `packages/design` is both the Tailwind preset and the
      dashboard's `publicDir`; the duplicated root `design/` tree was removed
      (dashboard build + 125 tests verified).

## Contract review notes (no redeploy available here)

Full analysis, severity and mitigation: [`docs/security-review-2026-12-08.md`](docs/security-review-2026-12-08.md).
Found while auditing the four contracts on 2026-12-08. None is exploitable by
itself, and changing a contract invalidates the recorded wasm evidence until it
is redeployed, so they are recorded rather than patched:

- `BrujulaProposal.create` accepts an empty `content_cid` (only a maximum
  length is checked). A proposal can then anchor hashes with nothing to retrieve.
- `BrujulaVote.cast_public` accepts any `choice: u32`, so the tally can grow a
  key per distinct value. Bounded by one ballot per voter, but the UI's option
  set is not enforced on chain.
- `BrujulaAccountability.anchor` is permissionless by design and does not check
  that `proposal_id` exists or that a `report_hash` is new. Spam is rate-limited
  only by transaction fees; the author is recorded.
- `BrujulaVote.cast_commitment` has no auth and no eligibility check; this is
  the disclosed `commitment_v1` limitation (membership claimed, not proven),
  not a new finding.
