import * as React from "react";
import { cn } from "@/lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[88px] w-full rounded-lg border border-[#E5E0D5] bg-white px-3 py-2 text-sm leading-relaxed text-[#1A1916] shadow-[0_1px_1px_rgba(26,25,22,0.02)] transition-colors placeholder:text-[#9C9689] focus-visible:outline-none focus-visible:border-[#1A1916]/45 focus-visible:ring-2 focus-visible:ring-[#1A1916]/10 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
