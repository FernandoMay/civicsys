import { useEffect, useState } from "react";

import type { ProposalView } from "@brugulacivica/sdk";

import { verifyProposalContent, type ContentVerdict } from "../lib/content.js";

type SettledVerdict = Exclude<ContentVerdict, { status: "loading" }>;

function VerificationDimensions({ verdict }: { verdict: SettledVerdict }) {
  const availability =
    verdict.availability === "available"
      ? "Disponible"
      : verdict.availability === "unavailable"
        ? "No disponible"
        : "No comprobada";
  const integrity =
    verdict.integrity === "verified"
      ? "Verificada contra CID"
      : verdict.integrity === "failed"
        ? "Fallida: CID no coincide"
        : verdict.integrity === "chain-mismatch"
          ? "CID válido; hashes de cadena no coinciden"
          : "No comprobada";
  const semantic =
    verdict.semantic === "valid"
      ? "Esquema y hashes válidos"
      : verdict.semantic === "invalid"
        ? "Inválido"
        : "No comprobada";

  return (
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-space-xs text-xs font-code-sm text-on-surface-variant">
      <div><dt className="font-semibold">Disponibilidad</dt><dd>{availability}</dd></div>
      <div><dt className="font-semibold">Integridad</dt><dd>{integrity}</dd></div>
      <div><dt className="font-semibold">Validez semántica</dt><dd>{semantic}</dd></div>
    </dl>
  );
}

/**
 * The displayed VERIFIED state requires authenticated CID bytes, a valid
 * proposal-content@1 document, and all three field hashes matching Soroban.
 * Availability, integrity and semantic validity remain separately visible.
 */
export default function ProposalContent({ proposal }: { proposal: ProposalView }) {
  const [state, setState] = useState<ContentVerdict>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    void (async () => {
      const verdict = await verifyProposalContent(proposal);
      if (cancelled) return;
      setState(verdict);
    })();
    return () => {
      cancelled = true;
    };
  }, [proposal]);

  return (
    <div className="mt-space-md space-y-space-sm" aria-live="polite">
      {state.status === "loading" ? (
        <p className="font-code-sm text-code-sm text-outline">[PENDING] Recuperando bloques IPFS y verificando CID, esquema y hashes…</p>
      ) : state.status === "unknown" ? (
        <div className="p-space-sm bg-surface-container-low space-y-space-xs">
          <p className="font-code-sm text-code-sm text-outline font-semibold">[UNKNOWN] Evidencia no verificable</p>
          <VerificationDimensions verdict={state} />
          <p className="font-body-sm text-body-sm text-on-surface-variant">{state.reason}</p>
        </div>
      ) : state.status === "mismatch" ? (
        <div className="p-space-sm bg-error-container text-on-error-container space-y-space-xs">
          <p className="font-code-sm text-code-sm font-semibold">[MISMATCH] Evidencia no válida</p>
          <VerificationDimensions verdict={state} />
          <p className="font-body-sm text-body-sm">{state.reason}</p>
        </div>
      ) : (
        <div className="p-space-md bg-surface-container-lowest border border-primary space-y-space-sm">
          <p className="font-code-sm text-code-sm text-primary font-semibold">[VERIFIED] CID, esquema y hashes comprobados</p>
          <VerificationDimensions verdict={state} />
          <h3 className="font-headline-md text-headline-md text-on-surface">{state.title}</h3>
          <p className="font-body-md text-body-md text-on-surface whitespace-pre-wrap">{state.description}</p>
          <details>
            <summary className="font-code-sm text-code-sm text-outline cursor-pointer">Ver metadatos anclados</summary>
            <pre className="mt-space-xs whitespace-pre-wrap break-words font-code-sm text-code-sm text-on-surface">{state.metadata}</pre>
          </details>
        </div>
      )}
    </div>
  );
}
