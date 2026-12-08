# Governance and persistence review

Date: 2026-12-08. Scope: C5 (admin rotation) and C6 (per-record TTL) from
[`docs/security-review-2026-12-08.md`](security-review-2026-12-08.md). Every
number below was read from the deployed contracts or from the source; nothing is
assumed.

## C5 — Admin rotation

### What is measured today

`pnpm audit:admin` reads the four contracts on Testnet:

```
brujula-identity        signers (1): GBL4PUJ4…GURUT   delay 86400s   pending: none
brujula-proposal        signers (1): GBL4PUJ4…GURUT   delay 86400s   pending: none
brujula-vote            signers (1): GBL4PUJ4…GURUT   delay 86400s   pending: none
brujula-accountability  signers (1): GBL4PUJ4…GURUT   delay 86400s   pending: none
```

**The N-of-N capability is implemented but the deployed governance is 1-of-1.**
The contracts support a signer set and were exercised with 2-of-2 during the
earlier live test (README: a single-key call was refused, then a 2-of-2 cancel
and revert were submitted). The revert left one signer. So today a single key
controls all four contracts, and a compromise of it is fatal.

### Is the code's behaviour deliberate?

Yes. `execute_admin_rotation` replaces the set with exactly one address, and
every contract says so in its doc comment ("Schedule a rotation to a single new
signer"). `set_signers` is the separate entrypoint that widens a set, and it
requires every current signer. The 24h delay and the public
`pending_admin_rotation` are deliberate too.

What the delay does and does not do:

- It makes a pending rotation observable for 24 hours, and the outgoing signers
  can cancel it.
- It does **not** stop a fully compromised signer set: cancel also requires the
  current signers, so if all of them are compromised the on-chain cancel is not
  available. The delay buys time for an off-chain response (freezing operations,
  publishing notice, rotating keys the attacker does not control), not for an
  on-chain defence.

### Is the deployed state acceptable for the pilot?

That is a governance decision, but the facts frame it:

- 1-of-1 means the "single-key compromise is neutralised" claim is **not true of
  the deployed set**, only of the code.
- The fix needs no redeploy: `pnpm admin:signers set` with every current signer.
- Recommended before any pilot with real participants: at least 2-of-2 with keys
  held separately, then `pnpm audit:admin --strict` must pass.
- A rotation that lands on one signer is acceptable only as a deliberate,
  announced transition whose operator widens the set immediately afterwards.

## C6 — Per-record TTL

### What is measured

From the contracts: `TTL_THRESHOLD = 100_000`, `TTL_EXTEND_TO = 1_000_000`
ledgers. At 5 s per ledger that is about 58 days. Every write extends the entry
it writes (`save`/`bump`/`touch_admin`); reads do not.

What is covered:

| Entry | Extended by |
|---|---|
| Contract instance (admin set, `next_id`, wiring) | every admin write + `ttl-keeper.sh` |
| Contract wasm | `ttl-keeper.sh` only |
| Credential, proposal, tally, vote, nullifier, root, report | the write that creates or updates it |

So a record untouched for ~58 days is evicted. That is plausible for a proposal
after its voting window, or for a credential that is never re-issued.

### The keeper's documented blocker is not the key shape

`stellar contract extend` in the pinned CLI (28.1.0) accepts `--key-xdr`
("Storage key (base64-encoded XDR)"), and `stellar contract restore` accepts the
same plus `--durability`. A composite `DataKey::Credential(Address)` is
expressible as XDR; the old note said the CLI could not express it, and that is
wrong.

What is actually missing is harder:

1. **An enumerator.** Soroban has no key iteration over contract storage. The
   keeper must learn the keys from somewhere: an indexer that consumes the
   contracts' events at write time, or an operator-supplied list.
2. **A funded signing key.** `extend` and `restore` submit transactions. The
   deployer key is not in this environment, so nothing can be executed here.
3. **An executed test.** Until a real record is extended and read back, the
   recovery path is a design, not a fact.

### Recovery, stated carefully

Evicted persistent entries can be restored (`stellar contract restore`) while
the network's archival window still holds them. That makes C6 a
availability/operability risk with a recovery path, not automatic permanent
loss - but the retention window is a network property that has not been measured
here, so it must not be treated as an indefinite backup.

### What was proven on 2026-12-08

`scripts/ttl-key.ts` builds the LedgerKey XDR for a composite `DataKey` and asks
the network for it. Against the deployed contracts:

- `Proposal(1)`, `Report(1)` and `Tally(1)` were all **FOUND**, each with its
  stored value hashed. The composite-key encoding works, so the keeper note's
  claim that the CLI cannot express these keys is wrong on the encoding.
- The public RPC reports `liveUntilLedgerSeq = 0` for those live entries, so the
  TTL cannot be read from this endpoint. That is precisely why an extension has
  to be proven by an executed transaction plus a value read-back, never by a
  command's exit code.
- `stellar contract restore` needs an evicted entry, which cannot be produced on
  demand. Restoration stays **untested**, and a successful restore must not be
  confused with recovering the original value.

### Controlled lifecycle test (to run with a funded signer)

1. Choose a record and read its value through the contract (for example
   `get_credential`), then hash it.
2. Build the key: `pnpm ttl:key proposal Proposal 1 --check` must print FOUND and
   the same value hash.
3. Extend it: `stellar contract extend --id <contract> --key-xdr '<key>' \
   --ledgers-to-extend 1000000 --source-account <SIGNER> --network testnet`.
4. Read the record again. The value must be **identical**, not merely present.
   A command that returns zero proves nothing about the stored value.
5. Only if an entry is ever evicted: `stellar contract restore --key-xdr '<key>'
   --durability persistent ...`, then read and compare with the pre-eviction
   hash. A restored entry with a different value is a failure.

### Recommendation

- Build the enumerator first (event-consumer index of `DataKey`s), then a
  record-TTL keeper that calls `extend --key-xdr`.
- Test extend and restore on a throwaway entry with a funded key before
  claiming the risk closed.
- Alternatively, add an admin-only `refresh(keys)` entrypoint to the contracts:
  it moves the enumerator problem off-chain but needs a redeploy of the whole
  set (vote stores the other addresses).
- Keep `ttl-keeper.sh` running for instance + wasm; that part is real.
