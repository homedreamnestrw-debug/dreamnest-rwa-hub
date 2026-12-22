import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2 } from "lucide-react";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

/**
 * Public page to leave the newsletter and promotion emails.
 * Link formats: /unsubscribe?email=name@example.com, or /unsubscribe?t=<token>
 * (personal link in campaign emails: one button click, no typing).
 */
export default function Unsubscribe() {
  const [params] = useSearchParams();
  const token = params.get("t");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [useToken, setUseToken] = useState(Boolean(token));

  // Personal link from a campaign email: ask for one click first, because
  // mail scanners open links automatically and must not unsubscribe anyone.
  const confirmToken = async () => {
    if (!token) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("unsubscribe_campaign_recipient", { p_token: token });
    setSaving(false);
    if (error || !data) {
      toast.error("This link is not valid any more. Enter your email instead.");
      setUseToken(false);
      return;
    }
    setEmail(String(data));
    setDone(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    setSaving(true);
    const { error } = await supabase.rpc("unsubscribe_newsletter", { p_email: value });
    setSaving(false);
    if (error) {
      toast.error("Something went wrong. Please try again or contact us.");
      return;
    }
    setDone(true);
  };

  return (
    <PublicLayout>
      <SEO title="Unsubscribe | DreamNest" description="Stop receiving DreamNest news and offers by email." canonical="https://www.dreamnestrw.com/unsubscribe" />
      <section className="container mx-auto px-4 py-16 max-w-md">
        <h1 className="font-serif text-3xl font-semibold mb-4">Unsubscribe</h1>
        {done ? (
          <div className="space-y-4">
            <p className="flex items-start gap-2 text-foreground/80">
              <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
              <span>
                <strong>{email.trim()}</strong> will no longer receive DreamNest news and offers. You will still get
                messages about any orders you place.
              </span>
            </p>
            <Button asChild variant="outline">
              <Link to="/">Back to the shop</Link>
            </Button>
          </div>
        ) : useToken ? (
          <div className="space-y-4">
            <p className="text-foreground/80">Click below to stop receiving DreamNest news and offers by email.</p>
            <Button onClick={confirmToken} disabled={saving}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Unsubscribing...</> : "Unsubscribe me"}
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-foreground/80">Enter your email to stop receiving our news and offers.</p>
            <div className="space-y-2">
              <Label htmlFor="unsubscribe-email">Email</Label>
              <Input id="unsubscribe-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Unsubscribing...</> : "Unsubscribe"}
            </Button>
          </form>
        )}
      </section>
    </PublicLayout>
  );
}
