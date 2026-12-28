import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ChipButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("min-h-9 rounded-lg border px-3 py-1.5 text-sm transition-colors", on ? "border-primary bg-primary font-medium text-primary-foreground" : "bg-card hover:border-primary")}>
      {children}
    </button>
  );
}
