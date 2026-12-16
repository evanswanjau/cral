import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/** Status pills: soft background, coloured text, each pair AA. Completed is green (owner's spec). */
const badgeVariants = cva("inline-flex items-center whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold leading-[1.4]", {
  variants: {
    variant: {
      green: "bg-[#E7F5EE] text-[#13724A]",
      teal: "bg-[#E0F4F4] text-[#0B6163]",
      blue: "bg-[#E8EDFF] text-[#2239B0]",
      amber: "bg-[#FFF4E0] text-[#8A4B00]",
      red: "bg-[#FDECEC] text-[#B42318]",
      grey: "bg-[#F1F2F5] text-[#4B5563]",
      outline: "border border-border bg-card text-foreground font-medium",
    },
  },
  defaultVariants: { variant: "grey" },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps): JSX.Element {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
