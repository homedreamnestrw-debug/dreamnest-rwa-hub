import { WHATSAPP_NUMBER } from "./WhatsAppButton";
import { whatsappChatUrl } from "@/lib/whatsapp";

const pretty = `+${WHATSAPP_NUMBER.slice(0, 3)} ${WHATSAPP_NUMBER.slice(3, 6)} ${WHATSAPP_NUMBER.slice(6, 9)} ${WHATSAPP_NUMBER.slice(9)}`;

/** Thin chocolate & gold strip above the header. */
export function AnnouncementBar() {
  return (
    <div className="bg-[#3A2216] text-[#F7F1E6] safe-x">
      <div className="container mx-auto flex items-center justify-center gap-3 px-4 py-2 font-brand text-[10px] uppercase tracking-[0.24em] sm:text-[11px]">
        <span className="hidden sm:inline">Same-day delivery in Kigali</span>
        <span className="hidden text-[#D4AC6A] sm:inline">·</span>
        <a
          href={whatsappChatUrl("Hello DreamNest! I'd like some help choosing.")}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#D4AC6A] transition-colors"
        >
          Order on WhatsApp <span className="text-[#D4AC6A]">{pretty}</span>
        </a>
      </div>
    </div>
  );
}
