// shadcn/ui new-york-v4 spinner.tsx (README.md): the classes as they are, on the sites' theme (theme.css).
import { cn } from "./cn.ts"
import { Loader2Icon } from "lucide-react"

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
