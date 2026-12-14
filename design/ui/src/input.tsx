// shadcn/ui new-york-v4 input.tsx (README.md): the classes as they are but for the changes README.md lists, on the sites' theme (theme.css).
import * as React from "react"
import { cn } from "./cn.ts"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive",
        // The focus of a text field (design/DESIGN.md, 無障礙), as InputGroup's.
        "focus:border-ring focus:ring-[3px] focus:ring-halo focus:outline-hidden",
        className
      )}
      {...props}
    />
  )
}

export { Input }
