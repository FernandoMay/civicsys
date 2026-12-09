/**
 * Fail-closed verification of an on-chain tally.
 * Source of truth: RFC BRUJULA-CIVICA-ARCH-001 §3.3 / §6.
 *
 * Pure functions — no I/O — so every rule is unit-testable and deterministic.
 */

import type { TallyView } from "./types.js";

export type CheckState = true | false | "unknown";

export interface Check {
  id: string;
  state: CheckState;
  detail: string;
}

export type Verdict = "verified" | "mismatch" | "unknown";

export interface VerificationResult {
  verdict: Verdict;
  checks: Check[];
  tally: TallyView | null;
  /** verification_mode of the tally, or null when no tally exists. */
  mode: string | null;
}

/** Modes implemented by the vote contract. ZK modes stay unknown until the
 * verifier deployment is independently evidenced by the caller.
 */
export const KNOWN_MODES = ["public_v1", "commitment_v1", "zk_v1", "mixed_v1"] as const;

export interface VerifyOptions {
  /**
   * Only set true after the verifier address, WASM hash, verification-key
   * digest, and a live valid/invalid proof pair are independently checked.
   * Default false: ZK modes remain unknown. A shared relayer is separately
   * required to hide the voter's transaction source account.
   */
  zkVerifierDeployed?: boolean;
}

function isNonNegIntKey(k: unknown): k is number {
  return typeof k === "number" && Number.isInteger(k) && k >= 0;
}

/**
 * Verify internal consistency of a tally read from the chain.
 *
 * - `verified`: every deterministic rule holds.
 * - `mismatch`: at least one rule demonstrably fails (tampering/corruption).
 * - `unknown`: no tally exists, or a property cannot be proven yet (e.g. a
 *   `zk_*` mode without a verified verifier). NEVER reported as verified.
 */
export function verifyTally(
  tally: TallyView | null,
  opts: VerifyOptions = {},
): VerificationResult {
  if (tally === null) {
    return {
      verdict: "unknown",
      checks: [
        {
          id: "tally_exists",
          state: "unknown",
          detail: "no tally recorded on-chain for this proposal",
        },
      ],
      tally: null,
      mode: null,
    };
  }

  const checks: Check[] = [];
  const mode = String(tally.verification_mode);

  const knownModeVotes = tally.public_votes + tally.commitment_votes;
  const zkVotes = tally.total - knownModeVotes;
  const includesZkVotes = zkVotes > 0n;
  const hasZkMode = mode === "zk_v1" || (mode === "mixed_v1" && includesZkVotes);

  // 1. A ZK tally is only recognized when deployment evidence confirms the
  // verifier address and code. A mixed tally with ZK ballots has the same gate.
  if (hasZkMode) {
    checks.push({
      id: "mode_recognized",
      state: opts.zkVerifierDeployed ? true : "unknown",
      detail: opts.zkVerifierDeployed
        ? `mode=${mode}: verifier deployment evidence supplied; transaction-layer anonymity still depends on relayer use`
        : `mode=${mode}: ZK verifier deployment is not yet independently evidenced`,
    });
  } else if ((KNOWN_MODES as readonly string[]).includes(mode)) {
    checks.push({ id: "mode_recognized", state: true, detail: `mode=${mode}` });
  } else {
    checks.push({
      id: "mode_recognized",
      state: false,
      detail: `mode=${mode} is not a known Brújula Cívica verification mode`,
    });
  }

  // 2. counts must be well-formed
  let countsOk = true;
  let countsDetail = "";
  let sum = 0n;
  for (const [k, v] of tally.counts) {
    if (!isNonNegIntKey(k) || typeof v !== "bigint" || v < 0n) {
      countsOk = false;
      countsDetail = `invalid count entry ${String(k)} => ${String(v)}`;
      break;
    }
    sum += v;
  }
  checks.push({
    id: "counts_well_formed",
    state: countsOk,
    detail: countsOk ? `${tally.counts.size} choice buckets` : countsDetail,
  });

  // 3. total == sum(counts)
  if (countsOk) {
    checks.push({
      id: "total_equals_sum_counts",
      state: sum === tally.total,
      detail: `sum(counts)=${sum} total=${tally.total}`,
    });
  }

  // 4. Known-mode counts may never exceed total. The remainder is the
  // derived ZK count because the on-chain Tally schema stays backward-compatible.
  const splitOk = tally.total >= 0n && knownModeVotes <= tally.total;
  checks.push({
    id: "total_covers_mode_split",
    state: splitOk,
    detail: `public=${tally.public_votes} commitment=${tally.commitment_votes} zk=${zkVotes} total=${tally.total}`,
  });

  // 5. The stored mode must exactly describe which ballot classes are present.
  const publicPresent = tally.public_votes > 0n;
  const commitmentPresent = tally.commitment_votes > 0n;
  const zkPresent = zkVotes > 0n;
  const presentModes = [publicPresent, commitmentPresent, zkPresent].filter(Boolean).length;
  let modeConsistent = false;
  let modeDetail = "";
  if (mode === "public_v1") {
    modeConsistent = publicPresent && !commitmentPresent && !zkPresent;
    modeDetail = "public_v1 requires only public ballots";
  } else if (mode === "commitment_v1") {
    modeConsistent = commitmentPresent && !publicPresent && !zkPresent;
    modeDetail = "commitment_v1 requires only commitment ballots";
  } else if (mode === "zk_v1") {
    modeConsistent = zkPresent && !publicPresent && !commitmentPresent;
    modeDetail = "zk_v1 requires only ZK ballots";
  } else if (mode === "mixed_v1") {
    modeConsistent = presentModes > 1;
    modeDetail = "mixed_v1 requires at least two ballot classes";
  }
  checks.push({
    id: "mode_consistent_with_split",
    state: modeConsistent,
    detail: modeDetail || `unrecognized mode=${mode}`,
  });

  // 6. no negative or impossible mode counts
  const nonNegative =
    tally.total >= 0n &&
    tally.public_votes >= 0n &&
    tally.commitment_votes >= 0n &&
    splitOk;
  checks.push({
    id: "votes_non_negative",
    state: nonNegative,
    detail: nonNegative ? "all values >= 0" : "negative value detected",
  });

  const verdict: Verdict = checks.some((c) => c.state === false)
    ? "mismatch"
    : checks.some((c) => c.state === "unknown")
      ? "unknown"
      : "verified";

  return { verdict, checks, tally, mode };
}
