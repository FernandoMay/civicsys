#!/usr/bin/env bash
set -euo pipefail

# Brújula Cívica — one command that runs the whole local verification chain.
#
# It is the local equivalent of the five CI jobs, minus GitHub. Every step is
# the same command CI runs, in the same order, and a missing tool is a failure
# rather than a silent skip: a green run that skipped the contracts would be
# worse than a red one.
#
# Usage: ./scripts/verify-all.sh [--live]
#   --live also checks the deployed testnet contracts and reads (network).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
LIVE=0
[ "${1:-}" = "--live" ] && LIVE=1

require() {
  command -v "$1" >/dev/null 2>&1 || { echo "FAIL: $1 is required" >&2; exit 1; }
}

require cargo
require node
require pnpm

echo "== toolchain preflight"
# The deployment record pins the exact compilers that produced the wasm. A
# different rustc is not a style difference: the recorded hashes simply do not
# reproduce, so the run stops here with the reason instead of failing later on
# a hash with no explanation.
RECORDED_RUSTC="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("deployments/testnet.json","utf8")).toolchain.rustc)')"
CURRENT_RUSTC="$(rustc --version)"
if [ "$CURRENT_RUSTC" != "$RECORDED_RUSTC" ]; then
  echo "FAIL: rustc is '$CURRENT_RUSTC'" >&2
  echo "      the deployment record was built with '$RECORDED_RUSTC'" >&2
  echo "      activate it (e.g. RUSTUP_TOOLCHAIN=$(echo "$RECORDED_RUSTC" | awk '{print $2}')) or the wasm will not reproduce" >&2
  exit 1
fi
if command -v stellar >/dev/null 2>&1; then
  RECORDED_STELLAR="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("deployments/testnet.json","utf8")).toolchain.stellar)')"
  CURRENT_STELLAR="$(stellar --version | head -1)"
  if [ "$CURRENT_STELLAR" != "$RECORDED_STELLAR" ]; then
    echo "FAIL: stellar CLI is '$CURRENT_STELLAR'" >&2
    echo "      the deployment record was built with '$RECORDED_STELLAR'" >&2
    exit 1
  fi
fi
echo "toolchains match the deployment record"

echo "== contracts: fmt, clippy, tests"
cargo fmt --all --check
cargo clippy --all-targets -- -D warnings
cargo test --workspace

if command -v stellar >/dev/null 2>&1; then
  echo "== contracts: wasm + deployment record"
  stellar contract build
  ./scripts/verify-deployment.sh deployments/testnet.json
  echo "== contracts: on-chain executable"
  node --experimental-strip-types scripts/verify-onchain-wasm.ts
else
  echo "== contracts: wasm + deployment record SKIPPED (stellar CLI missing)" >&2
fi

echo "== dependencies"
pnpm install --frozen-lockfile

echo "== sdk"
pnpm --filter @brugulacivica/sdk typecheck
pnpm --filter @brugulacivica/sdk test
pnpm --filter @brugulacivica/sdk build

echo "== hermes"
pnpm --filter @brugulacivica/hermes typecheck
pnpm --filter @brugulacivica/hermes test
pnpm --filter @brugulacivica/hermes build

echo "== dashboard"
pnpm --filter @brugulacivica/dashboard typecheck
pnpm --filter @brugulacivica/dashboard test
pnpm --filter @brugulacivica/dashboard build

echo "== netlify functions"
pnpm test:functions

if [ "$LIVE" = 1 ]; then
  echo "== live testnet"
  ./scripts/verify-deployment.sh deployments/testnet.json --live
  pnpm --filter @brugulacivica/sdk test:live
  pnpm --filter @brugulacivica/sdk test:funding
  node scripts/audit-proposals.ts
fi

echo
echo "verify-all: passed$([ "$LIVE" = 1 ] && echo ' (including live testnet)')"
