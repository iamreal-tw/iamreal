/** Drop deployment credentials and endpoint overrides from child processes. */
export function deployEnvironment(shell: Readonly<Record<string, string | undefined>> = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(shell)) {
    if (value !== undefined && !/^(CLOUDFLARE_|CF_|WRANGLER_|R2_PROVING_KEYS_)/i.test(name)) env[name] = value;
  }
  return env;
}
