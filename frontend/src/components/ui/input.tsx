import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn("h-11 w-full rounded-lg border border-black/20 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-leaf", className)} {...props} />;
}
