import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** A question with one answer that is saved. It stays open when saving fails. With `mails`, the customer gets an email unless that is ticked off. */
export function Ask({ title, detail, button, destructive, disabled, mails, children, onSave, onClose }: {
  title: string; detail: ReactNode; button: string; destructive?: boolean; disabled?: boolean; mails?: boolean; children?: ReactNode | ((email: boolean) => ReactNode);
  onSave: (email: boolean) => Promise<void>; onClose: () => void;
}) {
  const [email, setEmail] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave(!!mails && email);
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!disabled && !saving) void save(); }}>
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{detail}</DialogDescription></DialogHeader>
          {typeof children === "function" ? children(!!mails && email) : children}
          {mails && (
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={email} onCheckedChange={(on) => setEmail(on === true)} /> Email the customer about it</label>
          )}
          {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">Not saved. {error}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Close</Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={saving || disabled}>{saving ? "Saving…" : button}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
