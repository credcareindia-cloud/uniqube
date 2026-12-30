import * as React from "react"

import { cn } from "@/lib/utils"

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "uq-field flex h-10 w-full rounded-xl border border-black/10 bg-white px-3 text-sm text-[var(--uq-ink)] outline-none transition placeholder:text-[var(--uq-muted)] focus:border-[var(--uq-orange)] focus:ring-2 focus:ring-[var(--uq-orange)]/25 disabled:cursor-default disabled:bg-[#f4f5f8] disabled:text-[var(--uq-ink)] disabled:opacity-100 file:border-0 file:bg-transparent file:text-sm file:font-medium",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
