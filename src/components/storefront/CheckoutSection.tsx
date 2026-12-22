import { AlertCircle, Check, type LucideIcon } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

interface CheckoutSectionProps {
  value: string;
  title: string;
  /** Shown under the title: what is chosen, or what is still needed. */
  summary: React.ReactNode;
  icon: LucideIcon;
  state: "done" | "todo" | "error";
  children: React.ReactNode;
}

/** One collapsible checkout step; its choice stays readable while it is closed. */
export function CheckoutSection({ value, title, summary, icon: Icon, state, children }: CheckoutSectionProps) {
  return (
    <AccordionItem
      value={value}
      className={cn("rounded-lg border bg-card shadow-sm", state === "error" && "border-destructive/60")}
    >
      <AccordionTrigger className="gap-4 rounded-lg px-4 py-4 text-left hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-6 sm:py-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F5F0E8] text-primary">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-serif text-lg leading-tight sm:text-xl">{title}</span>
          <span
            className={cn(
              "mt-1 block break-words font-sans text-sm font-normal",
              state === "done" ? "text-muted-foreground" : state === "error" ? "text-destructive" : "text-[#A0522D]",
            )}
          >
            {summary}
          </span>
        </span>
        {state === "done" && <Check className="!rotate-0 h-4 w-4 shrink-0 text-[#A9824A]" aria-label="Complete" />}
        {state === "error" && <AlertCircle className="!rotate-0 h-4 w-4 shrink-0 text-destructive" aria-label="Needs attention" />}
      </AccordionTrigger>
      <AccordionContent className="border-t px-4 pb-5 pt-5 sm:px-6 sm:pb-6">{children}</AccordionContent>
    </AccordionItem>
  );
}
