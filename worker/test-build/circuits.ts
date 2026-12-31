// Dates new records of the test log may not use a circuit from, for the tests
// of an issuer whose older circuit is stopped (test/build.ts, `circuits`).
// index.ts imports this before anything else, as it does whatever changes
// what the modules after it start with.
import { CIRCUITS_STOPPED } from "../src/record-circuits.ts";
import type { TestCircuits } from "./card-door.ts";

declare const __IAMREAL_TEST_CIRCUITS__: TestCircuits;

Object.assign(CIRCUITS_STOPPED.test, __IAMREAL_TEST_CIRCUITS__.stopped);
