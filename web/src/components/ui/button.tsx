import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 min-h-9 px-3.5",
  {
    variants: {
      variant: {
        primary: "bg-cyan text-bg hover:bg-cyan/85 font-semibold",
        amber: "bg-amber text-bg hover:bg-amber/85 font-semibold",
        outline: "border border-line bg-surface hover:bg-surface-2 text-fg",
        ghost: "hover:bg-surface-2 text-muted hover:text-fg",
        danger: "border border-bad/50 text-bad hover:bg-bad/10",
      },
      size: { sm: "min-h-8 px-2.5 text-xs", md: "", lg: "min-h-11 px-5 text-base" },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
  },
);
Button.displayName = "Button";
