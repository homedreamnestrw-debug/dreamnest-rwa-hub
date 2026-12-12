import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Loader2, Search } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { BUSINESS_TYPES, businessTypeLabel, formatRWF } from "./constants";

export type Campaign = Tables<"campaigns">;
type Contact = Pick<Tables<"business_contacts">, "id" | "company_name" | "contact_name" | "email" | "business_type">;
type Product = { id: string; name: string; price: number; images: string[] | null; is_online: boolean };

interface Props {
  open: boolean;
  campaign: Campaign | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}

const DEFAULT_MESSAGE = `We supply premium bedding and home décor to hotels and apartments in Kigali: sheets, duvets, pillows, towels and more.

We've prepared a catalogue for {company} with our business prices. Choose what you need and send us a quote request in a few clicks.`;

export function CampaignEditor({ open, campaign, onClose, onSaved }: Props) {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [audience, setAudience] = useState<"business" | "newsletter">("business");
  const [includeCatalogue, setIncludeCatalogue] = useState(true);
  const [catalogueTitle, setCatalogueTitle] = useState("");
  const [priceMode, setPriceMode] = useState<"normal" | "discount" | "hidden">("normal");
  const [discount, setDiscount] = useState(10);
  const [productIds, setProductIds] = useState<Set<string>>(new Set());
  const [contactIds, setContactIds] = useState<Set<string>>(new Set());

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [subscriberCount, setSubscriberCount] = useState(0);
  const [contactSearch, setContactSearch] = useState("");
  const [contactType, setContactType] = useState("all");
  const [productSearch, setProductSearch] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(campaign?.name ?? "");
    setSubject(campaign?.subject ?? "");
    setMessage(campaign?.message ?? DEFAULT_MESSAGE);
    setAudience((campaign?.audience as "business" | "newsletter") ?? "business");
    setIncludeCatalogue(campaign?.include_catalogue ?? true);
    setCatalogueTitle(campaign?.catalogue_title ?? "");
    setPriceMode((campaign?.price_mode as "normal" | "discount" | "hidden") ?? "normal");
    setDiscount(Number(campaign?.discount_percent ?? 10) || 10);
    setProductIds(new Set(campaign?.product_ids ?? []));
    setContactIds(new Set());
    setContactSearch("");
    setProductSearch("");

    (async () => {
      const [c, p, s] = await Promise.all([
        supabase.from("business_contacts").select("id, company_name, contact_name, email, business_type").is("unsubscribed_at", null).order("company_name"),
        supabase.from("products").select("id, name, price, images, is_online").eq("is_active", true).order("name"),
        supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }),
      ]);
      setContacts(c.data || []);
      setProducts((p.data as Product[]) || []);
      setSubscriberCount(s.count ?? 0);
      if (campaign) {
        const { data: rec } = await supabase
          .from("campaign_recipients")
          .select("business_contact_id")
          .eq("campaign_id", campaign.id)
          .eq("status", "queued");
        setContactIds(new Set((rec || []).map((r) => r.business_contact_id).filter(Boolean) as string[]));
      }
    })();
  }, [open, campaign]);

  const visibleContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return contacts.filter((c) =>
      (contactType === "all" || c.business_type === contactType) &&
      (!q || [c.company_name, c.contact_name, c.email].some((v) => (v || "").toLowerCase().includes(q))),
    );
  }, [contacts, contactSearch, contactType]);

  const visibleProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => !q || p.name.toLowerCase().includes(q));
  }, [products, productSearch]);

  const allVisibleSelected = visibleContacts.length > 0 && visibleContacts.every((c) => contactIds.has(c.id));
  const toggleAllVisible = () => {
    setContactIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleContacts.forEach((c) => next.delete(c.id));
      else visibleContacts.forEach((c) => next.add(c.id));
      return next;
    });
  };
  const toggle = (set: Set<string>, id: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  };

  const recipientCount = audience === "business" ? contactIds.size : subscriberCount;

  const handleSave = async () => {
    if (!name.trim() || !subject.trim()) {
      toast({ title: "Add a campaign name and an email subject", variant: "destructive" });
      return;
    }
    if (recipientCount === 0) {
      toast({ title: audience === "business" ? "Select at least one business contact" : "There are no newsletter subscribers yet", variant: "destructive" });
      return;
    }
    if (campaign && campaign.status !== "draft") {
      toast({ title: "This campaign has already started sending and can't be changed", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const payload: TablesInsert<"campaigns"> = {
        name: name.trim(),
        subject: subject.trim(),
        message: message.trim(),
        audience,
        include_catalogue: includeCatalogue,
        catalogue_title: catalogueTitle.trim() || null,
        product_ids: [...productIds],
        price_mode: priceMode,
        discount_percent: priceMode === "discount" ? Math.min(90, Math.max(0, discount)) : 0,
      };
      let id = campaign?.id;
      if (id) {
        const { error } = await supabase.from("campaigns").update(payload).eq("id", id);
        if (error) throw error;
        const { error: delErr } = await supabase.from("campaign_recipients").delete().eq("campaign_id", id).eq("status", "queued");
        if (delErr) throw delErr;
      } else {
        const { data, error } = await supabase.from("campaigns").insert(payload).select("id").single();
        if (error) throw error;
        id = data.id;
      }

      // Recipients: one row each, with its own personal link token.
      let rows: TablesInsert<"campaign_recipients">[] = [];
      if (audience === "business") {
        rows = contacts
          .filter((c) => contactIds.has(c.id))
          .map((c) => ({
            campaign_id: id!,
            business_contact_id: c.id,
            email: c.email.toLowerCase(),
            greeting_name: c.contact_name || null,
            company_name: c.company_name,
          }));
      } else {
        const { data: subs, error } = await supabase.from("newsletter_subscribers").select("email");
        if (error) throw error;
        rows = (subs || []).map((s) => ({ campaign_id: id!, email: s.email.toLowerCase() }));
      }
      // Skip addresses already on this campaign (e.g. a test email row) and duplicates.
      const { data: existing } = await supabase.from("campaign_recipients").select("email").eq("campaign_id", id!);
      const taken = new Set((existing || []).map((r) => r.email.toLowerCase()));
      rows = rows.filter((r) => (taken.has(r.email) ? false : (taken.add(r.email), true)));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from("campaign_recipients").insert(rows.slice(i, i + 500));
        if (error) throw error;
      }

      toast({ title: "Campaign saved", description: `${rows.length} recipient(s) ready to send.` });
      onSaved(id!);
    } catch (err) {
      toast({ title: "Could not save campaign", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{campaign ? "Edit campaign" : "New campaign"}</DialogTitle>
          <DialogDescription>Each person gets their own email, greeted by name, with a personal catalogue link and an unsubscribe link.</DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <section className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Campaign name (only you see this)</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Hotels: December offer" /></div>
              <div><Label>Email subject</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Bedding offer for {company}" /></div>
            </div>
            <div>
              <Label>Message</Label>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={7} />
              <p className="text-xs text-muted-foreground mt-1">
                The email starts with "Dear [contact name]," automatically. You can write {"{name}"} or {"{company}"} in the subject or message. Leave an empty line between paragraphs.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <Label className="text-base">Who gets it</Label>
            <RadioGroup value={audience} onValueChange={(v) => setAudience(v as "business" | "newsletter")} className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="business" /> Business contacts</label>
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="newsletter" /> Newsletter subscribers ({subscriberCount})</label>
            </RadioGroup>

            {audience === "business" && (
              <div className="rounded-md border">
                <div className="flex flex-wrap items-center gap-2 p-2 border-b">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input className="pl-8 h-9" placeholder="Search..." value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} />
                  </div>
                  <Select value={contactType} onValueChange={setContactType}>
                    <SelectTrigger className="w-40 h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All types</SelectItem>
                      {BUSINESS_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="sm" onClick={toggleAllVisible} disabled={visibleContacts.length === 0}>
                    {allVisibleSelected ? "Unselect shown" : "Select shown"}
                  </Button>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y">
                  {visibleContacts.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">No contacts. Add them in the Business contacts tab.</p>
                  ) : visibleContacts.map((c) => (
                    <label key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                      <Checkbox checked={contactIds.has(c.id)} onCheckedChange={() => toggle(contactIds, c.id, setContactIds)} />
                      <span className="flex-1 min-w-0">
                        <span className="font-medium">{c.company_name}</span>
                        {c.contact_name && <span className="text-muted-foreground"> · {c.contact_name}</span>}
                        <span className="block text-xs text-muted-foreground truncate">{c.email} · {businessTypeLabel(c.business_type)}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="px-3 py-2 text-xs text-muted-foreground border-t">{contactIds.size} selected. Unsubscribed contacts are not listed.</p>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label className="text-base">Personal catalogue link</Label>
                <p className="text-xs text-muted-foreground">Adds a button to the email that opens their catalogue, where they can request a quote without an account.</p>
              </div>
              <Switch checked={includeCatalogue} onCheckedChange={setIncludeCatalogue} />
            </div>

            {includeCatalogue && (
              <div className="space-y-4 rounded-md border p-3">
                <div><Label>Catalogue title</Label><Input value={catalogueTitle} onChange={(e) => setCatalogueTitle(e.target.value)} placeholder="Leave empty to use the email subject" /></div>

                <div className="space-y-2">
                  <Label>Prices on the catalogue</Label>
                  <RadioGroup value={priceMode} onValueChange={(v) => setPriceMode(v as "normal" | "discount" | "hidden")} className="space-y-1">
                    <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="normal" /> Normal shop prices</label>
                    <label className="flex items-center gap-2 text-sm flex-wrap">
                      <RadioGroupItem value="discount" /> Business discount of
                      <Input type="number" min={1} max={90} className="h-8 w-20" value={discount} onChange={(e) => setDiscount(Number(e.target.value))} disabled={priceMode !== "discount"} />%
                    </label>
                    <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="hidden" /> Hide prices (you price the quote yourself)</label>
                  </RadioGroup>
                </div>

                <div className="space-y-2">
                  <Label>Products to show</Label>
                  <p className="text-xs text-muted-foreground">
                    {productIds.size === 0 ? "None selected: the catalogue shows every product that's on sale online." : `${productIds.size} product(s) selected.`}
                  </p>
                  <div className="rounded-md border">
                    <div className="flex items-center gap-2 p-2 border-b">
                      <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input className="pl-8 h-9" placeholder="Search products..." value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
                      </div>
                      {productIds.size > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setProductIds(new Set())}>Clear</Button>}
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y">
                      {visibleProducts.map((p) => (
                        <label key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                          <Checkbox checked={productIds.has(p.id)} onCheckedChange={() => toggle(productIds, p.id, setProductIds)} />
                          <ProductThumb src={p.images?.[0]} alt={p.name} className="h-8 w-8" />
                          <span className="flex-1 min-w-0 truncate">{p.name}{!p.is_online && <span className="text-xs text-muted-foreground"> (not in online shop)</span>}</span>
                          <span className="text-muted-foreground whitespace-nowrap">
                            {priceMode === "discount" ? (
                              <>{formatRWF(Math.round(p.price * (1 - discount / 100)))} <s className="text-xs">{formatRWF(p.price)}</s></>
                            ) : formatRWF(p.price)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t pt-4">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save campaign ({recipientCount} recipient{recipientCount === 1 ? "" : "s"})
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-right -mt-4">Saving doesn't send anything. You can send a test to yourself first.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
