import type { PostStatus, StudioPost } from "@/hooks/useStudioPosts";
import { cn } from "@/lib/utils";
import { dayAndTime, shortDay } from "./postDates";

const STATUS: Record<PostStatus, { label: string; look: string }> = {
  draft: { label: "Draft", look: "bg-amber-100 text-amber-950" },
  planned: { label: "Planned", look: "bg-sky-100 text-sky-950" },
  posted: { label: "Posted", look: "bg-emerald-100 text-emerald-950" },
};

export const PostStatusBadge = ({ status }: { status: PostStatus }) => (
  <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold", STATUS[status].look)}>
    {STATUS[status].label}
  </span>
);

type Dated = Pick<StudioPost, "status" | "planned_for" | "posted_at" | "posted_on" | "updated_at">;

/** Its time has passed and nobody has said that it was posted. */
export const isLate = (post: Pick<StudioPost, "status" | "planned_for">) =>
  post.status === "planned" && !!post.planned_for && new Date(post.planned_for).getTime() < Date.now();

/** When it was changed, will go out or went out. */
export function postWhen(post: Dated): string {
  if (post.status === "planned" && post.planned_for)
    return `${dayAndTime(post.planned_for)}${isLate(post) ? ", not posted yet" : ""}`;
  if (post.status === "posted" && post.posted_at) return [shortDay(post.posted_at), ...post.posted_on].join(", ");
  return `Changed ${shortDay(post.updated_at)}`;
}
