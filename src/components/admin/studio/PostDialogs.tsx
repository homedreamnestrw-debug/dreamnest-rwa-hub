import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dayAndTime, planFields, planMoment } from "./postDates";

const PLACES = ["Instagram", "WhatsApp", "Facebook", "TikTok"];

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
}

/** Asks where a post was put. */
export function PostedDialog({ open, onOpenChange, busy, onPosted }: DialogProps & { onPosted: (places: string[]) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <PostedForm busy={busy} onPosted={onPosted} />
      </DialogContent>
    </Dialog>
  );
}

function PostedForm({ busy, onPosted }: { busy: boolean; onPosted: (places: string[]) => void }) {
  const [places, setPlaces] = useState<string[]>([]);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Where did you post it?</DialogTitle>
        <DialogDescription>Choose one or more.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-2">
        {PLACES.map((place) => {
          const chosen = places.includes(place);
          return (
            <Button key={place} variant={chosen ? "default" : "outline"} aria-pressed={chosen} className="h-11"
              onClick={() => setPlaces(chosen ? places.filter((p) => p !== place) : [...places, place])}>
              {place}
            </Button>
          );
        })}
      </div>
      <DialogFooter>
        <Button disabled={busy || !places.length} onClick={() => onPosted(places)}>Mark as posted</Button>
      </DialogFooter>
    </>
  );
}

/** Asks when a post should go out. */
export function PlanDialog({ open, onOpenChange, busy, plannedFor, onPlan }: DialogProps & {
  plannedFor: string | null;
  onPlan: (at: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <PlanForm busy={busy} plannedFor={plannedFor} onPlan={onPlan} />
      </DialogContent>
    </Dialog>
  );
}

function PlanForm({ busy, plannedFor, onPlan }: { busy: boolean; plannedFor: string | null; onPlan: (at: string) => void }) {
  const [{ day, time }, setFields] = useState(() => planFields(plannedFor));
  const at = day && time ? planMoment(day, time) : null;
  const passed = !!at && at.getTime() <= Date.now();
  return (
    <>
      <DialogHeader>
        <DialogTitle>When will you post it?</DialogTitle>
        <DialogDescription>
          It goes on the Calendar and the team gets a reminder at that time. The Studio does not post by itself.
        </DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="plan-day">Day</Label>
          <Input id="plan-day" type="date" value={day} onChange={(e) => setFields({ day: e.target.value, time })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="plan-time">Time</Label>
          <Input id="plan-time" type="time" value={time} onChange={(e) => setFields({ day, time: e.target.value })} />
        </div>
      </div>
      {passed && <p role="alert" className="text-sm text-destructive">This time has already passed.</p>}
      <DialogFooter>
        <Button disabled={busy || !at || passed} onClick={() => onPlan(at!.toISOString())}>
          {at && !passed ? `Plan for ${dayAndTime(at.toISOString())}` : "Plan"}
        </Button>
      </DialogFooter>
    </>
  );
}
