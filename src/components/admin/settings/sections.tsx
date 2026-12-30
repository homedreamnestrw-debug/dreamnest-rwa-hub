import webLogo from "@/assets/logo-dreamnest.png";
import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Loader2, Send, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { BUILT_IN, TEXT_GROUPS } from "@/lib/websiteTexts";
import { dialCode, PAY_CODE_NETWORKS } from "@/lib/payment";
import { sendTestEmail } from "@/lib/safety";
import { fullAddress, websiteDiffers, type Draft } from "@/lib/shopSettings";
import { HoursBlock } from "./HoursBlock";
import { Block, SettingInput, SettingSwitch, TextInput, useEditing } from "./parts";

export function ShopSection({ saved, saving, onUseEverywhere }: { saved: Draft; saving: boolean; onUseEverywhere: () => void }) {
  const { draft } = useEditing();
  const { values } = draft;
  const differs = websiteDiffers(saved);
  return (
    <>
      {differs.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 p-4 text-sm" role="status">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> The website says something else</p>
          <ul className="space-y-1">{differs.map((d) => <li key={d.label}>{d.label} on the website: <span className="font-medium">{d.website}</span></li>)}</ul>
          <p>Check the details below, then use them on the website too.</p>
          <Button size="sm" disabled={saving} onClick={onUseEverywhere}>Use the details below everywhere</Button>
        </div>
      )}
      <Block title="Shop details" note="Written once here. Used on the website, receipts, emails and posters.">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingInput field="business_name" label="Shop name" hint="On receipts and emails." />
          <SettingInput field="email" label="Email" type="email" />
          <SettingInput field="phone" label="Phone" type="tel" />
          <SettingInput field="whatsapp_number" label="WhatsApp" type="tel" hint="Every WhatsApp button on the website opens this number." />
        </div>
        <SettingInput field="address" label="Address" />
        <div className="grid grid-cols-2 gap-4">
          <SettingInput field="city" label="City" />
          <SettingInput field="country" label="Country" />
        </div>
      </Block>
      <HoursBlock />
      <Block title="How customers see it">
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="break-words rounded-lg bg-primary p-4 leading-relaxed text-primary-foreground">
            <p className="mb-1 font-serif text-lg">Get in Touch</p>
            <p>{fullAddress(draft)}</p><p>{values.phone}</p><p>{values.email}</p>
            <p className="mt-2 text-xs opacity-70">Bottom of the website</p>
          </div>
          <div className="break-words rounded-lg border border-dashed p-4 text-center leading-relaxed">
            <p className="font-semibold">{values.business_name}</p>
            <p>{values.address}</p><p>Tel: {values.phone}</p>
            <p className="mt-2 text-xs text-muted-foreground">Top of a receipt</p>
          </div>
        </div>
      </Block>
    </>
  );
}

export function SellingSection() {
  const { draft } = useEditing();
  const code = String(draft.values.pay_code ?? "").trim();
  return (
    <>
      <Block title="Open or closed">
        <SettingSwitch field="shop_enabled" label="Online shop" hint="When off, visitors see a Coming Soon page and cannot order." />
        <SettingSwitch field="vouchers_enabled" label="eGift Cards" hint="When off, the page and its menu link are hidden." />
      </Block>
      <Block title="Delivery">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingInput field="delivery_fee" label="Delivery fee" unit="RWF" type="number" hint="Added to online orders that are delivered. 0 is free delivery. Picking up is always free." />
          {"free_delivery_from" in draft.values && (
            <SettingInput field="free_delivery_from" label="Free from" unit="RWF" type="number" placeholder="Never" hint="Orders of this amount or more are delivered free. Empty: never." />
          )}
        </div>
      </Block>
      {"pay_code" in draft.values ? (
        <Block title="Customers pay to" note="Shown at checkout, on eGift Cards and in the POS.">
          <div className="grid gap-4 sm:grid-cols-2">
            <SettingInput field="pay_code" label="Pay code" hint={PAY_CODE_NETWORKS} />
            <SettingInput field="pay_code_name" label="Name they see" hint="Customers check this name before they confirm." />
          </div>
          <div className="rounded-lg bg-muted p-3">
            <p className="text-xs text-muted-foreground">Customers dial</p>
            <p className="font-mono text-lg font-semibold">{dialCode(code)}</p>
          </div>
        </Block>
      ) : <p className="px-1 text-sm text-muted-foreground">Free delivery, the pay code and opening hours show here after the database update has been run.</p>}
    </>
  );
}

const LOGO_LIMIT = 3 * 1024 * 1024;

export function ReceiptsSection() {
  const { draft, set } = useEditing();
  const [uploading, setUploading] = useState(false);
  const logo = String(draft.values.receipt_logo_url);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > LOGO_LIMIT) {
      toast({ title: "This picture cannot be used", description: "Choose a PNG, JPG or WebP picture smaller than 3 MB.", variant: "destructive" });
      return;
    }
    setUploading(true);
    const path = `receipt-logo-${Date.now()}.${file.type.split("/")[1]}`;
    const { error } = await supabase.storage.from("business-assets").upload(path, file);
    if (error) toast({ title: "The logo was not uploaded", description: error.message, variant: "destructive" });
    else set("receipt_logo_url", supabase.storage.from("business-assets").getPublicUrl(path).data.publicUrl);
    setUploading(false);
  };

  return (
    <>
      <Block title="Receipts and invoices" note="The shop name, address and phone come from Shop details.">
        <div className="flex flex-wrap items-center gap-3">
          {logo
            ? <img src={logo} alt="Logo on receipts" className="h-16 max-w-[12rem] rounded-lg border bg-white object-contain p-2" />
            : <div className="space-y-1"><img src={webLogo} alt="The website's logo" className="h-10 w-auto" /><p className="text-xs text-muted-foreground">The website's logo is used. Add another one only if receipts need it.</p></div>}
          <Button asChild variant="outline" size="sm">
            <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
              {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
              {logo ? "Change the logo" : "Use another logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading}
                onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </Button>
          {logo && <Button variant="ghost" size="sm" onClick={() => set("receipt_logo_url", "")}>Use the website's logo</Button>}
        </div>
        <SettingInput field="tagline" label="Line under the name" hint="On A4 invoices and receipts, if you use another logo. The website's logo has its own line." />
        <SettingInput field="receipt_header" label="Text at the top" long hint="On POS receipts." />
        <SettingInput field="receipt_footer" label="Text at the bottom" long placeholder="Thank you for your purchase!" hint="On receipts and invoices, such as the return rules." />
        {"tin" in draft.values && <SettingInput field="tin" label="TIN" placeholder="123 456 789" hint="The tax number of the shop, on every quote, invoice and receipt." />}
      </Block>
      <Block title="VAT">
        <div className="max-w-xs">
          <SettingInput field="vat_percentage" label="VAT rate" unit="%" type="number" hint="Used by the POS and for new invoices. 0 means no VAT. Documents already made do not change." />
        </div>
      </Block>
    </>
  );
}

export function TextsSection() {
  return (
    <>
      {TEXT_GROUPS.map((group) => (
        <Block key={group.title} title={group.title} note={group.note}>
          {group.fields.map(({ key, ...field }) => (
            <TextInput key={key} name={key} {...field} builtIn={(BUILT_IN as Record<string, string>)[key]} />
          ))}
        </Block>
      ))}
    </>
  );
}

export function ReferralSection() {
  return (
    <Block title="Referral points" note={<>A customer gets points when someone they sent to the shop buys. Points are on the <Link to="/admin/customers" className="underline">Customers</Link> page.</>}>
      <SettingSwitch field="referral_points_enabled" label="Give referral points" hint="Choose Referral as the source of a sale to give them." />
      <div className="max-w-xs">
        <SettingInput field="referral_points_percent" label="Reward" unit="% of the sale" type="number" hint="1% of a 50,000 RWF sale gives 500 points." />
      </div>
      <p className="text-sm text-muted-foreground">Customers do not earn points on their own purchases.</p>
    </Block>
  );
}

export function EmailBlock() {
  const { draft } = useEditing();
  const { user } = useAuth();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const test = async () => {
    if (!user?.email) return;
    setTesting(true);
    setResult(null);
    try {
      await sendTestEmail(user.email);
      setResult({ ok: true, text: `Sent to ${user.email}. Check that it arrived, also in the spam folder.` });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "The email could not be sent." });
    }
    setTesting(false);
  };
  return (
    <Block title="Shop email" note="The mailbox that sends orders, eGift Cards and reports. Change this only if the shop moves to another mail service: a mistake here stops these emails.">
      <SettingInput field="smtp_user" label="Mailbox" type="email" placeholder={String(draft.values.email)} hint="Its password is kept in Supabase, not here." />
      <div className="grid grid-cols-2 gap-4">
        <SettingInput field="smtp_host" label="Mail server" placeholder="smtp.zoho.com" />
        <SettingInput field="smtp_port" label="Port" type="number" placeholder="465" />
      </div>
      <div className="space-y-2">
        <Button type="button" size="sm" variant="outline" disabled={testing || !user?.email} onClick={test}>
          {testing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Send me a test
        </Button>
        <p role="status" className={result ? (result.ok ? "text-sm font-medium" : "text-sm font-medium text-destructive") : "text-xs text-muted-foreground"}>
          {result?.text ?? "Uses the saved mailbox. Save your changes first."}
        </p>
      </div>
    </Block>
  );
}
