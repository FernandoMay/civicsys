# Release candidate

Status on 2026-12-08: **no RC is claimed**. This document defines what one would
have to contain and what is still missing, so the gap is a checklist rather than
an opinion.

## What an RC means here

A release candidate is a frozen commit with reproducible evidence for every
claim the product makes on Testnet. It is not "all tests pass": it is a set of
artifacts that a third person can reproduce, plus an explicit list of residual
risks that were accepted.

Mainnet is a different decision and is not implied by any of this.

## Reproducible evidence chain

Run `./scripts/verify-all.sh --live` on the candidate commit. It executes:

| Layer | Evidence |
|---|---|
| Contracts | fmt, clippy `-D warnings`, 56 tests |
| Wasm | 4 artifacts whose sha256 equal `deployments/testnet.json` |
| Deployment record | `verify-deployment.sh` offline and `--live` |
| On-chain executable | local artifact == record == code stored on chain |
| SDK | typecheck, 76 tests, build |
| Hermes | typecheck, 49 tests, build |
| Dashboard | typecheck, 125 tests, build |
| Functions | 21 tests |
| Live reads | 7 SDK tests + 2 funding tests against Testnet |
| Proposal content | `audit-proposals` verdict per live proposal |

## RC checklist

- [x] Contracts compile and their wasm reproduces the deployed hashes
- [x] Deployment record verifies offline and live
- [x] On-chain executable matches the record for all four contracts
- [x] SDK, Hermes, dashboard and function suites pass
- [x] Dashboard loads in a browser and reads real chain state
- [ ] GitHub Actions green (blocked: account locked for billing)
- [ ] Every live proposal has retrievable, hash-matching content
      (see `docs/testnet-reconciliation.md`)
- [ ] IPFS publishing verified with real credentials
- [ ] Browser E2E with a funded wallet
- [ ] Independent Soroban audit
- [ ] Residual risks in `docs/security-review-2026-12-08.md` resolved or
      explicitly accepted

## Known residual risks at this baseline

| Risk | Where it is recorded |
|---|---|
| `commitment_v1` is not one-person-one-vote | C4 in the security review |
| Report anchoring is permissionless and duplicate-friendly | C3 |
| Per-record TTL can expire | T14 / C6 |
| Admin rotation collapses to one signer when executed | C5 |
| Live Pey/CoDi settlement is not verified in this repository | README |
| No independent audit | Mainnet exit criteria |

## Freezing rule

Once an RC is declared, no contract source, wasm or deployment record changes
without a new RC. The deployment record is the pin: a toolchain bump alone
invalidates it, which is why CI pins rustc and Stellar CLI.
