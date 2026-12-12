import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { CIRCUITS, type CircuitName } from "iamreal-protocol/circuits.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import type { IssuerName } from "./issuers.ts";
import { SUBMIT_TIMING_HEADER, VERIFIER_COLD_HEADER, elapsedMs, readVerificationTiming, type VerificationTiming } from "./submit-timing.ts";

export interface ProofVerifier {
  /** Check the proof against the expected 32-byte big-endian public inputs.
   * A verifier outage rejects the promise so the API can distinguish it from
   * a rejected proof. Both outcomes prevent the record from being written.
   */
  verify(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[], timing?: VerificationTiming): Promise<boolean>;
}

export interface ContainerVerifier extends ProofVerifier {
  /** Start both issuers' verifiers without sending a proof or waiting for a verdict. */
  warm(): Promise<void>;
}

const CONTAINER_ORIGIN = "http://container";
const INSTANCE: Record<IssuerName, string> = { G2: "proof-g2", G3: "proof-g3" };

const VALID = new TextEncoder().encode("valid\n");
const INVALID = new TextEncoder().encode("invalid\n");

async function readVerdict(body: ReadableStream<Uint8Array> | null): Promise<boolean> {
  if (body === null) throw new Error("Missing proof verification response");
  const reader = body.getReader();
  const bytes = new Uint8Array(INVALID.length);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - size) {
        void reader.cancel().catch(() => {});
        throw new Error("Oversized proof verification response");
      }
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (size === VALID.length && VALID.every((byte, i) => byte === bytes[i])) return true;
  if (size === INVALID.length && INVALID.every((byte, i) => byte === bytes[i])) return false;
  throw new Error("Unexpected proof verification response");
}

/** The verifier's private HTTP interface, reached through its Durable Object. */
export function containerVerifier(send: (request: Request, instance: string) => Promise<Response>): ContainerVerifier {
  return {
    async warm() {
      // Keep the other issuer's request alive even if one instance fails.
      await Promise.allSettled(Object.values(CIRCUITS).map(async (row) => {
        const request = new Request(new URL(`/warm/${row.verificationKeySha256}`, CONTAINER_ORIGIN), {
          method: "POST", redirect: "manual",
        });
        const response = await send(request, INSTANCE[row.issuer]);
        await response.body?.cancel();
      }));
    },
    async verify(circuit, proof, publicInputs, timing) {
      if (!Object.hasOwn(CIRCUITS, circuit)) return false;
      const row = CIRCUITS[circuit as CircuitName];
      if (proof.length !== row.proofLength || publicInputs.length !== row.publicInputCount) return false;
      if (publicInputs.some((input) => input.length !== 32 || bigintOfBytes(input) >= TOM256_SCALAR_MODULUS)) return false;

      const body = new Uint8Array(proof.length + 32 * publicInputs.length);
      body.set(proof);
      for (const [index, input] of publicInputs.entries()) body.set(input, proof.length + 32 * index);
      const request = new Request(new URL(`/verify/${row.verificationKeySha256}`, CONTAINER_ORIGIN), {
        method: "POST",
        body,
        headers: { "Content-Type": "application/octet-stream" },
        redirect: "manual",
      });
      const detailed = timing !== undefined && timing.detailed !== false;
      if (detailed) request.headers.set(SUBMIT_TIMING_HEADER, "1");
      const started = detailed ? performance.now() : 0;
      let response: Response | undefined;
      try {
        response = await send(request, INSTANCE[row.issuer]);
        if (response.status !== 200) {
          await response.body?.cancel();
          throw new Error("Proof verification unavailable");
        }
        return await readVerdict(response.body);
      } finally {
        if (timing !== undefined) {
          if (response?.headers.get(VERIFIER_COLD_HEADER) === "1") timing.cold = true;
          if (detailed) {
            timing.roundTripMs = elapsedMs(started);
            if (response !== undefined) readVerificationTiming(response.headers, timing);
          }
        }
      }
    },
  };
}
