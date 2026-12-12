/** The deployment credentials are scoped to these buckets. DATA is separate. */
export const PROVING_KEY_BUCKETS = {
  production: "iamreal-keys",
  test: "iamreal-test-keys",
} as const;
