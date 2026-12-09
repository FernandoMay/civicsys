/**
 * Off-chain proposal verification.
 *
 * The gateway is an untrusted transport only. The SDK verifies the CID block
 * before JSON parsing; this module then validates proposal-content@1 and the
 * three field hashes anchored in Soroban.
 */

import {
  CODEC_DAG_PB,
  CODEC_RAW,
  decodeCid,
  sha256Utf8,
  verifyCidContent,
  type ProposalView,
} from "@brugulacivica/sdk";

export interface VerificationDimensions {
  availability: "available" | "unavailable" | "not-checked";
  integrity: "verified" | "failed" | "chain-mismatch" | "not-checked";
  semantic: "valid" | "invalid" | "not-checked";
}

export type ContentVerdict =
  | { status: "loading" }
  | ({ status: "verified"; title: string; description: string; metadata: string } & VerificationDimensions)
  | ({ status: "mismatch"; reason: string } & VerificationDimensions)
  | ({ status: "unknown"; reason: string } & VerificationDimensions);

/** Public gateways are interchangeable transports, never trust anchors. */
const GATEWAYS = [
  "https://gateway.pinata.cloud/ipfs/",
  "https://ipfs.io/ipfs/",
] as const;

const MAX_BLOCK_BYTES = 2 * 1024 * 1024;
const MAX_CONTENT_BYTES = 64 * 1024;
const GATEWAY_TIMEOUT_MS = 12_000;

interface ProposalContentV1 {
  schema: string;
  title: string;
  description: string;
  metadata: string;
  created_at: string;
}

const SCHEMA = "brujula-civica/proposal-content@1";

async function readBoundedBlock(response: Response): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BLOCK_BYTES) {
    throw new Error("El bloque supera el límite de transporte de 2 MiB.");
  }

  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_BLOCK_BYTES) {
      throw new Error("El bloque supera el límite de transporte de 2 MiB.");
    }
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BLOCK_BYTES) {
        await reader.cancel();
        throw new Error("El bloque supera el límite de transporte de 2 MiB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function isUnavailableError(error: unknown): boolean {
  return error instanceof Error && error.message === "block unavailable from every source";
}

function isIntegrityFailure(error: unknown): boolean {
  return error instanceof Error && error.message === "block does not hash to the CID";
}

function isInvalidUnixFs(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("filesize does not match") ||
    error.message.includes("blocksizes without links") ||
    error.message.includes("not a file") ||
    error.message.includes("dag-pb:") ||
    error.message.includes("unixfs:") ||
    error.message.includes("truncated varint") ||
    error.message.includes("varint is too long")
  );
}

/**
 * Verifies three independent facts:
 * - availability: at least one gateway returned the block;
 * - integrity: the returned block hashes to the on-chain CID;
 * - semantics: the authenticated bytes match proposal-content@1 and the
 *   three field digests anchored in Soroban.
 */
export async function verifyProposalContent(
  proposal: Pick<ProposalView, "content_cid" | "title_hash" | "description_hash" | "metadata_hash">,
): Promise<ContentVerdict> {
  let decoded: ReturnType<typeof decodeCid>;
  try {
    decoded = decodeCid(proposal.content_cid);
  } catch (error) {
    return {
      status: "unknown",
      availability: "not-checked",
      integrity: "not-checked",
      semantic: "not-checked",
      reason: error instanceof Error ? error.message : "El CID no se pudo interpretar.",
    };
  }

  if (decoded.codec !== CODEC_RAW && decoded.codec !== CODEC_DAG_PB) {
    return {
      status: "unknown",
      availability: "not-checked",
      integrity: "not-checked",
      semantic: "not-checked",
      reason: `Codec CID no soportado: 0x${decoded.codec.toString(16)}.`,
    };
  }
  if (decoded.multihash.code !== 0x12 || decoded.multihash.digest.byteLength !== 32) {
    return {
      status: "unknown",
      availability: "not-checked",
      integrity: "not-checked",
      semantic: "not-checked",
      reason: "Multihash no soportado: se requiere sha2-256 de 32 bytes.",
    };
  }

  let sawAvailableBlock = false;
  let integrityFailure = false;
  let semanticFailure = false;
  let authenticatedButUnsupported = false;
  let contentLimitFailure = false;
  let lastError = "Ninguna pasarela IPFS entregó el bloque.";

  for (const gateway of GATEWAYS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS);
    try {
      const bytes = await verifyCidContent(
        proposal.content_cid,
        async (cid) => {
          const response = await fetch(`${gateway}${encodeURIComponent(cid)}`, {
            signal: controller.signal,
            headers: { accept: "application/vnd.ipld.raw, application/octet-stream, */*" },
          });
          if (!response.ok) return null;
          sawAvailableBlock = true;
          return readBoundedBlock(response);
        },
        { maxBlockBytes: MAX_BLOCK_BYTES, maxContentBytes: MAX_CONTENT_BYTES },
      );

      if (bytes.byteLength > MAX_CONTENT_BYTES) {
        return {
          status: "mismatch",
          availability: "available",
          integrity: "verified",
          semantic: "not-checked",
          reason: "El contenido autenticado supera el límite admitido de 64 KiB.",
        };
      }

      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        return {
          status: "mismatch",
          availability: "available",
          integrity: "verified",
          semantic: "invalid",
          reason: "Los bytes autenticados no son UTF-8 válido.",
        };
      }

      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        return {
          status: "mismatch",
          availability: "available",
          integrity: "verified",
          semantic: "invalid",
          reason: "Los bytes autenticados no contienen JSON válido.",
        };
      }

      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return {
          status: "mismatch",
          availability: "available",
          integrity: "verified",
          semantic: "invalid",
          reason: "El objeto IPFS no tiene el formato de propuesta esperado.",
        };
      }

      const p = payload as Record<string, unknown>;
      if (
        p.schema !== SCHEMA ||
        typeof p.title !== "string" ||
        typeof p.description !== "string" ||
        typeof p.metadata !== "string" ||
        typeof p.created_at !== "string"
      ) {
        return {
          status: "mismatch",
          availability: "available",
          integrity: "verified",
          semantic: "invalid",
          reason: "El contenido íntegro no cumple brujula-civica/proposal-content@1.",
        };
      }

      const c = p as unknown as ProposalContentV1;
      const [titleHash, descriptionHash, metadataHash] = await Promise.all([
        sha256Utf8(c.title),
        sha256Utf8(c.description),
        sha256Utf8(c.metadata),
      ]);
      const matches =
        titleHash.toLowerCase() === proposal.title_hash.toLowerCase() &&
        descriptionHash.toLowerCase() === proposal.description_hash.toLowerCase() &&
        metadataHash.toLowerCase() === proposal.metadata_hash.toLowerCase();

      if (!matches) {
        return {
          status: "mismatch",
          availability: "available",
          integrity: "chain-mismatch",
          semantic: "valid",
          reason: "El CID autentica los bytes y el esquema es válido, pero uno o más hashes de campos no coinciden con los valores anclados en Stellar.",
        };
      }

      return {
        status: "verified",
        availability: "available",
        integrity: "verified",
        semantic: "valid",
        title: c.title,
        description: c.description,
        metadata: c.metadata,
      };
    } catch (error) {
      if (isUnavailableError(error)) {
        lastError = "La pasarela no dispone del bloque solicitado.";
      } else if (isIntegrityFailure(error)) {
        sawAvailableBlock = true;
        integrityFailure = true;
        lastError = error instanceof Error ? error.message : String(error);
      } else if (error instanceof Error && error.message.includes("content exceeds")) {
        sawAvailableBlock = true;
        contentLimitFailure = true;
        lastError = error.message;
      } else if (isInvalidUnixFs(error)) {
        sawAvailableBlock = true;
        semanticFailure = true;
        lastError = error instanceof Error ? error.message : String(error);
      } else if (error instanceof Error && error.message.includes("multi-block UnixFS is not supported")) {
        sawAvailableBlock = true;
        authenticatedButUnsupported = true;
        lastError = error.message;
      } else {
        lastError =
          error instanceof Error && error.name === "AbortError"
            ? "La pasarela IPFS agotó el tiempo de espera."
            : error instanceof Error
              ? error.message
              : String(error);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  if (integrityFailure) {
    return {
      status: "mismatch",
      availability: "available",
      integrity: "failed",
      semantic: "not-checked",
      reason: `Ninguna pasarela entregó un bloque válido para el CID: ${lastError}`,
    };
  }
  if (contentLimitFailure) {
    return {
      status: "mismatch",
      availability: "available",
      integrity: "verified",
      semantic: "not-checked",
      reason: `El bloque autenticado excede los límites admitidos: ${lastError}`,
    };
  }
  if (semanticFailure) {
    return {
      status: "mismatch",
      availability: "available",
      integrity: "verified",
      semantic: "invalid",
      reason: `El bloque está autenticado, pero su estructura UnixFS no es válida: ${lastError}`,
    };
  }
  if (authenticatedButUnsupported) {
    return {
      status: "unknown",
      availability: "available",
      integrity: "verified",
      semantic: "not-checked",
      reason: `El bloque raíz está autenticado, pero esta versión no recorre DAG multi-bloque: ${lastError}`,
    };
  }

  return {
    status: "unknown",
    availability: sawAvailableBlock ? "available" : "unavailable",
    integrity: "not-checked",
    semantic: "not-checked",
    reason: lastError,
  };
}

export { SCHEMA as PROPOSAL_CONTENT_SCHEMA };
