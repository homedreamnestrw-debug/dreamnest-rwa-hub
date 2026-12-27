import { useState } from "react";
import { CalendarClock, Check, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useStudioPost, type PostChanges } from "@/hooks/useStudioPosts";
import { dayAndTime } from "./postDates";
import { PlanDialog, PostedDialog } from "./PostDialogs";
import { PostStatusBadge, postWhen } from "./PostStatusBadge";

interface Props {
  postId: string | null;
  /** The poster differs from what is saved. */
  changed: boolean;
  /** The picture was just shared or downloaded. */
  shared: boolean;
  /** Saves the poster as it is now, together with the given changes. */
  onSave: (changes?: PostChanges) => Promise<unknown>;
}

/** Saves the open poster in My posts, plans it, or marks it as posted. */
export function PostPanel({ postId, changed, shared, onSave }: Props) {
  const { data: post } = useStudioPost(postId);
  const [asking, setAsking] = useState<"plan" | "posted" | null>(null);
  const [busy, setBusy] = useState(false);
  const status = post?.status;

  const save = async (done: string, changes?: PostChanges) => {
    setBusy(true);
    try {
      await onSave(changes);
      setAsking(null);
      toast({ title: done });
    } catch {
      toast({ title: "It could not be saved", description: "Check the internet and try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="My posts" className="space-y-2 border-t pt-4">
      <div className="flex items-center gap-2 text-sm">
        {status && <PostStatusBadge status={status} />}
        <span className="min-w-0 text-muted-foreground">
          {!post ? "Not saved in My posts yet" : changed ? "Has changes that are not saved" : status === "draft" ? "Saved in My posts" : postWhen(post)}
        </span>
      </div>
      {shared && status && status !== "posted" && <p className="text-sm font-medium">Did you post it?</p>}
      {status !== "posted" && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant={shared ? "default" : "outline"} disabled={busy} onClick={() => setAsking("posted")}>
            <Check className="h-4 w-4" /> I posted it
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setAsking("plan")}>
            <CalendarClock className="h-4 w-4" /> {status === "planned" ? "Change time" : "Plan it"}
          </Button>
        </div>
      )}
      <Button variant="outline" className="w-full" disabled={busy || (!!post && !changed)} onClick={() => save("Saved in My posts")}>
        <Save className="h-4 w-4" /> {post ? "Save changes" : "Save for later"}
      </Button>
      <PostedDialog open={asking === "posted"} onOpenChange={(open) => setAsking(open ? "posted" : null)} busy={busy}
        onPosted={(posted_on) => save("Marked as posted", { status: "posted", posted_on })} />
      <PlanDialog open={asking === "plan"} onOpenChange={(open) => setAsking(open ? "plan" : null)} busy={busy}
        plannedFor={post?.planned_for ?? null}
        onPlan={(planned_for) => save(`Planned for ${dayAndTime(planned_for)}`, { status: "planned", planned_for })} />
    </section>
  );
}
