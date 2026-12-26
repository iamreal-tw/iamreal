let name: string | undefined;

/** A name made up at random for the isolate this runs in, to see in the timing log which objects share one. It says nothing about any request. */
export function isolateName(): string {
  return name ??= [...crypto.getRandomValues(new Uint8Array(4))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
