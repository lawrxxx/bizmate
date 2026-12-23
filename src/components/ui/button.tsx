import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-sheet text-[0.9375rem] font-semibold transition-colors disabled:opacity-55 disabled:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-pen text-white hover:bg-pen-dark",
        outline: "border border-ink/70 bg-paper text-ink hover:bg-ink hover:text-white",
        ghost: "text-pen underline underline-offset-3 decoration-1 hover:decoration-2",
        destructive: "border border-red bg-paper text-red hover:bg-red hover:text-white",
      },
      size: { default: "min-h-11 px-5 py-2", sm: "min-h-9 px-3 py-1 text-sm", lg: "min-h-13 px-7 text-[1.0625rem]", link: "min-h-11 px-1" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({ className, variant, size, asChild = false, ...props }:
  React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}
export { Button, buttonVariants };
