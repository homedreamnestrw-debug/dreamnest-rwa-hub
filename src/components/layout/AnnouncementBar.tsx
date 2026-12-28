import { useShopDetails } from "@/hooks/useShopDetails";
import { whatsappChatUrl } from "@/lib/whatsapp";

/** Thin chocolate & gold strip above the header. */
export function AnnouncementBar() {
  const { whatsapp, whatsappPretty } = useShopDetails();
  return (
    <div className="bg-[#3A2216] text-[#F7F1E6] safe-x">
      <div className="container mx-auto flex items-center justify-center gap-3 px-4 py-2 font-brand text-[10px] uppercase tracking-[0.24em] sm:text-[11px]">
        <span className="hidden sm:inline">Same-day delivery in Kigali</span>
        <span className="hidden text-[#D4AC6A] sm:inline">·</span>
        <a
          href={whatsappChatUrl(whatsapp, "Hello DreamNest! I'd like some help choosing.")}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#D4AC6A] transition-colors"
        >
          Order on WhatsApp <span className="text-[#D4AC6A]">{whatsappPretty}</span>
        </a>
      </div>
    </div>
  );
}
