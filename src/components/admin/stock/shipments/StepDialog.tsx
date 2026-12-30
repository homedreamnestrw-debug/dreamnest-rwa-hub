import { useState } from "react";
import { subDays } from "date-fns";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { setStep, stepDay, STEPS, useRefreshShipments, type Shipment, type StepKey } from "@/lib/shipments";
import { ChipButton } from "../ChipButton";

/** The day a status was reached. */
export function StepDialog({ shipment, step, onClose }: { shipment: Shipment; step: StepKey; onClose: () => void }) {
  const refresh = useRefreshShipments();
  const today = kigaliToday();
  const yesterday = kigaliToday(subDays(new Date(), 1));
  const marked = stepDay(shipment, step);
  const [day, setDay] = useState(marked ?? today);
  const [other, setOther] = useState(!!marked && ![today, yesterday].includes(marked));
  const [saving, setSaving] = useState(false);
  const label = STEPS.find((s) => s.key === step)!.label;

  const save = async (value: string | null) => {
    setSaving(true);
    const { error } = await setStep(shipment.id, step, value);
    await refresh();
    setSaving(false);
    if (error) return void toast({ title: "Status not saved", description: error, variant: "destructive" });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{shipment.shipment_number}. On which day?</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <ChipButton on={!other && day === today} onClick={() => { setOther(false); setDay(today); }}>Today</ChipButton>
          <ChipButton on={!other && day === yesterday} onClick={() => { setOther(false); setDay(yesterday); }}>Yesterday</ChipButton>
          <ChipButton on={other} onClick={() => setOther(true)}>Other day</ChipButton>
          {other && <Input type="date" aria-label="Day" max={today} value={day} onChange={(e) => setDay(e.target.value)} className="h-9 w-40" />}
        </div>
        <Button className="h-11" disabled={saving || !day || day > today} onClick={() => save(day)}>{saving ? "Saving..." : marked ? "Save the day" : `Mark as ${label.toLowerCase()}`}</Button>
        {marked && <Button variant="outline" disabled={saving} onClick={() => save(null)}>Not {label.toLowerCase()} yet, take the mark off</Button>}
      </DialogContent>
    </Dialog>
  );
}
