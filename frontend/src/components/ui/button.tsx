import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A1916]/25 focus-visible:ring-offset-1 focus-visible:ring-offset-[#F8F6F1] disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "bg-[#1A1916] text-[#F8F6F1] shadow-[0_1px_2px_rgba(26,25,22,0.12)] hover:bg-[#2E2C27] active:translate-y-[0.5px]",
        secondary:
          "bg-[#F2EFE8] text-[#1A1916] border border-[#E5E0D5] hover:bg-[#EAE5DA] hover:border-[#D5CEC0]",
        outline:
          "border border-[#E5E0D5] bg-white text-[#1A1916] hover:bg-[#F8F6F1] hover:border-[#D5CEC0]",
        ghost:
          "text-[#4A4740] hover:bg-[#F2EFE8] hover:text-[#1A1916]",
        subtle:
          "bg-[#F8F6F1] text-[#4A4740] hover:bg-[#EFEBE2] hover:text-[#1A1916]",
        sage:
          "bg-[#2F6F5E] text-[#F8F6F1] shadow-[0_1px_2px_rgba(47,111,94,0.18)] hover:bg-[#265B4D]",
        destructive:
          "bg-[#B4533C] text-white hover:bg-[#994330]",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-11 rounded-lg px-5 text-sm",
        icon: "h-9 w-9",
        "icon-sm": "h-7 w-7 rounded-md",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
