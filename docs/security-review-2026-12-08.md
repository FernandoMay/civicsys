# Contract security review

Date: 2026-12-08. Scope: the four deployed Soroban contracts in
`contracts/` (identity, proposal, vote, accountability), their admin surface and
their cross-contract wiring. Method: source review of every mutating entrypoint
and its authorisation, the 56 contract tests, clippy with warnings denied, and a
byte-for-byte reproduction of the deployed wasm.

This is an internal review, not an independent audit. Nothing here replaces the
audit that Mainnet requires.

## Severity rubric

| Level | Meaning |
|---|---|
| Critical | Moves money or admin authority without authorisation |
| High | Breaks the integrity of the result (one person, one vote; tally) |
| Medium | Degrades trust in what the system reports, or can deny service |
| Low | Data-quality or hygiene issue with a bounded effect |
| Info | Worth recording; no action implied |

## Summary

No Critical finding. No authorisation bypass was found: every mutating admin
entrypoint calls `require_admin`, which requires **every** signer, and every
user entrypoint calls `require_auth()` on the address it acts for.

| # | Finding | Severity | Redeploy needed |
|---|---|---|---|
| C1 | `create` accepts an empty `content_cid` | Low | Optional |
| C2 | `cast_public` accepts any `choice: u32` | Low | No |
| C3 | `anchor` is permissionless and accepts duplicates | Medium | Recommended |
| C4 | `commitment_v1` is not one-person-one-vote | High **if used for a binding decision** | No (needs ZK, Phase 4b) |
| C5 | An executed rotation collapses N-of-N to one signer | Medium | No (by design) |
| C6 | Per-record TTL is not refreshed | Medium (availability) | Maybe |
| C7 | `anchor` does not check the proposal exists | Low | Recommended |
| C8 | `issue` does not bind one commitment to one subject | Low | No (issuer trust) |

## C1 — `create` accepts an empty `content_cid`

`BrujulaProposal.create` checks only `content_cid.len() > MAX_CID_LEN`. An empty
string is a valid `String`, so a proposal can be created with hashes and no
content address.

- Impact: an unreadable proposal in the public list; the dashboard reports
  UNKNOWN/MISMATCH honestly. No money and no vote is affected.
- Exploitability: needs a funded proposer account and pays fees.
- Existing control: the dashboard composer obtains the CID from the pinning
  function and aborts when it is missing, so the official path cannot produce it.
- Mitigation: reject `content_cid.is_empty()` (and, ideally, validate its
  prefix) in the contract. Bundle it with the next redeploy rather than doing
  one for it alone.

## C2 — `cast_public` accepts any `choice: u32`

There is no option count in `Proposal`, so the contract cannot bound the value.

- Impact: an eligible voter can add one unexpected key to the tally map. The
  dashboard renders every key it reads and the verifier checks
  `total == sum(counts)`, so the odd value is visible rather than hidden.
- Mitigation: none needed on chain today. A bound would require storing the
  option count in the proposal (a schema change and a redeploy). Off-chain the
  UI already restricts the submitted values.

## C3 — `anchor` is permissionless and accepts duplicates

Any address may anchor any `report_hash`/`evidence_hash` pair for any
`proposal_id`, repeatedly. The author is recorded and the entry is append-only.

- Impact: the report log is a log of *claims by whoever anchored them*, not a
  list of authoritative platform reports. A reader who treats every entry as
  official is misled, and the same report can appear many times.
- Existing control: `ReportAnchored` carries the author, and the dashboard reads
  reports from chain rather than trusting a server.
- Mitigation now (no redeploy): the dashboard must label each report with its
  author and must not present "anchored" as "verified". A report is verified
  only when its hashes are reproduced from retrieved content.
- Mitigation later (redeploy): unique `(report_hash)` and an existence check on
  `proposal_id` (cross-contract read), or a permissioned anchor for the
  official log plus an open permissionless log kept separate.

## C4 — `commitment_v1` is not one-person-one-vote

`cast_commitment` requires no authentication and no eligibility check. The
nullifier is supplied by the caller and is not derived or verified in any way,
so the same person can submit unlimited ballots with distinct nullifiers. The
membership root only proves that the admin published *some* root.

- Impact: **if a decision used this mode, its result would be forgeable by
  anyone**. That is stronger than "privacy is unproven" and it must be said
  plainly.
- Existing controls: the mode is labelled `commitment_v1`, never `zk_v1`; the
  dashboard discloses `UNVERIFIED_COMMITMENT`; the verifier never returns a
  ZK verdict; the mode is only enabled when an admin published a root.
- Mitigation now: do not use commitment ballots for a binding outcome. The
  dashboard disclosure now states the ballot-stuffing consequence explicitly.
- Mitigation later: a real ZK verifier (Phase 4b), which is what would bind a
  nullifier to a membership proof.

## C5 — An executed rotation collapses N-of-N to one signer

`execute_admin_rotation` sets the signer set to the single new address. The
24-hour public delay and the outgoing signers' ability to cancel are the
controls, and they are real.

- Impact: after execution, one key controls the contract until `set_signers`
  widens it again.
- Mitigation: operational (widen immediately after a rotation, monitor
  `pending_admin_rotation`). A contract change to make the target a signer set
  would be a schema change and is not recommended without a new ADR.

## C6 — Per-record TTL is not refreshed

Instance and wasm TTL are refreshed by `scripts/ttl-keeper.sh`; individual
records rely on extend-on-write. A long-lived proposal or credential can
therefore expire while the contract stays alive. This is threat T14 and is
already documented.

- Mitigation: direct RPC access to `extendFootprintTtl`, or a contract-level
  refresh entrypoint (redeploy).

## C7/C8 — Low findings

- `anchor` does not check that `proposal_id` exists, so reports can be attached
  to nothing. Cheap to add during the next redeploy.
- `issue` stores a caller-supplied commitment and does not check it is non-zero
  or unique across subjects. The issuer is the trust root, and commitment
  membership is unverified until Phase 4b, so this is recorded rather than
  patched.

## Why a contract redeploy is not a one-contract operation

`BrujulaVote` stores the identity and proposal addresses at construction and has
no setter. Redeploying the proposal or identity contract therefore requires
redeploying vote as well, and re-running the smoke test and evidence record for
the new set. Any redeploy must be planned as a set, with a migration note for
off-chain readers, not as a single-contract patch.

## Recommendation

1. Do not redeploy for C1 or C2 alone.
2. Bundle C1, C3 (dedup) and C7 into the next planned redeploy, together with a
   migration note and a new `deployments/testnet.json`.
3. Keep `commitment_v1` out of binding decisions; the honest label and the new
   disclosure are the only controls until Phase 4b.
4. Get the independent Soroban audit before Mainnet.
