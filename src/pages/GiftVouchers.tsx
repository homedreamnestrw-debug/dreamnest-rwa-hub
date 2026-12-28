import { useRef, useState, type ReactNode } from "react";
import { formatRwfPrice } from "@/lib/money";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Check, ChevronDown, Clock, Loader2, Mail, ShieldCheck, Smartphone, Sparkles, Store } from "lucide-react";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { useShopDetails } from "@/hooks/useShopDetails";
import { buyEGift } from "@/lib/eGift";
import { whatsappChatUrl } from "@/lib/whatsapp";
import { ComingSoon } from "@/components/layout/ComingSoon";
import { SEO } from "@/components/SEO";
import { cn } from "@/lib/utils";
import bedroom from "@/assets/voucher-bedroom.jpg";
import { PayCodeInstructions } from "@/components/storefront/PayCodeInstructions";

const PRESET_AMOUNTS = [100000, 150000, 300000];
const MIN_AMOUNT = 1000;
const MESSAGE_MAX = 200;

/** Empty is fine (email is optional); otherwise it must look like an email. */
const isValidEmail = (v: string) => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

const formatPrice = (price: number) =>
  formatRwfPrice(price);

type StepId = 1 | 2 | 3 | 4;

/** Satin bow drawn in SVG, so it stays sharp at any size. */
function GiftBow({ className, color = "#D9B26F", shade = "#B58A45" }: { className?: string; color?: string; shade?: string }) {
  return (
    <svg viewBox="0 0 120 80" className={className} aria-hidden="true">
      {/* tails */}
      <path d="M56 40 L38 78 L46 74 L50 80 L60 44 Z" fill={shade} />
      <path d="M64 40 L82 78 L74 74 L70 80 L60 44 Z" fill={shade} />
      {/* loops */}
      <path d="M60 40 C40 10 6 8 10 30 C13 48 40 48 60 40 Z" fill={color} />
      <path d="M60 40 C80 10 114 8 110 30 C107 48 80 48 60 40 Z" fill={color} />
      <path d="M60 40 C44 22 22 20 22 30 C22 38 42 42 60 40 Z" fill={shade} opacity="0.45" />
      <path d="M60 40 C76 22 98 20 98 30 C98 38 78 42 60 40 Z" fill={shade} opacity="0.45" />
      {/* knot */}
      <rect x="52" y="31" width="16" height="18" rx="5" fill={shade} />
      <rect x="54" y="33" width="12" height="7" rx="3" fill={color} opacity="0.7" />
    </svg>
  );
}

/** Live preview of the eGift card, updated as the buyer fills the form. */
function EGiftPreview({ amount, to, from, message }: { amount: number; to: string; from: string; message: string }) {
  return (
    <div className="relative aspect-[1.6/1] w-full overflow-hidden rounded-2xl bg-[#173B33] text-[#F8F5EF] shadow-[0_24px_50px_-24px_rgba(23,59,51,0.7)]">
      {/* Washed DreamNest bedroom photo */}
      <img src={bedroom} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40 mix-blend-luminosity" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#173B33] via-[#173B33]/85 to-[#173B33]/40" />
      {/* Ribbon wrapped around the card */}
      <div className="absolute inset-y-0 right-[18%] w-[9%] bg-gradient-to-r from-[#B58A45] via-[#E3C185] to-[#B58A45] shadow-[0_0_12px_rgba(0,0,0,0.35)]" />
      <GiftBow className="absolute right-[calc(22.5%-3rem)] top-[4%] w-24 drop-shadow-[0_4px_6px_rgba(0,0,0,0.35)]" />
      <div className="pointer-events-none absolute inset-3 rounded-xl border border-[#E3C185]/30" />

      <div className="relative flex h-full flex-col justify-between p-5 pr-[34%] sm:p-6 sm:pr-[34%]">
        <div>
          <div className="font-serif text-lg tracking-wide">DreamNest</div>
          <div className="text-[10px] uppercase tracking-[0.25em] text-[#E3C185]/90">eGift Card</div>
        </div>
        <div>
          <div className="whitespace-nowrap font-serif text-3xl font-semibold text-[#E3C185] sm:text-4xl">
            {amount >= MIN_AMOUNT ? formatPrice(amount) : "RWF —"}
          </div>
          {message ? (
            <p className="mt-1 line-clamp-2 text-xs italic text-[#F8F5EF]/80">“{message}”</p>
          ) : null}
        </div>
        <div className="flex gap-6 text-xs">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#F8F5EF]/55">To</div>
            <div className="truncate font-medium">{to || "Your loved one"}</div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#F8F5EF]/55">From</div>
            <div className="truncate font-medium">{from || "You"}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Step({
  n,
  title,
  summary,
  open,
  done,
  locked,
  onOpen,
  children,
}: {
  n: StepId;
  title: string;
  summary?: ReactNode;
  open: boolean;
  done: boolean;
  locked: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border bg-card transition-all duration-300",
        open ? "border-primary/30 shadow-[0_12px_32px_-20px_rgba(44,44,42,0.35)]" : "border-border",
        locked && "opacity-60",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        disabled={locked || open}
        aria-expanded={open}
        className="flex w-full items-center gap-4 px-5 py-4 text-left sm:px-6 disabled:cursor-default"
      >
        <span
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium transition-colors",
            done && !open
              ? "bg-primary text-primary-foreground"
              : open
                ? "bg-[#C17A5A] text-white"
                : "bg-muted text-muted-foreground",
          )}
        >
          {done && !open ? <Check className="h-4 w-4" /> : n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-serif text-lg leading-tight">{title}</span>
          {!open && summary ? (
            <span className="mt-0.5 block truncate text-sm text-muted-foreground">{summary}</span>
          ) : null}
        </span>
        {!open && done ? (
          <span className="text-sm font-medium text-[#C17A5A]">Edit</span>
        ) : !open && !locked ? (
          <ChevronDown className="h-5 w-5 text-muted-foreground" />
        ) : null}
      </button>
      <div
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        {/* Collapsed steps are hidden from keyboard and screen readers */}
        <div className="overflow-hidden" {...(!open ? { inert: "" } : {})}>
          <div className="px-5 pb-6 sm:px-6 sm:pl-[4.5rem]">{children}</div>
        </div>
      </div>
    </section>
  );
}

export default function GiftVouchers() {
  const navigate = useNavigate();
  const { vouchersEnabled, isLoading: shopLoading } = useShopEnabled();
  const { whatsapp } = useShopDetails();
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // One id for this purchase, so trying again never makes a second card.
  const cardId = useRef(crypto.randomUUID());
  const [selectedPreset, setSelectedPreset] = useState<number | null>(100000);
  const [customAmount, setCustomAmount] = useState("");
  const [isCustom, setIsCustom] = useState(false);
  const [openStep, setOpenStep] = useState<StepId>(1);
  const [reached, setReached] = useState<StepId>(1);
  const [form, setForm] = useState({
    buyer_name: "",
    buyer_email: "",
    buyer_phone: "",
    recipient_name: "",
    recipient_email: "",
    recipient_phone: "",
    personal_message: "",
    payment_method: "mtn_momo",
    marketing_opt_in: true,
  });

  if (!shopLoading && !vouchersEnabled) return <ComingSoon />;

  const amount = isCustom ? parseInt(customAmount) || 0 : (selectedPreset ?? 0);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  const validate = (step: StepId): string | null => {
    if (step >= 1 && amount < MIN_AMOUNT) return `Minimum eGift amount is ${formatPrice(MIN_AMOUNT)}`;
    if (step >= 2 && (!form.buyer_name.trim() || !form.buyer_phone.trim()))
      return "Please add your name and phone number";
    if (step >= 2 && !isValidEmail(form.buyer_email)) return "Please check your email address";
    if (step >= 3 && !form.recipient_name.trim()) return "Please add the recipient's name";
    if (step >= 3 && !isValidEmail(form.recipient_email)) return "Please check the recipient's email address";
    return null;
  };

  // Opens the first step that has a problem, so the buyer can see what to fix.
  const firstInvalidStep = (): StepId | null => {
    for (const n of [1, 2, 3] as StepId[]) if (validate(n)) return n;
    return null;
  };

  const goNext = (from: StepId) => {
    const err = validate(from);
    if (err) {
      toast.error(err);
      const bad = firstInvalidStep();
      if (bad) setOpenStep(bad);
      return;
    }
    const next = (from + 1) as StepId;
    setOpenStep(next);
    if (next > reached) setReached(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validate(3);
    if (err) {
      toast.error(err);
      const bad = firstInvalidStep();
      if (bad) setOpenStep(bad);
      return;
    }

    setSubmitting(true);
    setFailed(null);
    try {
      const { marketing_opt_in: _news, ...card } = form;
      await buyEGift(cardId.current, { ...card, amount });

      if (form.marketing_opt_in && form.buyer_email) {
        await supabase.from("newsletter_subscribers").insert({ email: form.buyer_email }).then(() => {});
      }

      navigate(`/egift/confirmation/${cardId.current}`);
    } catch (err: any) {
      console.error("eGift card purchase", err);
      setFailed(err?.code === "P0001" ? err.message : "Your eGift card could not be saved. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const stepProps = (n: StepId) => ({
    n,
    open: openStep === n,
    done: reached > n,
    locked: n > reached,
    onOpen: () => setOpenStep(n),
  });

  const amountChip = (active: boolean) =>
    cn(
      "relative mt-3 rounded-xl border-2 px-2 pb-4 pt-6 text-center transition-all sm:px-4",
      active
        ? "border-[#C17A5A] bg-[#C17A5A]/5 shadow-sm"
        : "border-border hover:border-[#C17A5A]/50",
    );

  return (
    <PublicLayout>
      <SEO
        title="eGift Cards — DreamNest Kigali, Rwanda"
        description="Send a DreamNest eGift card for bedding and home decor in Kigali. Choose the amount, add a personal message and send it to someone you love."
      />
      <div className="bg-gradient-to-b from-[#F5F0E8] to-background">
        <div className="container mx-auto px-4 pb-14 pt-10 md:pt-14">
          <div className="mx-auto mb-10 max-w-xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C17A5A]/10 px-3 py-1 text-xs font-medium uppercase tracking-[0.18em] text-[#C17A5A]">
              <Sparkles className="h-3.5 w-3.5" /> Digital gift card
            </span>
            <h1 className="mt-4 font-serif text-4xl md:text-5xl">DreamNest eGift Card</h1>
            <p className="mt-3 text-muted-foreground">
              The gift of a beautiful home. Choose an amount, add a personal note, and we'll send a
              ready-to-share eGift card they can use on everything we sell, for a whole year.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]">
              {/* Preview first on phones */}
              <div className="mx-auto w-full max-w-sm lg:hidden">
                <EGiftPreview amount={amount} to={form.recipient_name} from={form.buyer_name} message={form.personal_message} />
              </div>

              <div className="space-y-4">
                <Step {...stepProps(1)} title="Choose an amount" summary={amount >= MIN_AMOUNT ? formatPrice(amount) : undefined}>
                  <div className="grid grid-cols-3 gap-3">
                    {PRESET_AMOUNTS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setSelectedPreset(preset);
                          setIsCustom(false);
                        }}
                        className={amountChip(!isCustom && selectedPreset === preset)}
                      >
                        {/* Gift box: ribbon bands behind the amount, bow on top */}
                        <span className="pointer-events-none absolute inset-y-0 left-1/2 w-3 -translate-x-1/2 bg-[#C17A5A]/15" />
                        <span className="pointer-events-none absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 bg-[#C17A5A]/15" />
                        <GiftBow
                          className="pointer-events-none absolute -top-4 left-1/2 w-12 -translate-x-1/2"
                          color={!isCustom && selectedPreset === preset ? "#D49274" : "#E7C9B8"}
                          shade={!isCustom && selectedPreset === preset ? "#C17A5A" : "#D4A890"}
                        />
                        <span className="relative block px-1 py-1">
                          <span className="block text-[11px] uppercase tracking-wider text-muted-foreground">RWF</span>
                          <span className="block font-serif text-lg font-semibold sm:text-2xl">
                            {new Intl.NumberFormat("en-US").format(preset)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-3">
                    {isCustom ? (
                      <div className="relative">
                        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                          RWF
                        </span>
                        <Input
                          autoFocus
                          type="number"
                          inputMode="numeric"
                          placeholder="Your amount (min 1,000)"
                          value={customAmount}
                          onChange={(e) => setCustomAmount(e.target.value)}
                          min={MIN_AMOUNT}
                          className="h-14 rounded-xl border-2 border-[#C17A5A] pl-14 text-lg"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsCustom(true)}
                        className="w-full rounded-xl border-2 border-dashed border-border px-4 py-3.5 text-sm font-medium text-muted-foreground transition-colors hover:border-[#C17A5A]/50 hover:text-foreground"
                      >
                        Enter a different amount
                      </button>
                    )}
                  </div>
                  <Button type="button" className="mt-5 w-full sm:w-auto" size="lg" onClick={() => goNext(1)}>
                    Continue
                  </Button>
                </Step>

                <Step
                  {...stepProps(2)}
                  title="Your details"
                  summary={form.buyer_name ? `${form.buyer_name} · ${form.buyer_phone}` : undefined}
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="buyer_name">Full name *</Label>
                      <Input id="buyer_name" autoComplete="name" value={form.buyer_name} onChange={(e) => set("buyer_name", e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="buyer_phone">Phone *</Label>
                      <Input id="buyer_phone" type="tel" autoComplete="tel" placeholder="+250 7XX XXX XXX" value={form.buyer_phone} onChange={(e) => set("buyer_phone", e.target.value)} />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="buyer_email">Email</Label>
                      <Input id="buyer_email" type="email" autoComplete="email" placeholder="your@email.com" value={form.buyer_email} onChange={(e) => set("buyer_email", e.target.value)} />
                      <p className="text-xs text-muted-foreground">We'll email you the eGift card once it's active.</p>
                    </div>
                  </div>
                  <label className="mt-4 flex cursor-pointer items-start gap-2">
                    <Checkbox checked={form.marketing_opt_in} onCheckedChange={(c) => set("marketing_opt_in", c === true)} className="mt-0.5" />
                    <span className="text-sm">Email me with news and offers</span>
                  </label>
                  <Button type="button" className="mt-5 w-full sm:w-auto" size="lg" onClick={() => goNext(2)}>
                    Continue
                  </Button>
                </Step>

                <Step
                  {...stepProps(3)}
                  title="Who is it for?"
                  summary={form.recipient_name ? `For ${form.recipient_name}${form.personal_message ? " · with a message" : ""}` : undefined}
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="recipient_name">Recipient's name *</Label>
                      <Input id="recipient_name" value={form.recipient_name} onChange={(e) => set("recipient_name", e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="recipient_phone">Recipient's phone</Label>
                      <Input id="recipient_phone" type="tel" placeholder="+250 7XX XXX XXX" value={form.recipient_phone} onChange={(e) => set("recipient_phone", e.target.value)} />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="recipient_email">Recipient's email</Label>
                      <Input id="recipient_email" type="email" placeholder="recipient@email.com" value={form.recipient_email} onChange={(e) => set("recipient_email", e.target.value)} />
                      <p className="text-xs text-muted-foreground">Add it and we'll email them the eGift card once it's active.</p>
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <div className="flex items-baseline justify-between">
                        <Label htmlFor="personal_message">Personal message (optional)</Label>
                        <span className="text-xs text-muted-foreground">
                          {form.personal_message.length}/{MESSAGE_MAX}
                        </span>
                      </div>
                      <Textarea
                        id="personal_message"
                        placeholder="Happy birthday! Treat yourself to something cosy…"
                        value={form.personal_message}
                        maxLength={MESSAGE_MAX}
                        onChange={(e) => set("personal_message", e.target.value)}
                        rows={3}
                      />
                    </div>
                  </div>
                  <Button type="button" className="mt-5 w-full sm:w-auto" size="lg" onClick={() => goNext(3)}>
                    Continue to payment
                  </Button>
                </Step>

                <Step {...stepProps(4)} title="Payment" summary="Mobile Money (eKash)">
                  <div className="flex items-center gap-3 rounded-xl border-2 border-[#C17A5A] bg-[#C17A5A]/5 p-4">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFCC00] text-[#173B33]">
                      <Smartphone className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="font-medium">Mobile Money</div>
                      <div className="text-xs text-muted-foreground">MTN MoMo or Airtel Money, pay from your phone in seconds</div>
                    </div>
                    <Check className="ml-auto h-5 w-5 text-[#C17A5A]" />
                  </div>
                  <PayCodeInstructions
                    className="mt-4 rounded-xl bg-muted/60 p-4"
                    amount={formatPrice(amount)}
                    afterPay="Then tap the button below. We'll activate the eGift card as soon as we see your payment."
                  />
                  {failed && (
                    <p role="alert" className="mt-4 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
                      {failed} If you already paid,{" "}
                      <a className="font-medium underline underline-offset-4" target="_blank" rel="noopener noreferrer"
                        href={whatsappChatUrl(whatsapp, `Hello DreamNest! I paid ${formatPrice(amount)} for an eGift card for ${form.recipient_name}, but the website did not save it. My name is ${form.buyer_name}.`)}>
                        send us a WhatsApp message
                      </a>.
                    </p>
                  )}
                  <Button type="submit" className="mt-5 w-full" size="lg" disabled={submitting || amount < MIN_AMOUNT}>
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Processing…
                      </>
                    ) : (
                      `Buy eGift card · ${formatPrice(amount)}`
                    )}
                  </Button>
                </Step>
              </div>

              {/* Summary column */}
              <aside className="hidden lg:block">
                <div className="sticky top-24 space-y-5">
                  <EGiftPreview amount={amount} to={form.recipient_name} from={form.buyer_name} message={form.personal_message} />
                  <div className="rounded-2xl border bg-card p-5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm text-muted-foreground">Total</span>
                      <span className="font-brand font-medium text-2xl">{formatPrice(amount)}</span>
                    </div>
                    <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
                      <li className="flex gap-2.5"><Clock className="h-4 w-4 shrink-0 text-[#C17A5A]" /> Valid for 1 year</li>
                      <li className="flex gap-2.5"><Store className="h-4 w-4 shrink-0 text-[#C17A5A]" /> Use in our shop or online</li>
                      <li className="flex gap-2.5"><ShieldCheck className="h-4 w-4 shrink-0 text-[#C17A5A]" /> Spend it in parts, the balance stays on the card</li>
                      <li className="flex gap-2.5"><Mail className="h-4 w-4 shrink-0 text-[#C17A5A]" /> Download as PDF or image to share</li>
                    </ul>
                  </div>
                </div>
              </aside>
            </div>
          </form>
        </div>
      </div>
    </PublicLayout>
  );
}
