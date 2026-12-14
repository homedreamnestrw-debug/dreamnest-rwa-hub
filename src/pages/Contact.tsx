import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "sonner";
import { Mail, Phone, MapPin, ChevronDown, ArrowUpRight, MessageCircle } from "lucide-react";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { SEO } from "@/components/SEO";
import { WHATSAPP_NUMBER } from "@/components/layout/WhatsAppButton";
import { DEFAULT_SHOP_ADDRESS, mapsDirectionsUrl, mapsEmbedUrl } from "@/lib/storeAddress";
import heroImage from "@/assets/hero-bedroom.jpg";

const fieldClass =
  "rounded-none border-0 border-b border-[#8B7355]/40 bg-transparent px-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:border-[#C17A5A] placeholder:text-[#2C2C2A]/35";
const labelClass = "text-[11px] uppercase tracking-[0.2em] text-[#8B7355] font-normal";

export default function Contact() {
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const { content: c } = useWebsiteContent();
  const address = c.contact_address || DEFAULT_SHOP_ADDRESS;
  const phone = c.contact_phone ?? "+250 788 000 000";
  const email = c.contact_email ?? "sales@dreamnestrw.com";
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent("Hello DreamNest! I'd like to know more about your products.")}`;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    const form = e.currentTarget;
    const formData = new FormData(form);
    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const phone = (formData.get("phone") as string) || null;
    const subject = (formData.get("subject") as string) || null;
    const message = formData.get("message") as string;

    // Email notifications are handled server-side; submissions show in the admin dashboard.
    const { error } = await supabase.from("contact_submissions").insert({
      name, email, phone, subject, message,
    });

    if (error) {
      toast.error("Failed to send message. Please try again.");
    } else {
      toast.success("Message sent! We'll get back to you soon.");
      form.reset();
      setFormOpen(false);
    }
    setLoading(false);
  };

  const details = [
    {
      icon: MapPin,
      label: c.contact_label_visit ?? "Visit the Showroom",
      value: address,
      href: mapsDirectionsUrl(address),
      action: "Get directions",
      external: true,
    },
    {
      icon: Phone,
      label: c.contact_label_call ?? "Call Us",
      value: phone,
      href: `tel:${phone.replace(/[^\d+]/g, "")}`,
      action: "Call now",
      external: false,
    },
    {
      icon: Mail,
      label: c.contact_label_email ?? "Email Us",
      value: email,
      href: `mailto:${email}`,
      action: "Write an email",
      external: false,
    },
  ];

  return (
    <PublicLayout>
      <SEO
        title="Contact DreamNest — Bedding & Home Decor Store in Kigali, Rwanda"
        description={`Contact DreamNest in Kigali for premium bedding Rwanda, bedroom sets, pillows, storage boxes and home decor. Visit us at ${address}${c.contact_phone ? `, or call ${c.contact_phone}` : ""}.`}
        keywords="contact DreamNest, bedding Kigali, home decor Kigali, premium bedding Rwanda, bedroom sets Kigali"
      />

      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-[#2C2C2A] text-[#FAFAF8]">
        <img
          src={heroImage}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-40"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#2C2C2A]/40 to-[#2C2C2A]/85" />
        <div className="container mx-auto px-4 pt-24 pb-36 lg:pt-32 lg:pb-44 text-center max-w-2xl">
          <p className="text-xs uppercase tracking-[0.35em] text-[#E7D3BF] mb-6 animate-fade-in">Contact</p>
          <h1 className="font-serif text-4xl sm:text-5xl leading-tight animate-fade-in">
            {c.contact_title ?? "We'd Love to Hear From You"}
          </h1>
          <div className="mx-auto my-7 h-px w-16 bg-[#C17A5A]" />
          <p className="text-base sm:text-lg text-[#FAFAF8]/80 leading-relaxed font-light">
            {c.contact_description ?? "Whether you are dressing a new bedroom or have a question about an order, our team in Kigali is here to help."}
          </p>
        </div>
      </section>

      {/* Contact details */}
      <section className="bg-[#FAFAF8]">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="-mt-24 lg:-mt-28 relative z-10 grid grid-cols-1 md:grid-cols-3 bg-[#FAFAF8] shadow-[0_30px_60px_-30px_rgba(44,44,42,0.45)]">
            {details.map(({ icon: Icon, label, value, href, action, external }) => (
              <a
                key={label}
                href={href}
                {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="group flex flex-col items-center text-center gap-3 px-6 py-10 lg:py-12 border-b md:border-b-0 md:border-l first:md:border-l-0 last:border-b-0 border-[#8B7355]/20 hover:bg-[#F5F0E8] transition-colors"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[#C17A5A]/50 text-[#C17A5A]">
                  <Icon className="h-5 w-5" strokeWidth={1.5} />
                </span>
                <h2 className="text-[11px] uppercase tracking-[0.25em] text-[#8B7355] mt-2">{label}</h2>
                <p className="font-serif text-lg text-[#2C2C2A] leading-snug break-words max-w-[16rem]">{value}</p>
                <span className="inline-flex items-center gap-1 text-xs uppercase tracking-[0.18em] text-[#C17A5A] mt-1 group-hover:gap-2 transition-all">
                  {action} <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </a>
            ))}
          </div>

          <p className="text-center text-sm text-[#2C2C2A]/60 mt-10">
            Prefer a quick chat?{" "}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#2C2C2A] underline decoration-[#C17A5A] underline-offset-4 hover:text-[#C17A5A]"
            >
              <MessageCircle className="h-4 w-4" /> Message us on WhatsApp
            </a>
          </p>
        </div>
      </section>

      {/* Message form, collapsed by default */}
      <section className="bg-[#FAFAF8] py-16 lg:py-20">
        <div className="container mx-auto px-4 max-w-3xl">
          <Collapsible open={formOpen} onOpenChange={setFormOpen} className="border border-[#8B7355]/25 bg-[#F5F0E8]">
            <CollapsibleTrigger className="group flex w-full items-center justify-between gap-4 px-6 sm:px-10 py-7 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C17A5A]">
              <div>
                <p className="text-[11px] uppercase tracking-[0.25em] text-[#8B7355] mb-2">Write to Us</p>
                <p className="font-serif text-2xl text-[#2C2C2A]">Send us a message</p>
                <p className="text-sm text-[#2C2C2A]/60 mt-1">Our team in Kigali will get back to you shortly.</p>
              </div>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#2C2C2A]/30 text-[#2C2C2A] group-hover:border-[#C17A5A] group-hover:text-[#C17A5A] transition-colors">
                <ChevronDown className="h-5 w-5 transition-transform duration-300 group-data-[state=open]:rotate-180" />
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="overflow-hidden data-[state=open]:animate-collapsible-down data-[state=closed]:animate-collapsible-up">
              <form onSubmit={handleSubmit} className="space-y-7 px-6 sm:px-10 pb-10 pt-2 border-t border-[#8B7355]/20">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-7 pt-6">
                  <div className="space-y-1">
                    <Label htmlFor="name" className={labelClass}>Name *</Label>
                    <Input id="name" name="name" required className={fieldClass} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="email" className={labelClass}>Email *</Label>
                    <Input id="email" name="email" type="email" required className={fieldClass} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="phone" className={labelClass}>Phone</Label>
                    <Input id="phone" name="phone" type="tel" placeholder="+250 7XX XXX XXX" className={fieldClass} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="subject" className={labelClass}>Subject</Label>
                    <Input id="subject" name="subject" className={fieldClass} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="message" className={labelClass}>Message *</Label>
                  <Textarea id="message" name="message" rows={4} required className={`${fieldClass} resize-none`} />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  disabled={loading}
                  className="w-full sm:w-auto rounded-none bg-[#2C2C2A] hover:bg-[#2C2C2A]/90 text-[#FAFAF8] px-12 tracking-[0.15em] uppercase text-xs"
                >
                  {loading ? "Sending..." : "Send Message"}
                </Button>
              </form>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </section>

      {/* Map */}
      <section className="bg-[#F5F0E8] py-20 lg:py-24">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="text-center mb-10">
            <p className="text-[11px] uppercase tracking-[0.25em] text-[#8B7355] mb-4">Find Us</p>
            <h2 className="font-serif text-3xl lg:text-4xl text-[#2C2C2A] mb-3">Our Kigali Showroom</h2>
            <p className="text-[#2C2C2A]/65 text-sm">{address}</p>
          </div>
          <div className="relative">
            <div className="absolute -top-3 -left-3 h-full w-full border border-[#C17A5A]/40 hidden sm:block" aria-hidden="true" />
            <div className="relative overflow-hidden aspect-[4/3] sm:aspect-[16/9] bg-[#FAFAF8] shadow-[0_30px_60px_-30px_rgba(44,44,42,0.45)]">
              <iframe
                title="DreamNest Location"
                src={mapsEmbedUrl(address)}
                width="100%"
                height="100%"
                style={{ border: 0, filter: "grayscale(0.35) sepia(0.12)" }}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>
          </div>
          <div className="text-center mt-10">
            <a
              href={mapsDirectionsUrl(address)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 border border-[#2C2C2A] px-10 py-3 text-xs uppercase tracking-[0.15em] text-[#2C2C2A] hover:bg-[#2C2C2A] hover:text-[#FAFAF8] transition-colors"
            >
              <MapPin className="h-4 w-4" /> Get Directions
            </a>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
