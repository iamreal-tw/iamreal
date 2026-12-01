// What an address is counted as by the per-IP limits (rate-limit.ts;
// ADR-0026): an IPv4 address by itself, an IPv6 address by its /64. A file of
// its own, with nothing of the Worker's bindings in it: the designers'
// studio, another Worker, counts its requests by the same reading
// (studio/src/limits.ts).

const IPV4 = /^(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])(?:\.(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])){3}$/;

/**
 * The 8 groups of an IPv6 address as numbers, or null if the text is not
 * one: groups of 1 to 4 hex digits, at most one `::`, and in the last two
 * groups' place possibly an IPv4 address.
 */
function ipv6Groups(text: string): number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (part: string, last: boolean): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const pieces = part.split(":");
    for (const [i, piece] of pieces.entries()) {
      if (last && i === pieces.length - 1 && IPV4.test(piece)) {
        const [a, b, c, d] = piece.split(".").map(Number) as [number, number, number, number];
        out.push(a * 256 + b, c * 256 + d);
      } else if (/^[0-9a-fA-F]{1,4}$/.test(piece)) out.push(parseInt(piece, 16));
      else return null;
    }
    return out;
  };
  const head = groupsOf(halves[0]!, halves.length === 1);
  const tail = halves.length === 2 ? groupsOf(halves[1]!, true) : [];
  if (head === null || tail === null) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  // `::` stands for one group of zeros at least.
  if (head.length + tail.length > 7) return null;
  return [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
}

/**
 * What an address is counted as: an IPv4 address as it is, an IPv6 address
 * as its first 64 bits, written one way whatever way the address was
 * written. An IPv4 address written as IPv6 (`::ffff:192.0.2.1`) is that
 * IPv4 address. Null for a text that is no address: nothing is counted
 * under a key someone could make up.
 */
export function networkOf(ip: string): string | null {
  if (IPV4.test(ip)) return ip;
  const groups = ipv6Groups(ip);
  if (groups === null) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return `${groups[6]! >> 8}.${groups[6]! & 0xff}.${groups[7]! >> 8}.${groups[7]! & 0xff}`;
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** Whether a network (`networkOf`) is this computer's own: 127.0.0.0/8, or the /64 of `::1`. */
export const isLoopback = (network: string): boolean => network.startsWith("127.") || network === "0:0:0:0::/64";
