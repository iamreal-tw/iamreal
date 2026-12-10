// The iOS harness's local proof port. The Worker still runs its ordinary record
// checks. Linux compares every recorded frame with the native verifier later.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { type AddressInfo } from "node:net";
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName } from "iamreal-protocol/circuits.ts";
import { recordVerifies } from "../../../worker/src/record-proof.ts";
import { readSubmission } from "../../../worker/src/submission.ts";
import type { IssuerKey } from "../../../worker/src/issuers.ts";
import { sendTreeRoot } from "../../../worker/test/harness.ts";

export interface ProofFrame {
  readonly circuit: CircuitName;
  readonly body: string;
  readonly expected: "valid" | "invalid";
}

export interface IosProofLog {
  readonly kinds: readonly string[];
  readonly submissionsSent: number;
  readonly submissions: Array<ProofFrame & { status: number }>;
}

export async function startIosProofRecording() {
  const transported: ProofFrame[] = [];
  const submissions: { body: Buffer; status: number; answer: Buffer }[] = [];
  const server = createServer(async (req, res) => {
    if (req.method === "POST" && req.url === "/crl-tree") return sendTreeRoot(req, res);
    const circuit = CIRCUIT_NAMES.find(name => req.url === `/verify/${CIRCUITS[name].verificationKeySha256}`);
    if (req.method !== "POST" || circuit === undefined) return void res.writeHead(404).end();
    const row = CIRCUITS[circuit];
    const length = row.proofLength + 32 * row.publicInputCount;
    if (req.headers["content-length"] !== String(length)) return void res.writeHead(400).end();
    const chunks: Buffer[] = [];
    let received = 0;
    try {
      for await (const chunk of req) {
        const bytes = chunk as Buffer;
        received += bytes.length;
        if (received > length) return void res.writeHead(400).end();
        chunks.push(bytes);
      }
      if (received !== length) return void res.writeHead(400).end();
      transported.push({ circuit, body: Buffer.concat(chunks).toString("base64"), expected: "valid" });
      res.end("valid\n");
    } catch {
      res.destroy();
    }
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  assert.notEqual(port, 61161);
  return {
    origin: `http://127.0.0.1:${port}`,
    recordAnswer(body: Buffer, status: number, answer: Buffer) {
      submissions.push({ body, status, answer });
    },
    async log(kinds: readonly string[], issuers: readonly IssuerKey[]): Promise<IosProofLog> {
      assert.equal(submissions.length, kinds.length + 1, "the app sent its records and the one paused submission");
      assert.equal(transported.length, kinds.length, "every accepted submission reached the proof port");
      let accepted = 0;
      const frames = [];
      for (const [index, sent] of submissions.entries()) {
        // The first submission is paused before the verifier. Check its frame
        // too, without changing the Worker response or proof log.
        if (index === 0) {
          const answer = JSON.parse(sent.answer.toString("utf8")) as { error?: string; pause_reason?: string };
          assert.equal(answer.error, "paused");
          assert.equal(answer.pause_reason, "proof_untrusted");
        } else {
          assert.equal(sent.status, 201);
        }
        const submission = readSubmission("test", sent.body.toString("utf8"));
        assert.ok(typeof submission !== "string", `submission ${index + 1} is well formed`);
        let frame: ProofFrame | undefined;
        assert.ok(await recordVerifies(submission.fields, issuers, {
          async verify(circuit, proof, inputs) {
            assert.ok(CIRCUIT_NAMES.some(name => name === circuit));
            frame = { circuit: circuit as CircuitName, body: Buffer.concat([proof, ...inputs]).toString("base64"), expected: "valid" };
            return true;
          },
        }));
        assert.ok(frame);
        if (sent.status === 201) assert.deepEqual(transported[accepted++], frame, `submission ${index + 1} transported exactly once with its public inputs`);
        frames.push({ ...frame, status: sent.status });
      }
      assert.equal(accepted, transported.length);
      return { kinds, submissionsSent: submissions.length, submissions: frames };
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}
