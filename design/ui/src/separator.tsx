// shadcn/ui new-york-v4 separator.tsx (README.md): the classes as they are but for the changes README.md lists, on the sites' theme (theme.css).
"use client"

import * as React from "react"
import { cn } from "./cn.ts"
import * as SeparatorPrimitive from "@radix-ui/react-separator"

function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      data-slot="separator"
      decorative={decorative}
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
