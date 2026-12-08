# Key custody and rotation

Status: **procedure, not executed**. The deployed admin set is 1-of-1 (measured
2026-12-08 with `pnpm audit:admin`), so nothing below is in force yet.

## The property this protects

Every privileged call requires **all** signers (N-of-N). There is no threshold.
That has two consequences that custody has to answer, not hide:

1. **A compromised or unavailable signer can block everything.** The attacker
   cannot act alone, but they can refuse to sign, and a rotation needs every
   current signer. Liveness depends on every holder cooperating.
2. **A lost key is unrecoverable by the contract.** With 2-of-2, losing one key
   means no rotation, no `set_signers`, no admin action ever again. The only
   defence is a backup of every key that is itself secure, or a planned move to a
   threshold scheme (a contract change with its own ADR and redeploy).

Do not widen the set without deciding how each key is backed up and how a
compromise is handled.

## Roles

| Role | Responsibility |
|---|---|
| Signer | Holds one key, reviews every privileged transaction, signs or refuses |
| Ceremony coordinator | Builds the transaction, collects signatures, never holds a key |
| Observer | Independent person who watches `pending_admin_rotation` and events |
| Owner | Authorises what the signer set may do; signs the Mainnet authorization |

No person should be both coordinator and sole signer, and the observer must not
be a signer.

## Storage rules

- Keys live on hardware wallets or offline machines, never on a laptop, never
  in CI, never in this repository.
- Each signer has an encrypted backup in a separate physical location from the
  primary.
- The Stellar CLI keystore (`~/.config/stellar`) is for Testnet only. A Mainnet
  key must not be created there.
- Public addresses and verified signer lists are committed; secrets are not.

## Procedure: widen the set (Testnet, no contract change)

Every current signer must sign. `scripts/admin-signers.ts` assembles the
authorizations; `stellar contract invoke` cannot.

```bash
# 1. inspect before touching anything
pnpm audit:admin

# 2. widen (all CURRENT signers authorise)
pnpm admin:signers set --contract brujula-identity \
  --keys brujula-deployer --new-keys brujula-deployer,brujula-admin-2 --send

# 3. read it back from chain, not from the command output
pnpm audit:admin --strict          # must show 2 signers and no flags

# 4. prove the property, not just the state
#    a single-key privileged call must be REFUSED
```

Repeat for the other three contracts, then repeat the negative test. A set that
reads as 2-of-2 but still accepts one key is worse than a 1-of-1 set.

## Procedure: scheduled rotation (24h public delay)

```bash
pnpm admin:signers schedule --contract brujula-identity --keys <all> --to G... --send
pnpm audit:admin                  # PENDING_ROTATION must be visible, with the ETA
# during the window: observers review; the outgoing signers may cancel
pnpm admin:signers cancel  --contract brujula-identity --keys <all> --send
pnpm admin:signers execute --contract brujula-identity --keys <all> --send
pnpm audit:admin                  # new set, no pending rotation
```

`execute` replaces the set with **one** address. The operator must widen it
again immediately, or the next rotation starts from a single key.

## Emergency procedures

| Event | Action |
|---|---|
| One key suspected compromised | The other signers must rotate now. If every signer still cooperates, schedule and execute a rotation; if the suspect refuses, on-chain recovery is impossible and the incident is a governance failure, not an ops one. |
| One key lost | No admin action is possible. Search the backup. This is why backups are part of the set's definition. |
| Rotation pending and unexplained | Cancel it with all current signers; investigate before re-scheduling. |
| Contract instance or wasm near expiry | Run `scripts/ttl-keeper.sh` with a funded source; see C6. |

## Verification is a negative test

A signer-set change is only verified when:

1. `admin_signers` read from chain equals the intended set;
2. each intended signer can authorise;
3. **one signer alone is refused** by a privileged call.

(3) is the one that proves N-of-N rather than N names in storage. It was done
once on Testnet for a 2-of-2 cancel and revert; it must be repeated after every
change.

## Mainnet

Mainnet keys are generated in a separate, offline ceremony after the audit and
the authorization. This environment must never hold them.
