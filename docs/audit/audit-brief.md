# Independent audit brief

Purpose: give an external Soroban auditor everything needed to audit the exact
code that is deployed, and to make the audit's scope a decision rather than a
conversation. This is not the audit and does not substitute for one.

## What is being audited

The four contracts in `contracts/` at the commit named in the authorization
record, built with the pinned toolchains from `deployments/testnet.json`:

| Contract | Deployed ID (Testnet) | wasm sha256 |
|---|---|---|
| brujula-identity | `CAYXQI2PR3UTEDU2JYJUMTVPB7M3NXM7YH4YJ45ONY264FUBP5ZLJXTS` | `0a6af0b6…` |
| brujula-proposal | `CC5M2DNOAOG4J3IT3XZPXZXLKBZRABTTIY5XJPDNYBUEAJE5SEZRDHAI` | `c7aa81b4…` |
| brujula-vote | `CCAC5O34PRORFLCXP5VBVJBGHDT25D3VASMN4SEY752RHKUKSU2JWNTP` | `8f6f1553…` |
| brujula-accountability | `CDTDTN3EKOXXPPIX5AP36SWCKQZPRMAGXOAUWUXDWU3LGLKWJBECIHV4` | `e1008caf…` |

The full hashes are in `deployments/testnet.json`. The auditor should reproduce
them before reading code, so the subject is the deployed bytecode and not a
working copy that drifted.

## In scope

- Authorisation on every entrypoint, especially the N-of-N admin model:
  `require_admin` loops over the signer set; rotation is scheduled, public,
  delayed 24h, cancellable and executed by the current signers.
- Cross-contract trust: vote reads identity (`is_eligible`) and proposal
  (`exists`, `is_open`). Both addresses are set in the constructor and cannot
  change.
- Money-adjacent invariants: tally accounting, nullifier uniqueness, report id
  monotonicity, storage TTL on writes.
- Failure behaviour: every unreadable state must fail closed, never default.
- The commitment mode's honesty boundary: it is not ZK and its membership is
  unverified by design.

## Out of scope

- The React dashboard, the Netlify pinning function and the Hermes engine
  (separate audits if desired).
- The ZK verifier (Phase 4b, does not exist).
- Mainnet deployment and key custody.

## Known findings to challenge, not to rediscover

`docs/security-review-2026-12-08.md` records the internal review. The auditor
should try to falsify its classifications, in particular:

| ID | Finding | Our severity |
|---|---|---|
| C1 | `create` accepts an empty `content_cid` | Low |
| C2 | `cast_public` accepts any `choice: u32` | Low |
| C3 | `anchor` is permissionless and accepts duplicates | Medium |
| C4 | `commitment_v1` is not one-person-one-vote | High if binding |
| C5 | Executed rotation collapses to one signer | Medium |
| C6 | Per-record TTL is not refreshed | Medium |

Also explicitly documented and accepted: `commitment_v1` carries an unproven
membership claim (threat T5), and the issuer is the identity trust root (T6).

## How to reproduce the evidence

```bash
rustup toolchain install 1.99.0 --target wasm32v1-none
# Stellar CLI 28.1.0 from the official release
cargo fmt --all --check
cargo clippy --all-targets -- -D warnings
cargo test --workspace
stellar contract build
sha256sum target/wasm32v1-none/release/*.wasm   # must equal deployments/testnet.json
./scripts/verify-deployment.sh deployments/testnet.json --live
node --experimental-strip-types scripts/verify-onchain-wasm.ts
node scripts/audit-admin.ts
```

`./scripts/verify-all.sh --live` runs the whole chain, including the SDK,
Hermes, dashboard and function suites.

## Questions the audit must answer

1. Can any caller move money or admin authority without the required
   authorisation, including through cross-contract calls?
2. Can a tally disagree with the ballots, or a ballot be counted twice in
   public mode?
3. Can a signer-set change be executed by fewer than all current signers, or
   without the delay?
4. Can a stored value be lost or silently replaced (TTL, key collision, id
   reuse)?
5. Is every `Result`/panic path fail-closed, with no optimistic default?
6. Does the constructor wiring leave the system in a safe state if one address
   is wrong?
7. Is the commitment mode's disclosure sufficient, or does the contract imply
   a guarantee it does not provide?

## Deliverable

A report with: findings by severity (Critical/High/Medium/Low/Info), each with a
concrete reproduction or proof sketch, the affected wasm hash, and a
disposition (fix, accept, redesign). Re-test after fixes on the same pinned
toolchain. The report path is expected at `docs/audit/independent-audit.md` so
`./scripts/mainnet-preflight.sh` can require it.

The report must additionally contain, explicitly:

- **The four audited wasm SHA-256 values** and the code state they correspond
  to (commit/tag). If any artifact changes afterwards, the report must say
  whether its conclusion still applies; an audit of different bytecode is a
  different audit.
- New findings, plus an explicit attempt to **falsify C1–C6** (not a restatement
  of them).
- A justified severity and an exploitation scenario for every finding.
- Reproducible evidence (commands, inputs, expected vs actual).
- Mitigation recommendations, and whether each one needs a redeploy.
- An explicit opinion on whether the deployed set is **fit for the intended
  use** as described in the brief.

**No Critical finding is not an approval.** C4, C5, C6 and the accepted risks
must be judged against the governance model and the actual use; Mainnet needs
its own authorization on top of the report.

## Honest note

An audit is not a rubber stamp and its absence is not a formality. The
substantive risks recorded in the threat model and the internal review are the
ones we already know; the auditor's value is in the ones this repository's
authors cannot see.
