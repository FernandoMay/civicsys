# Mainnet authorization (template)

Copy this file to `docs/audit/mainnet-authorization.md` only when it is true,
and delete every `TODO`. `scripts/mainnet-preflight.sh` reads that path and
requires it to name the current release tag, the current commit and every wasm
hash. A generic "we approve the project" does not pass.

## 1. Release this authorizes

| Field | Value |
|---|---|
| Annotated tag | TODO (must be the tag at HEAD) |
| Tag object hash | TODO (`git rev-parse <tag>`) |
| Commit | TODO (`git rev-parse HEAD`) |
| `deployments/testnet.json` sha256 | TODO |
| Toolchain | TODO (rustc + Stellar CLI, from the record) |

## 2. Artifacts

Every wasm hash from the deployment record, plus the local reproduction result:

| Contract | wasm sha256 |
|---|---|
| brujula-identity | TODO |
| brujula-proposal | TODO |
| brujula-vote | TODO |
| brujula-accountability | TODO |

- [ ] `./scripts/verify-all.sh --live` passed on this commit (attach the output)
- [ ] `./scripts/verify-onchain-wasm.ts` passed against Testnet
- [ ] `./scripts/mainnet-preflight.sh` output attached

## 3. Independent audit

| Field | Value |
|---|---|
| Auditor | TODO |
| Report path or hash | TODO (`docs/audit/independent-audit.md`) |
| Scope | TODO (four contracts + deployment) |
| Date | TODO |
| Findings accepted | TODO (list ids and disposition) |

## 4. Accepted risks

Each one is a decision, not a checkbox. Link the evidence.

- [ ] `commitment_v1` is not one-person-one-vote (C4) — accepted because TODO
- [ ] Report anchoring is permissionless (C3) — accepted because TODO
- [ ] Per-record TTL (C6) — accepted because TODO
- [ ] Admin set and liveness (C5) — accepted because TODO
- [ ] Other: TODO

## 5. Target

| Field | Value |
|---|---|
| Network | Mainnet |
| Passphrase | `Public Global Stellar Network ; September 2015` |
| Source account | TODO |
| Expected contract order | identity, proposal, accountability, vote(identity, proposal) |

## 6. Approval

The authorization is valid only when every approval below is present. An
approval is a cryptographic signature over this file's content (a signed git
commit or a detached signature), not a name typed into a table.

| Approver | Role | Public key | Signature |
|---|---|---|---|
| TODO | Owner | TODO | TODO |
| TODO | Security reviewer | TODO | TODO |
| TODO | Governance signer | TODO | TODO |

Statement to be signed:

> I have read the audit, the accepted risks and the preflight output for this
> release, and I authorize deploying exactly this commit to Stellar Mainnet.

## 7. Validity and revocation

- Valid until: TODO (a date; a stale authorization is not an authorization)
- Revocation: open a commit that marks this file REVOKED and notify every signer.
- Deployment must stop if the tag, commit or any wasm hash changes after approval.
