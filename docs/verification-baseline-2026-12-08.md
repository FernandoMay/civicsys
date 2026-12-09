# Verification baseline — 2026-12-08

Mission 01 of the CivicSys audit: establish what actually runs, with the
toolchains the deployment record was built with, and record what cannot run.

## Environment

| Tool | Version | Notes |
|---|---|---|
| OS | macOS arm64 | |
| rustc | 1.99.0 | matches `deployments/testnet.json` |
| Stellar CLI | 28.1.0 | matches `deployments/testnet.json` |
| Node.js | 26.13.1 | CI uses 22 |
| pnpm | 9.15.0 | matches `packageManager` |

## Results

| Check | Command | Result |
|---|---|---|
| Format | `cargo fmt --all --check` | pass |
| Lints | `cargo clippy --all-targets -- -D warnings` | pass |
| Contract tests | `cargo test --workspace` | **56/56** |
| wasm build | `stellar contract build` | 4 artifacts |
| wasm reproducibility | `sha256sum` vs `deployments/testnet.json` | **4/4 hashes identical** |
| Deployment record | `./scripts/verify-deployment.sh deployments/testnet.json` | **PASSED** |
| Live on-chain record | `./scripts/verify-deployment.sh deployments/testnet.json --live` | **PASSED** |
| On-chain wasm | `node scripts/verify-onchain-wasm.ts` | **4/4**: local artifact == record == executable stored on chain |
| SDK offline | `pnpm --filter @brugulacivica/sdk test` | **88/88** |
| SDK live | `pnpm --filter @brugulacivica/sdk test:live` | **7/7** |
| SDK funding | `pnpm --filter @brugulacivica/sdk test:funding` | **2/2** |
| Hermes | `pnpm --filter @brugulacivica/hermes test` | **49/49** |
| Dashboard | `pnpm --filter @brugulacivica/dashboard test` | **125/125** |
| Functions | `pnpm test:functions` | **21/21** |
| Dashboard typecheck | `pnpm --filter @brugulacivica/dashboard typecheck` | pass |
| Dashboard build | `pnpm --filter @brugulacivica/dashboard build` | pass |

## GitHub Actions is blocked, and it is not the code

Run [#146](https://github.com/FernandoMay/civicsys/actions/runs/38346381018) has
five failed jobs, no runner assigned, no steps and no logs. The annotation on
every job is:

> The job was not started because your account is locked due to a billing issue.

That is the whole failure. The workflow file is valid and the five jobs map to
the checks above, which pass locally. Restoring billing (or enabling Actions on
the account) is the only way to get a real CI signal; nothing in the repository
can fix it.

## One real defect found and fixed while establishing the baseline

`@stellar/stellar-sdk` was pinned at 17.2.1, whose XDR definitions cannot parse
the current testnet ledger header (`LedgerHeader.scpValue.ext` has a newer enum
value). `getLatestLedger()` threw, the SDK correctly left `evidence.ledger` as
`null`, and the live test that requires ledger evidence failed with
`actual value must be number or bigint, received "object"` (the object was
`null`). Updating to 17.5.0 fixes the parse; the live suite is 7/7 again.
The test was right to fail: it caught dependency drift against the live network.

## Not verified here

- Browser end-to-end acceptance with a funded wallet and `PINATA_JWT`.
- `scripts/ttl-keeper.sh`: it writes to chain and needs the deployment keys.
- Real IPFS publication: no pinning credentials.
- Mainnet: not authorised and not prepared.
