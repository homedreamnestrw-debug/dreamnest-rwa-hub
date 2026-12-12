import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Newsletter on/off switch for the signed-in customer. */
export function NewsletterPreference({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const { data: subscribed, isLoading } = useQuery({
    queryKey: ["my-newsletter-status"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_newsletter_status");
      if (error) throw error;
      return !!data;
    },
    enabled: !!email,
  });

  const toggle = async (on: boolean) => {
    setSaving(true);
    let failed = false;
    if (on) {
      const { error } = await supabase.from("newsletter_subscribers").insert({ email });
      failed = !!error && error.code !== "23505"; // already subscribed is fine
    } else {
      const { error } = await supabase.rpc("unsubscribe_newsletter", { p_email: email });
      failed = !!error;
    }
    setSaving(false);
    if (failed) {
      toast.error("Could not update your email preference. Please try again.");
      return;
    }
    queryClient.setQueryData(["my-newsletter-status"], on);
    toast.success(on ? "You're subscribed to news and offers" : "You've unsubscribed from news and offers");
  };

  if (!email) return null;

  return (
    <Card>
      <CardContent className="p-6 flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="newsletter-pref" className="font-medium">Email me news and offers</Label>
          <p className="text-sm text-muted-foreground">New arrivals, promotions and styling tips. Order updates are always sent.</p>
        </div>
        {isLoading || saving ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <Switch id="newsletter-pref" checked={!!subscribed} onCheckedChange={toggle} />
        )}
      </CardContent>
    </Card>
  );
}

/** Lets a customer permanently delete their account. */
export function DeleteAccountCard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    const { error } = await supabase.rpc("delete_my_account");
    if (error) {
      setDeleting(false);
      toast.error(error.message || "Could not delete your account. Please contact us.");
      return;
    }
    await supabase.auth.signOut().catch(() => {});
    queryClient.clear();
    setDeleting(false);
    setOpen(false);
    toast.success("Your account has been deleted");
    navigate("/", { replace: true });
  };

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="font-serif text-xl">Delete account</CardTitle>
        <CardDescription>
          Permanently delete your account, saved details, wishlist, reviews and loyalty points. Records of past orders
          are kept for tax purposes but are no longer linked to you.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" className="text-destructive" onClick={() => setOpen(true)}>
          <Trash2 className="mr-2 h-4 w-4" /> Delete my account
        </Button>
      </CardContent>

      <AlertDialog
        open={open}
        onOpenChange={(o) => {
          if (deleting) return;
          setOpen(o);
          setConfirmText("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. You will be signed out and your loyalty points will be lost. Type DELETE to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DELETE"
            aria-label="Type DELETE to confirm"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={confirmText.trim().toUpperCase() !== "DELETE" || deleting}
              onClick={handleDelete}
            >
              {deleting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Deleting...</> : "Delete account"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
