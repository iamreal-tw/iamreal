/**
 * The classes of an element, the empty ones left out. How classes are
 * joined and how a site's classes override a component's waits on the
 * choice of packages (README.md).
 */
export function cn(...classes: readonly (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
