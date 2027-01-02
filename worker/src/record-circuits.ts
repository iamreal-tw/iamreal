// Which circuits a new record may use. Every row of the circuit table
// (protocol/src/circuits.ts, spec/proof-verification.md) can be verified for
// good, because published records name it. New records are taken for all of
// them but those stopped here (ADR-0035, "商店的審查和生效日").
//
// This file is the one place a circuit is stopped, by a pull request that says
// why. An app that has only a stopped circuit has to be stopped too: its
// minimum version is raised from the same date (min-app.ts).
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName } from "iamreal-protocol/circuits.ts";
import type { ProofLog as ProofLogKind } from "iamreal-protocol/scope.ts";

/**
 * By proof log and circuit, the first date in Taiwan, `YYYY-MM-DD`, whose
 * records may not use the circuit. A record's date is its challenge's, so a
 * card proof begun before midnight is still taken after it, for as long as its
 * challenge lasts. To stop a circuit at once, write a date that has passed.
 */
export const CIRCUITS_STOPPED: Readonly<Record<ProofLogKind, Readonly<Partial<Record<CircuitName, string>>>>> = {
  // The apps with the `_v2` rows were in both stores on 2027-01-02 (ADR-0035,
  // #2159). The stop is from the day after: this was deployed during
  // 2027-01-02, and until then records of that date could use these two.
  // The `_v2` rows accept what these two do and a certificate with an e-mail
  // address (ADR-0011).
  production: { card_proof_rs2048: "2027-01-03", card_proof_rs4096: "2027-01-03" },
  test: {},
};

/** The circuits a record of `date` may use, in the order of the table: a newer circuit of an issuer comes after an older one. */
export function circuitsTaken(kind: ProofLogKind, date: string): CircuitName[] {
  return CIRCUIT_NAMES.filter((name) => {
    const stopped = CIRCUITS_STOPPED[kind][name];
    return stopped === undefined || date < stopped;
  });
}

/** The date of a challenge that is in its format (spec/challenge.md). */
export const dateOfChallenge = (challenge: string): string => challenge.slice(0, 10);

/** Whether a new record with this challenge may name this `circuit`, a key's SHA-256. */
export function takesCircuit(kind: ProofLogKind, circuit: string, challenge: string): boolean {
  return circuitsTaken(kind, dateOfChallenge(challenge)).some((name) => CIRCUITS[name].verificationKeySha256 === circuit);
}
