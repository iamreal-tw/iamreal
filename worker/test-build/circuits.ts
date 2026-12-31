// Adds circuits to the table, and dates new records may not use a circuit
// from, for the tests of several circuits of one issuer (test/build.ts,
// `circuits`). index.ts imports this before anything else, because the
// modules after it read the table as they start.
import { CIRCUITS, CIRCUIT_NAMES } from "iamreal-protocol/circuits.ts";
import { CIRCUITS_STOPPED } from "../src/record-circuits.ts";
import type { TestCircuits } from "./card-door.ts";

declare const __IAMREAL_TEST_CIRCUITS__: TestCircuits;

const { added, stopped } = __IAMREAL_TEST_CIRCUITS__;
Object.assign(CIRCUITS, added);
(CIRCUIT_NAMES as string[]).push(...Object.keys(added));
Object.assign(CIRCUITS_STOPPED.test, stopped);
