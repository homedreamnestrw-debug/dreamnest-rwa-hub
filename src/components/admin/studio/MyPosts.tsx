import { useMemo, useState } from "react";
import { CalendarDays, MoreVertical } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import {
  usePostResults, useProductActivity, useStudioPostActions, useStudioPostList,
  type PostChanges, type PostResult, type PostStatus, type StudioPost,
} from "@/hooks/useStudioPosts";
import { useStudioProducts } from "@/hooks/useStudioProducts";
import { cn } from "@/lib/utils";
import { dayAndTime } from "./postDates";
import { PlanWeek } from "./PlanWeek";
import { PlanDialog, PostedDialog } from "./PostDialogs";
import { postIdeas, type PostIdea } from "./postIdeas";
import { isLate, PostStatusBadge, postWhen } from "./PostStatusBadge";

const FILTERS: { key: PostStatus | "all"; label: string; empty: string }[] = [
  { key: "all", label: "All", empty: "Nothing here yet. Every picture you share or download from “Make a post” is kept here." },
  { key: "draft", label: "Drafts", empty: "No drafts." },
  { key: "planned", label: "Planned", empty: "Nothing planned. Open a draft and choose “Plan it”." },
  { key: "posted", label: "Posted", empty: "Nothing marked as posted yet." },
];

interface Props {
  /** Opens the post itself, or a copy of it when it was already posted. */
  onOpen: (post: StudioPost) => void;
  onMake: (idea: PostIdea) => void;
}

export function MyPosts({ onOpen, onMake }: Props) {
  const [filter, setFilter] = useState<PostStatus | "all">("all");
  const [planning, setPlanning] = useState(false);
  const list = useStudioPostList(filter);
  const { save, remove } = useStudioPostActions();
  const [asking, setAsking] = useState<{ what: "plan" | "posted" | "delete"; post: StudioPost } | null>(null);
  const posts = list.data?.pages.flat() ?? [];

  const failed = () => toast({ title: "That did not work", description: "Check the internet and try again.", variant: "destructive" });
  const change = (post: StudioPost, changes: PostChanges, done: string) =>
    save.mutate({ id: post.id, changes }, {
      onSuccess: () => {
        setAsking(null);
        toast({ title: done });
      },
      onError: failed,
    });
  const closed = (open: boolean) => !open && setAsking(null);

  if (planning)
    return (
      <PlanWeek onBack={() => setPlanning(false)} onDone={() => {
        setFilter("planned");
        setPlanning(false);
      }} />
    );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr]">
      <Ideas onMake={onMake} />

      <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button key={f.key} size="sm" variant={filter === f.key ? "default" : "outline"} aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}>
              {f.label}
            </Button>
          ))}
          <Button size="sm" variant="outline" className="sm:ml-auto" onClick={() => setPlanning(true)}>
            <CalendarDays className="h-4 w-4" /> Plan my week
          </Button>
        </div>
        {list.isError && <p role="alert" className="text-sm text-destructive">Your posts could not be loaded. Refresh the page to try again.</p>}
        {list.isLoading && <p className="py-6 text-sm text-muted-foreground">Loading your posts…</p>}
        {list.isSuccess && !posts.length && (
          <p className="py-6 text-sm text-muted-foreground">{FILTERS.find((f) => f.key === filter)!.empty}</p>
        )}
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {posts.map((post) => (
            <li key={post.id}>
              <PostCard post={post} onOpen={() => onOpen(post)} onAsk={(what) => setAsking({ what, post })}
                onDraft={() => change(post, { status: "draft", planned_for: null }, "Moved to drafts")} />
            </li>
          ))}
        </ul>
        {list.hasNextPage && (
          <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Show more</Button>
        )}
      </div>

      <Results />

      <PostedDialog open={asking?.what === "posted"} onOpenChange={closed} busy={save.isPending}
        onPosted={(posted_on) => change(asking!.post, { status: "posted", posted_on }, "Marked as posted")} />
      <PlanDialog open={asking?.what === "plan"} onOpenChange={closed} busy={save.isPending}
        plannedFor={asking?.post.planned_for ?? null}
        onPlan={(planned_for) => change(asking!.post, { status: "planned", planned_for }, `Planned for ${dayAndTime(planned_for)}`)} />
      <AlertDialog open={asking?.what === "delete"} onOpenChange={closed}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this post?</AlertDialogTitle>
            <AlertDialogDescription>
              {asking?.post.title ?? "It"} is removed from My posts and from the Calendar. What you already put on Instagram or
              WhatsApp stays there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => remove.mutate(asking!.post.id, { onSuccess: () => toast({ title: "Post deleted" }), onError: failed })}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PostCard({ post, onOpen, onAsk, onDraft }: {
  post: StudioPost;
  onOpen: () => void;
  onAsk: (what: "plan" | "posted" | "delete") => void;
  onDraft: () => void;
}) {
  const title = post.title ?? "Post";
  const action = post.status === "posted" ? "Use again" : "Open";
  return (
    <Card className="flex h-full flex-col gap-2 p-2">
      <button type="button" onClick={onOpen} aria-label={`${action}: ${title}`} className="relative block aspect-square w-full overflow-hidden rounded-md bg-muted">
        {post.thumbnail && <img src={post.thumbnail} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" />}
      </button>
      <div className="min-w-0 flex-1 px-1">
        <div className="break-words text-sm font-medium leading-snug">{title}</div>
        <div className={cn("text-xs text-muted-foreground", isLate(post) && "font-medium text-destructive")}>{postWhen(post)}</div>
      </div>
      <div className="flex items-center gap-1 pl-1">
        <PostStatusBadge status={post.status} />
        <Button variant="link" size="sm" className="ml-auto h-9 px-1 underline" onClick={onOpen}>{action}</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-9 w-7" aria-label={`More for ${title}`}>
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {post.status !== "posted" && <DropdownMenuItem onSelect={() => onAsk("posted")}>I posted it</DropdownMenuItem>}
            {post.status !== "posted" && (
              <DropdownMenuItem onSelect={() => onAsk("plan")}>{post.status === "planned" ? "Change time" : "Plan it"}</DropdownMenuItem>
            )}
            {post.status !== "draft" && (
              <DropdownMenuItem onSelect={onDraft}>{post.status === "planned" ? "Take off the plan" : "Not posted after all"}</DropdownMenuItem>
            )}
            <DropdownMenuItem className="text-destructive" onSelect={() => onAsk("delete")}>Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Card>
  );
}

function Ideas({ onMake }: { onMake: (idea: PostIdea) => void }) {
  const { data: products } = useStudioProducts();
  const { data: activity } = useProductActivity();
  const ideas = useMemo(() => (products && activity ? postIdeas(products, activity) : []), [products, activity]);
  if (!ideas.length) return null;
  return (
    <Card className="min-w-0 lg:col-start-2 lg:row-start-1">
      <CardContent className="p-4">
        <h2 className="text-base font-semibold">Good to post next</h2>
        <ul className="divide-y">
          {ideas.map((idea, i) => (
            // A phone shows the best two, so that the posts stay near the top.
            <li key={idea.product.id} className={cn("flex items-center gap-3 py-3 last:pb-0", i > 1 && "hidden lg:flex")}>
              {idea.product.imageUrl && <img src={idea.product.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" />}
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">{idea.product.name}</div>
                <div className="text-xs text-muted-foreground">{idea.reason}</div>
              </div>
              <Button variant="link" size="sm" className="px-1 underline" aria-label={`Make a post for ${idea.product.name}`} onClick={() => onMake(idea)}>
                Make
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Results() {
  const { isAdmin } = useAuth();
  const { data: results } = usePostResults(isAdmin);
  if (!results?.length) return null;
  return (
    <Card className="min-w-0 lg:col-start-2 lg:row-start-2">
      <CardContent className="space-y-2 p-4">
        <h2 className="text-base font-semibold">After posting</h2>
        <ul className="space-y-2 text-sm">
          {results.map((r) => (
            <li key={r.post_id}>
              <span className="font-medium">{r.title}:</span> <span className="text-muted-foreground">{soldText(r)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Shop and online sales together. A post is never the only reason for a sale.</p>
      </CardContent>
    </Card>
  );
}

const WEEK = 7 * 86_400_000;

function soldText({ sold_before, sold_after, posted_at }: PostResult & { posted_at: string | null }) {
  const weekOver = !!posted_at && Date.now() - new Date(posted_at).getTime() >= WEEK;
  return weekOver
    ? `${sold_after} sold in the 7 days after the post, ${sold_before} in the 7 days before.`
    : `${sold_after} sold so far since the post, ${sold_before} in the 7 days before.`;
}
