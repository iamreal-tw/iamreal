// shadcn/ui's cn: clsx joins the classes, tailwind-merge drops the earlier of
// two that set the same thing, so a site's class overrides a component's.
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
