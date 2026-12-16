// Joins the classes, leaving out the empty and false ones (clsx), and lets a
// class passed in override the component's of the same kind (tailwind-merge),
// as shadcn/ui's cn does: an admin page makes a component smaller or puts the
// dialog at the side by passing classes (README.md).
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
