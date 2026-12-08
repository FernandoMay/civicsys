#!/usr/bin/env bash
set -euo pipefail

# Brújula Cívica — Mainnet preflight.
#
# Read-only gate that answers one question: may this commit be deployed to
# Mainnet? It checks the exit criteria that can be checked by a machine and
# refuses with the list of what is missing. It never deploys anything.
#
# The criteria that cannot be checked here (an audit's quality, an owner's
# intent) are represented by required attestation files that a human has to
# write and sign off. A file is not a proof, but its absence is.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

fail=0
ok() { printf '  OK      %s\n' "$*"; }
bad() { printf '  MISSING %s\n' "$*"; fail=1; }

echo "== Mainnet preflight"

echo "-- repository state"
if [ -z "$(git status --porcelain)" ]; then ok "working tree is clean"; else bad "working tree has uncommitted changes"; fi
TAG="$(git describe --tags --exact-match 2>/dev/null || true)"
if [ -n "$TAG" ]; then ok "HEAD is tagged $TAG"; else bad "HEAD is not an annotated release tag"; fi

echo "-- attestations"
if [ -s docs/audit/independent-audit.md ]; then
  ok "docs/audit/independent-audit.md"
else
  bad "docs/audit/independent-audit.md (named auditor, scope, date)"
fi

AUTH=docs/audit/mainnet-authorization.md
if [ ! -s "$AUTH" ]; then
  bad "$AUTH (copy the template; it must name the tag, the commit and every wasm hash)"
else
  ok "$AUTH"
  HEAD_SHA="$(git rev-parse HEAD)"
  if [ -n "$TAG" ] && grep -q "$TAG" "$AUTH"; then ok "authorization names tag $TAG"; else bad "authorization does not name the current tag"; fi
  if grep -q "$HEAD_SHA" "$AUTH"; then ok "authorization names commit $HEAD_SHA"; else bad "authorization does not name the current commit"; fi
  if command -v jq >/dev/null 2>&1; then
    for sha in $(jq -r '.contracts[].wasm_sha256' deployments/testnet.json); do
      grep -q "$sha" "$AUTH" || bad "authorization does not name wasm $sha"
    done
  else
    bad "jq is required to check the wasm hashes the authorization must name"
  fi
fi

echo "-- testnet release candidate evidence"
if ./scripts/verify-deployment.sh deployments/testnet.json >/dev/null 2>&1; then
  ok "deployment record matches local wasm"
else
  bad "deployment record does not match local wasm (toolchain or artifact drift)"
fi
if command -v stellar >/dev/null 2>&1; then
  if node --experimental-strip-types scripts/verify-onchain-wasm.ts >/dev/null 2>&1; then
    ok "on-chain executable matches the record"
  else
    bad "on-chain executable does not match the record"
  fi
  if node scripts/audit-admin.ts --strict >/dev/null 2>&1; then
    ok "admin set has no governance flags (multi-signer, no pending rotation)"
  else
    bad "admin set is single-signer or has a pending rotation (pnpm audit:admin)"
  fi
else
  bad "stellar CLI not available, cannot check the deployed state"
fi

echo
if [ "$fail" = 1 ]; then
  echo "MAINNET PREFLIGHT FAILED — not deployable." >&2
  exit 1
fi
echo "MAINNET PREFLIGHT PASSED. Deployment still requires an explicit human decision;"
echo "see docs/mainnet-plan.md."
