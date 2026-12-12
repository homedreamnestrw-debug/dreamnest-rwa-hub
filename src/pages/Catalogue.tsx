import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2, Loader2, Minus, Plus } from "lucide-react";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ProductThumb } from "@/components/ui/product-thumb";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type CatalogueProduct = {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string | null;
  category: string;
  price: number | null;
  business_price: number | null;
};

type CatalogueData = {
  greeting_name: string | null;
  company_name: string | null;
  email: string;
  title: string;
  price_mode: "normal" | "discount" | "hidden";
  discount_percent: number;
  quote_requested_at: string | null;
  products: CatalogueProduct[];
};

const formatRWF = (n: number) =>
  new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n || 0);

/** Personal catalogue opened from a campaign email: /c/<token>. No login needed. */
export default function Catalogue() {
  const { token = "" } = useParams();
  const [data, setData] = useState<CatalogueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [quoteNumber, setQuoteNumber] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("get_campaign_catalogue", { p_token: token }).then(({ data, error }) => {
      if (cancelled) return;
      setLoading(false);
      if (!error && data) setData(data as unknown as CatalogueData);
    });
    return () => { cancelled = true; };
  }, [token]);

  const showPrices = data && data.price_mode !== "hidden";
  const selected = useMemo(
    () => (data?.products ?? []).filter((p) => (qty[p.id] ?? 0) > 0),
    [data, qty],
  );
  const total = selected.reduce((s, p) => s + (p.business_price ?? 0) * (qty[p.id] ?? 0), 0);
  const itemCount = selected.reduce((s, p) => s + (qty[p.id] ?? 0), 0);

  const grouped = useMemo(() => {
    const map = new Map<string, CatalogueProduct[]>();
    for (const p of data?.products ?? []) {
      const key = p.category || "Products";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(p);
    }
    return [...map.entries()];
  }, [data]);

  const setQuantity = (id: string, value: number) =>
    setQty((prev) => ({ ...prev, [id]: Math.max(0, Math.min(10000, Math.floor(value) || 0)) }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selected.length === 0) {
      toast.error("Choose at least one product and quantity.");
      return;
    }
    setSending(true);
    const { data: number, error } = await supabase.rpc("request_campaign_quote", {
      p_token: token,
      p_items: selected.map((p) => ({ product_id: p.id, quantity: qty[p.id] })),
      p_contact_name: contactName.trim() || undefined,
      p_phone: phone.trim() || undefined,
      p_message: message.trim() || undefined,
    });
    setSending(false);
    if (error) {
      toast.error(error.message || "Something went wrong. Please try again or call us.");
      return;
    }
    setQuoteNumber(String(number));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (loading) {
    return (
      <PublicLayout>
        <div className="container mx-auto px-4 py-24 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </PublicLayout>
    );
  }

  if (!data) {
    return (
      <PublicLayout>
        <SEO title="Catalogue | DreamNest" description="DreamNest catalogue" noindex />
        <section className="container mx-auto px-4 py-16 max-w-md text-center space-y-4">
          <h1 className="font-serif text-3xl font-semibold">Link not found</h1>
          <p className="text-foreground/80">This catalogue link is not valid any more. You can still browse our shop or contact us.</p>
          <div className="flex gap-2 justify-center">
            <Button asChild><Link to="/shop">Visit the shop</Link></Button>
            <Button asChild variant="outline"><Link to="/contact">Contact us</Link></Button>
          </div>
        </section>
      </PublicLayout>
    );
  }

  if (quoteNumber) {
    return (
      <PublicLayout>
        <SEO title="Quote request sent | DreamNest" description="DreamNest catalogue" noindex />
        <section className="container mx-auto px-4 py-16 max-w-lg space-y-4">
          <p className="flex items-start gap-2 text-lg">
            <CheckCircle2 className="h-6 w-6 text-green-600 shrink-0 mt-0.5" />
            <span>Thank you{data.greeting_name ? `, ${data.greeting_name}` : ""}. Your quote request <strong>{quoteNumber}</strong> has been sent.</span>
          </p>
          <p className="text-foreground/80">
            Our team will prepare your quote and contact you shortly. You can come back to this link at any time to send another request.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => { setQuoteNumber(null); setQty({}); setMessage(""); }}>Back to the catalogue</Button>
            <Button asChild variant="ghost"><Link to="/shop">Visit the shop</Link></Button>
          </div>
        </section>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      <SEO title={`${data.title} | DreamNest`} description="Your DreamNest catalogue" noindex />
      <section className="container mx-auto px-4 py-10 md:py-14 max-w-5xl pb-36 md:pb-24">
        <p className="text-sm uppercase tracking-widest text-muted-foreground mb-2">
          {data.company_name ? `Prepared for ${data.company_name}` : "Your catalogue"}
        </p>
        <h1 className="font-serif text-3xl md:text-4xl font-semibold mb-3">{data.title}</h1>
        <p className="text-foreground/80 max-w-2xl">
          {data.greeting_name ? `Welcome, ${data.greeting_name}. ` : ""}
          Choose the products and quantities you need, then send your request. We'll reply with a quote, no account needed.
        </p>
        {data.price_mode === "discount" && data.discount_percent > 0 && (
          <p className="mt-3 inline-block rounded-md bg-secondary px-3 py-1.5 text-sm">
            Prices include your {Number(data.discount_percent)}% business discount.
          </p>
        )}
        {data.quote_requested_at && (
          <p className="mt-3 text-sm text-muted-foreground">
            We received your earlier request on {new Date(data.quote_requested_at).toLocaleDateString("en-GB")}. You can send another one below.
          </p>
        )}

        {data.products.length === 0 && (
          <p className="mt-10 text-foreground/80">No products are available on this link right now. Please contact us.</p>
        )}

        {grouped.map(([category, products]) => (
          <div key={category} className="mt-10">
            {grouped.length > 1 && <h2 className="font-serif text-xl font-semibold mb-4">{category}</h2>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => {
                const q = qty[p.id] ?? 0;
                return (
                  <div key={p.id} className={`rounded-lg border bg-card p-3 flex flex-col ${q > 0 ? "ring-2 ring-primary" : ""}`}>
                    {/* Phones: small photo beside the text so the list stays short. Larger screens: photo on top. */}
                    <div className="flex gap-3 sm:flex-col flex-1">
                      <ProductThumb src={p.image} alt={p.name} className="h-24 w-24 sm:h-auto sm:w-full sm:aspect-square" rounded="rounded-md" />
                      <div className="flex-1 min-w-0">
                        <Link to={`/product/${p.slug}`} target="_blank" className="font-medium hover:underline">{p.name}</Link>
                        {p.description && <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{p.description}</p>}
                        {showPrices && p.business_price !== null && (
                          <p className="mt-2">
                            <span className="font-semibold">{formatRWF(p.business_price)}</span>
                            {p.price !== null && p.business_price < p.price && (
                              <span className="ml-2 text-sm text-muted-foreground line-through">{formatRWF(p.price)}</span>
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label={`Less ${p.name}`} onClick={() => setQuantity(p.id, q - 1)} disabled={q === 0}>
                        <Minus className="h-4 w-4" />
                      </Button>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        className="h-9 w-20 text-center"
                        aria-label={`Quantity of ${p.name}`}
                        value={q === 0 ? "" : q}
                        placeholder="0"
                        onChange={(e) => setQuantity(p.id, Number(e.target.value))}
                      />
                      <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label={`More ${p.name}`} onClick={() => setQuantity(p.id, q + 1)}>
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {data.products.length > 0 && (
          <form id="quote-form" onSubmit={submit} className="mt-12 max-w-xl space-y-4 rounded-lg border bg-card p-5">
            <h2 className="font-serif text-xl font-semibold">Request your quote</h2>
            {selected.length > 0 ? (
              <ul className="text-sm space-y-1">
                {selected.map((p) => (
                  <li key={p.id} className="flex justify-between gap-4">
                    <span>{qty[p.id]} × {p.name}</span>
                    {showPrices && p.business_price !== null && <span>{formatRWF(p.business_price * qty[p.id])}</span>}
                  </li>
                ))}
                {showPrices && (
                  <li className="flex justify-between gap-4 border-t pt-1 font-semibold">
                    <span>Estimated total</span><span>{formatRWF(total)}</span>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Add quantities to the products above.</p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="q-name">Your name</Label>
                <Input id="q-name" value={contactName} onChange={(e) => setContactName(e.target.value)} maxLength={120} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="q-phone">Phone</Label>
                <Input id="q-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} placeholder="+250 7xx xxx xxx" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="q-message">Message (sizes, colours, delivery date...)</Label>
              <Textarea id="q-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={3} />
            </div>
            <p className="text-xs text-muted-foreground">We'll send the quote to {data.email}.</p>
            <Button type="submit" disabled={sending || selected.length === 0}>
              {sending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</> : "Send quote request"}
            </Button>
          </form>
        )}
      </section>

      {itemCount > 0 && (
        <div className="fixed inset-x-0 z-40 bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 border-t bg-background/95 backdrop-blur">
          {/* Button on the left: the WhatsApp bubble sits over the right side on phones. */}
          <div className="container mx-auto max-w-5xl px-4 py-3 pr-20 md:pr-24 flex items-center gap-3">
            <Button size="sm" onClick={() => document.getElementById("quote-form")?.scrollIntoView({ behavior: "smooth" })}>
              Request quote
            </Button>
            <span className="text-sm">
              {itemCount} item{itemCount === 1 ? "" : "s"}
              {showPrices ? ` · ${formatRWF(total)}` : ""}
            </span>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}
