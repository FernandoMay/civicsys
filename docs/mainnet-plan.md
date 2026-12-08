# Mainnet path

Status 2026-12-08: **not authorised, not prepared.** This document is the
honest route from here to a Mainnet decision, not an announcement.

## x402 is not a way to Mainnet

x402 is an HTTP-402 payment scheme for paying for a resource or an API call
(typically machine-to-machine). It could later monetise a hosted verifier API
("pay per verification"), and that would be a product feature with its own
threat model.

It does not deploy wasm, fund a contract, satisfy the TTL or admin criteria, or
authorise a network. Coupling a payment protocol to a deployment decision would
only make the deployment look finished because something else was built. If you
want x402, it belongs after the pilot, as a separate line of work.

## What Mainnet actually requires

From `docs/definition-of-done.md` and the RFC:

| Criterion | State on 2026-12-08 | Blocked by |
|---|---|---|
| Phase 2 complete (real content-addressed evidence) | No: all four proposals anchor a JPEG CID | M02/M04: deployment keys + `PINATA_JWT` |
| TTL keeper deployed (T14 closed) | Partial: instance + wasm yes; per-record no | Key enumerator + funded signer |
| Admin key hardening (T8) | Code yes, deployed set is 1-of-1 | Governance decision + keys |
| Independent Soroban audit | Not done | External auditor |
| Explicit user authorization | Required | Named owner approval |
| Release candidate evidence (`verify:all --live`) | Not declared | The items above |

A green test suite does not close any row of this table.

## Sequence

1. **Close Testnet acceptance.** M02/M04 (re-anchor valid content, real IPFS
   publication), then M05 (browser E2E with a funded wallet). Evidence is
   committed, not described.
2. **Independent audit** of the four contracts. The brief is
   `docs/audit/audit-brief.md` (scope, artifacts, reproduction, questions).
   Fix findings; because `BrujulaVote` stores the other addresses at
   construction, a contract change is a set-wide redeploy on Testnet first.
3. **Freeze a release candidate.** Tag the commit, run
   `./scripts/verify-all.sh --live`, and keep the wasm artifacts and the
   deployment record together. The tag is the pin: any source or toolchain
   change is a new RC.
4. **Decide governance.** Who holds the Mainnet signer keys, how many, where,
   and how a rotation is executed and monitored. The deployed Testnet set is
   currently one key; Mainnet must not repeat that. The procedure, its
   liveness consequences and the emergency cases are in
   `docs/operations/key-custody-and-rotation.md`.
5. **Write the authorization record.** `docs/audit/mainnet-authorization.md`
   names the owner, the approver, the RC tag and the date. A chat message is not
   an auditable authorization.
6. **Deploy**, deliberately and by a human with keys:
   - Mainnet passphrase, `deployments/mainnet.json`, no auto-funding.
   - The same four-contract order and wiring as Testnet (identity, proposal,
     accountability, then vote with the two addresses).
   - Keys never in CI, never in the repository, never in this environment.
7. **Verify before announcing:** `verify-deployment.sh deployments/mainnet.json`,
   `verify-onchain-wasm.ts deployments/mainnet.json` and
   `audit-admin.ts deployments/mainnet.json` must all pass.
8. **Operate:** TTL keeper on a schedule, admin-rotation monitoring, incident
   runbook, and a public evidence page that names the network.

## Cost

Do not budget from a guess. Mainnet fees are XLM and depend on the resources a
deployment consumes (wasm upload and storage rent dominate). Measure by
simulating the exact wasm with the exact constructor arguments on Testnet
first, then convert with a fee buffer. Nothing in this repository has measured
that yet, so no number is stated here.

## What this preflight can and cannot prove

`./scripts/mainnet-preflight.sh` checks the machine-checkable part: clean tree,
release tag, attestation files, wasm/record/on-chain agreement, and a
multi-signer admin set with no pending rotation. It cannot judge an audit's
quality or an owner's intent; those are the attestation files and a human
decision.

Running it today fails by design, and the failure is the current state:

```
MISSING HEAD is not an annotated release tag
MISSING docs/audit/independent-audit.md
MISSING docs/audit/mainnet-authorization.md
MISSING admin set is single-signer or has a pending rotation
```

## Why no deployment happens in this environment

- No Mainnet deployer key exists here, and none should.
- The independent audit has not happened.
- There is no authorization record.
- TTL and admin residuals are open.
- M02/M05 are open.

Deploying anyway would produce contracts whose evidence cannot be reproduced
and whose governance is one key, which is the opposite of what this project
claims.
