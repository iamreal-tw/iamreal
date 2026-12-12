// #1499. The local eligibility check must concern this listing, not
// an earlier grant for the same face. Never forward these arguments.
// inspect gets a new three-field object per call. Resolve to [] or the
// flagged fields, reject on failure, and pass signal to the transport.
export interface Submission {
  image: Uint8Array;
  name: string;
  series: string | null;
}

type Part = keyof Submission;
export interface PatrolService {
  authorized(code: string, listingLine: number): boolean;
  inspect(input: Submission, signal: AbortSignal): Promise<readonly Part[]>;
}

// No provider or credentials in this release. Tests supply a fake explicitly.
export const patrolService: PatrolService | null = null;
