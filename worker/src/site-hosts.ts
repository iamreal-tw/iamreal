import type { ProofLog } from "iamreal-protocol/scope.ts";

/** The site is fixed by the proof log (ADR-0028), independent of the request's Host. */
export const SITE_HOSTS: Readonly<Record<ProofLog, string>> = { production: "iamreal.tw", test: "test.iamreal.tw" };
