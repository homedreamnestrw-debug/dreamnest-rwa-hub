import { useShopDetails } from "@/hooks/useShopDetails";
import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { shareLink, startWhatsAppOrder, type WhatsAppLine, type WhatsAppRequestKind } from "@/lib/whatsapp";

export function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="currentColor" aria-hidden="true">
      <path d="M19.11 17.205c-.372 0-1.088 1.39-1.518 1.39-.044 0-.094-.025-.146-.057-.36-.18-1.668-.731-3.244-2.137-1.225-1.094-2.052-2.438-2.292-2.852-.24-.413-.027-.64.18-.847.182-.182.405-.473.61-.71.205-.236.275-.404.41-.673.135-.27.063-.503-.034-.708-.097-.205-.81-1.954-1.107-2.677-.295-.715-.59-.6-.81-.6-.214 0-.428-.025-.66-.025-.232 0-.61.087-.93.43-.32.342-1.22 1.193-1.22 2.91 0 1.717 1.25 3.376 1.42 3.61.18.236 2.464 3.864 6.06 5.265 3.6 1.4 3.6.93 4.247.87.65-.058 2.083-.85 2.378-1.673.295-.822.295-1.526.207-1.673-.087-.146-.32-.236-.673-.41-.353-.176-2.095-1.034-2.42-1.153M16.04 0C7.18 0 0 7.18 0 16.04c0 2.83.74 5.59 2.14 8.02L0 32l8.16-2.14a16.005 16.005 0 0 0 7.88 2.06h.01c8.86 0 16.04-7.18 16.04-16.04S24.91 0 16.04 0zm0 29.31h-.01a13.27 13.27 0 0 1-6.76-1.85l-.485-.288-5.04 1.32 1.345-4.91-.317-.504a13.246 13.246 0 0 1-2.03-7.04C2.74 8.65 8.74 2.66 16.05 2.66c3.55 0 6.88 1.38 9.39 3.89a13.18 13.18 0 0 1 3.89 9.39c0 7.31-6 13.31-13.29 13.31z" />
    </svg>
  );
}

interface OrderLinkProps {
  lines: WhatsAppLine[];
  kind: WhatsAppRequestKind;
  label?: string;
  disabled?: boolean;
  disabledHint?: string;
  className?: string;
}

/** Quiet "or order on WhatsApp" link that sits under the main button. */
export function WhatsAppOrderLink({ lines, kind, label = "order on WhatsApp", disabled, disabledHint, className }: OrderLinkProps) {
  const { whatsapp } = useShopDetails();
  const onClick = () => {
    if (disabled || lines.length === 0) {
      if (disabledHint) toast.info(disabledHint);
      return;
    }
    const url = startWhatsAppOrder(whatsapp, lines, kind);
    window.open(url, "_blank", "noopener,noreferrer");
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "mx-auto flex items-center justify-center gap-2 text-sm text-foreground/80 hover:text-foreground transition-colors",
        disabled && "opacity-60",
        className,
      )}
    >
      <WhatsAppGlyph className="h-4 w-4 text-[#25D366]" />
      <span>
        or <span className="border-b border-soft-gold pb-0.5">{label}</span>
      </span>
    </button>
  );
}

interface ShareProps {
  title: string;
  text: string;
  url: string;
  label?: string;
  className?: string;
  iconOnly?: boolean;
}

export function ShareButton({ title, text, url, label = "Share", className, iconOnly }: ShareProps) {
  const onClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await shareLink({ title, text, url });
  };
  return (
    <button type="button" onClick={onClick} aria-label={label} className={className}>
      <Share2 className={iconOnly ? "h-4 w-4" : "h-3.5 w-3.5"} />
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}
