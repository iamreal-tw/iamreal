// Joins the classes, leaving out the empty and false ones (clsx). shadcn/ui's
// cn also runs tailwind-merge, so that a class passed in overrides the
// component's of the same kind; no component needs that yet (README.md).
import { type ClassValue, clsx } from "clsx";

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
