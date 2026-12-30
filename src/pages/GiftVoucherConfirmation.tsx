import { useParams, Link } from "react-router-dom";
import { useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useShopDetails } from "@/hooks/useShopDetails";
import { myEGift } from "@/lib/eGift";
import { formatRwfPrice } from "@/lib/money";
import { whatsappChatUrl } from "@/lib/whatsapp";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle, Clock, Download, Image as ImageIcon, Loader2 } from "lucide-react";
import { VoucherCard } from "@/components/voucher/VoucherCard";
import { downloadVoucherPdf, downloadVoucherPng } from "@/lib/voucherExport";
import { toast } from "sonner";

export default function GiftVoucherConfirmation() {
  const { code } = useParams<{ code: string }>();
  const artRef = useRef<HTMLDivElement>(null);
  const { whatsapp } = useShopDetails();

  // :code is the id from the purchase, or the code of an approved card in an older link.
  const { data: voucher, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-egift", code],
    queryFn: () => myEGift(code!),
    enabled: !!code,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 30_000 : false),
  });

  const handleDownload = async (kind: "pdf" | "png") => {
    if (!artRef.current || !voucher?.code) return;
    try {
      if (kind === "pdf") await downloadVoucherPdf(artRef.current, voucher.code);
      else await downloadVoucherPng(artRef.current, voucher.code);
    } catch {
      toast.error("Could not generate the file. Please try again.");
    }
  };


  if (isLoading) {
    return (
      <PublicLayout>
        <div className="container mx-auto px-4 py-20 text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
        </div>
      </PublicLayout>
    );
  }

  const message = (icon: ReactNode, title: string, body: ReactNode, action?: ReactNode) => (
    <PublicLayout>
      <div className="container mx-auto max-w-xl px-4 py-20 text-center">
        {icon}
        <h1 className="mb-3 font-serif text-3xl">{title}</h1>
        <div className="mb-6 space-y-3 text-muted-foreground">{body}</div>
        <div className="flex flex-wrap justify-center gap-3">
          {action}
          <Button variant="outline" asChild><Link to="/shop">Continue shopping</Link></Button>
        </div>
      </div>
    </PublicLayout>
  );
  const ask = (text: string) => (
    <Button asChild><a href={whatsappChatUrl(whatsapp, text)} target="_blank" rel="noopener noreferrer">Ask us on WhatsApp</a></Button>
  );
  const warning = <AlertTriangle className="mx-auto mb-4 h-14 w-14 text-[#C17A5A]" />;

  if (isError) {
    return message(warning, "We could not load your eGift card", <p>Please check your connection and try again.</p>,
      <Button onClick={() => void refetch()}>Try again</Button>);
  }
  if (!voucher) {
    return message(warning, "We could not find this eGift card", <p>Please check that the link is complete.</p>,
      ask("Hello DreamNest! The link of my eGift card does not work."));
  }
  const about = `eGift card of ${formatRwfPrice(voucher.amount)} for ${voucher.recipient_name}`;
  if (voucher.status === "pending") {
    return message(<Clock className="mx-auto mb-4 h-14 w-14 text-[#C17A5A]" />, "Thank you! We are checking your payment", (
      <>
        <p>Your {about} is saved. We activate it as soon as we see your Mobile Money payment.</p>
        <p>Keep this page open or save its link. Your eGift card appears here once it is active.</p>
      </>
    ), ask(`Hello DreamNest! I bought an ${about}. My name is ${voucher.buyer_name}.`));
  }
  // The database gives no code for a link with the number of the card, which the shop's team can see.
  if (voucher.status !== "cancelled" && !voucher.code) {
    return message(<CheckCircle className="mx-auto mb-4 h-14 w-14 text-green-500" />, "Your eGift card is ready", <p>To keep your code safe, this older link no longer shows it. Your code is in the message we sent you, or ask us for your private link.</p>,
      ask(`Hello DreamNest! Please send me the private link of my ${about}. My name is ${voucher.buyer_name}.`));
  }
  if (voucher.status === "cancelled" || !voucher.code) {
    return message(warning, "This eGift card is not active", <p>We did not receive the payment for your {about}. If you did pay, please contact us.</p>,
      ask(`Hello DreamNest! My ${about} was not activated. My name is ${voucher.buyer_name}.`));
  }
  const ready = {
    active: ["Your eGift card is ready!", voucher.balance < voucher.amount ? `${formatRwfPrice(voucher.balance)} is left to spend.` : "Download it below and share it with your loved one."],
    redeemed: ["This eGift card is used up", "Everything on it has been spent. Thank you!"],
    expired: ["This eGift card has ended", "Its last day has passed. Contact us if you have a question about it."],
  }[voucher.status];

  return (
    <PublicLayout>
      <div className="container mx-auto px-4 py-10 max-w-4xl">
        <div className="text-center mb-8">
          {voucher.status === "active" && <CheckCircle className="h-16 w-16 mx-auto mb-4 text-green-500" />}
          <h1 className="text-3xl font-serif mb-2">{ready[0]}</h1>
          <p className="text-muted-foreground">{ready[1]}</p>
        </div>

        <div className="mb-8">
          <VoucherCard
            artworkRef={artRef}
            amount={voucher.amount}
            code={voucher.code}
            recipient={voucher.recipient_name}
            from={voucher.buyer_name}
            validUntil={voucher.expires_at}
            message={voucher.personal_message}
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Button onClick={() => handleDownload("pdf")} className="flex-1">
            <Download className="mr-2 h-4 w-4" />
            Download PDF
          </Button>
          <Button onClick={() => handleDownload("png")} variant="outline" className="flex-1">
            <ImageIcon className="mr-2 h-4 w-4" />
            Download Image
          </Button>
          <Link to="/shop" className="flex-1">
            <Button variant="outline" className="w-full">Continue Shopping</Button>
          </Link>
        </div>
      </div>
    </PublicLayout>
  );
}

