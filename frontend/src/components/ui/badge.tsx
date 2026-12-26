import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-[0.01em] transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[#1A1916] text-[#F8F6F1]",
        secondary: "border-[#E5E0D5] bg-[#F2EFE8] text-[#4A4740]",
        outline: "border-[#E5E0D5] bg-white text-[#4A4740]",
        pathA: "border-[#C5D4E8] bg-[#EEF3F9] text-[#2B4C7E]",
        pathB: "border-[#E8C5BC] bg-[#FAF0ED] text-[#B4533C]",
        pathC: "border-[#BDD9D0] bg-[#EDF5F2] text-[#2F6F5E]",
        amber: "border-[#E6CE9E] bg-[#FBF4E8] text-[#9A671F]",
        success: "border-[#BDD9D0] bg-[#EDF5F2] text-[#2F6F5E]",
        warning: "border-[#E6CE9E] bg-[#FBF4E8] text-[#9A671F]",
        destructive: "border-[#E8C5BC] bg-[#FAF0ED] text-[#B4533C]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
