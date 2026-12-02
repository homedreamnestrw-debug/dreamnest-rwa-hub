import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { canRestoreStock, cancellationReasonError, shouldRestoreStock, stockWasDeducted, type CancellationStockOrder } from "@/lib/cancellation";
import { sendCancellationEmail } from "@/lib/cancellationEmail";

export type CancellationTarget = {
  orderId?: string | null;
  invoiceId?: string | null;
  reference: string;
  order?: CancellationStockOrder | null;
};

type CancellationResult = {
  stockRestored?: boolean;
  restoredItems?: number;
};

interface Props {
  target: CancellationTarget | null;
  onOpenChange: (open: boolean) => void;
  onCancelled: (result: CancellationResult, emailSent: boolean) => void;
}

export function CancellationDialog({ target, onOpenChange, onCancelled }: Props) {
  const [reason, setReason] = useState("");
  const [restoreStock, setRestoreStock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = !!target;
  const stockDeducted = stockWasDeducted(target?.order);
  const restorable = canRestoreStock(target?.order);

  useEffect(() => {
    if (!target) return;
    setReason("");
    setRestoreStock(canRestoreStock(target.order));
    setError(null);
  }, [target]);

  const confirmCancellation = async () => {
    if (!target) return;
    const reasonError = cancellationReasonError(reason);
    if (reasonError) {
      setError(reasonError);
      return;
    }

    setSaving(true);
    setError(null);
    let result: CancellationResult = {};
    let rpcError: { message: string } | null = null;

    if (target.orderId) {
      const response = await supabase.rpc("cancel_order", {
        p_order_id: target.orderId,
        p_reason: reason.trim(),
        p_restore_stock: shouldRestoreStock(target.order, restoreStock),
      });
      result = (response.data || {}) as CancellationResult;
      rpcError = response.error;
    } else if (target.invoiceId) {
      const response = await supabase.rpc("cancel_invoice", {
        p_invoice_id: target.invoiceId,
        p_reason: reason.trim(),
        p_restore_stock: false,
      });
      result = (response.data || {}) as CancellationResult;
      rpcError = response.error;
    }

    if (rpcError) {
      setSaving(false);
      setError(rpcError.message);
      return;
    }

    let emailSent = false;
    let emailError: string | null = null;
    try {
      emailSent = await sendCancellationEmail({ orderId: target.orderId, invoiceId: target.invoiceId });
    } catch (e) {
      emailError = e instanceof Error ? e.message : "Email request failed";
    }

    setSaving(false);
    onOpenChange(false);
    onCancelled(result, emailSent);

    if (emailSent) {
      toast({
        title: "Cancellation completed",
        description: result.stockRestored
          ? "Stock returned to the branch and the manager was emailed."
          : "Linked statuses updated and the manager was emailed.",
      });
    } else {
      console.error("Cancellation email failed:", emailError || "Unknown email response");
      toast({
        title: "Cancelled, but email not sent",
        description: "The cancellation was saved, but no manager alert was delivered. Check the Zoho email settings.",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">Cancel {target?.reference}</DialogTitle>
          <DialogDescription className="text-left">
            The document remains previewable and downloadable. This action synchronizes the linked order and receipts.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cancellation-reason">Cancellation reason <span className="text-destructive">*</span></Label>
            <Textarea
              id="cancellation-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Customer returned item, wrong variant selected, duplicate sale..."
              rows={4}
              maxLength={500}
              disabled={saving}
              autoFocus
            />
            <p className="text-right text-xs text-muted-foreground">{reason.length}/500</p>
          </div>

          {target?.order && (
            <div className="flex items-start justify-between gap-4 rounded-lg border bg-muted/30 p-3">
              <div className="flex items-start gap-2">
                <PackageCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <Label htmlFor="restore-stock" className={!restorable ? "text-muted-foreground" : undefined}>Return items to inventory</Label>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {!stockDeducted
                      ? "No stock was deducted for this unapproved online order."
                      : target.order?.stock_reverted
                        ? "Stock has already been returned for this order."
                        : "Adds the sold quantities back to the fulfilling branch and records a return movement."}
                  </p>
                </div>
              </div>
              <Switch
                id="restore-stock"
                checked={restoreStock && restorable}
                onCheckedChange={setRestoreStock}
                disabled={!restorable || saving}
              />
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:space-x-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Keep {target?.orderId ? "order" : "document"}</Button>
          <Button variant="destructive" onClick={confirmCancellation} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {saving ? "Cancelling..." : "Confirm cancellation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
