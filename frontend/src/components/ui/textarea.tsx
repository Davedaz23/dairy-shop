import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "min-h-20 w-full rounded-lg border border-black/20 bg-white p-3 text-base focus-visible:outline-2 focus-visible:outline-leaf",
        className,
      )}
      {...props}
    />
  );
}
