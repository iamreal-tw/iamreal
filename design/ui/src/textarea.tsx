// shadcn/ui new-york-v4 textarea.tsx (README.md): the classes as they are but for the changes README.md lists, on the sites' theme (theme.css).
import * as React from "react"
import { cn } from "./cn.ts"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
        // The focus of a text field (design/DESIGN.md, 無障礙), as InputGroup's.
        "focus:border-ring focus:ring-[3px] focus:ring-halo focus:outline-hidden",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
