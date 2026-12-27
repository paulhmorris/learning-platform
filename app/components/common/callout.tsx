import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef } from "react";

import { cn } from "~/lib/utils";

const calloutVariants = cva("rounded-md border border-l-4 px-4 py-3 text-sm", {
  variants: {
    variant: {
      info: "border-primary/20 border-l-primary bg-primary/5",
      destructive: "border-destructive/20 border-l-destructive bg-destructive/5",
    },
  },
  defaultVariants: { variant: "info" },
});

type Props = ComponentPropsWithoutRef<"div"> & VariantProps<typeof calloutVariants>;

export function Callout({ className, variant, ...props }: Props) {
  return <div className={cn(calloutVariants({ variant }), className)} {...props} />;
}
