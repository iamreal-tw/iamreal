import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { CIRCUITS, type CircuitName } from "iamreal-protocol/circuits.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";

export interface ProofVerifier {
  /** Check the proof against the expected 32-byte big-endian public inputs.
   * A verifier outage rejects the promise so the API can distinguish it from
   * a rejected proof. Both outcomes prevent the record from being written.
   */
  verify(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[]): Promise<boolean>;
}

/** The verifier's private HTTP interface, reached through its Durable Object. */
export function containerVerifier(send: (request: Request) => Promise<Response>): ProofVerifier {
  return {
    async verify(circuit, proof, publicInputs) {
      if (!Object.hasOwn(CIRCUITS, circuit)) return false;
      const row = CIRCUITS[circuit as CircuitName];
      if (proof.length !== row.proofLength || publicInputs.length !== row.publicInputCount) return false;
      if (publicInputs.some((input) => input.length !== 32 || bigintOfBytes(input) >= TOM256_SCALAR_MODULUS)) return false;

      const body = new Uint8Array(proof.length + 32 * publicInputs.length);
      body.set(proof);
      for (const [index, input] of publicInputs.entries()) body.set(input, proof.length + 32 * index);
      const response = await send(new Request(new URL(`/verify/${row.verificationKeySha256}`, "http://container"), {
        method: "POST",
        body,
        headers: { "Content-Type": "application/octet-stream" },
        redirect: "manual",
      }));
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error("Proof verification unavailable");
      }
      const verdict = await response.text();
      if (verdict === "valid\n") return true;
      if (verdict === "invalid\n") return false;
      throw new Error("Unexpected proof verification response");
    },
  };
}
