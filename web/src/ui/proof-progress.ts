/** Measures the active time of one card proof, including any submission retries. */
export function proofProgressClock(now: () => number) {
  let activeMs = 0;
  let resumedAt: number | null = null;
  let announced = false;
  const elapsedMs = () => activeMs + (resumedAt === null ? 0 : now() - resumedAt);

  return {
    resume(): void {
      resumedAt ??= now();
    },
    pause(): void {
      activeMs = elapsedMs();
      resumedAt = null;
    },
    sample(): { seconds: number; announceLonger: boolean } {
      const ms = elapsedMs();
      const announceLonger = resumedAt !== null && ms > 60_000 && !announced;
      announced ||= announceLonger;
      return { seconds: Math.floor(ms / 1000), announceLonger };
    },
  };
}
