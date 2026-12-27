import { useMemo, useRef, useState } from "react";
import type Konva from "konva";
import { ArrowLeft, CalendarCheck, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { dayLabel, kigaliToday } from "@/components/admin/calendar/agenda";
import { toast } from "@/hooks/use-toast";
import { useProductActivity, useStudioPostActions, useStudioPostList, type PostChanges } from "@/hooks/useStudioPosts";
import { useStudioProducts, type StudioProduct } from "@/hooks/useStudioProducts";
import { type StudioLanguage, useStudioLanguage } from "@/lib/studioLanguage";
import { type AnnouncementDraft, emptyAnnouncement, type LuxuryLook } from "./announcementDraft";
import { AnnouncementPoster } from "./AnnouncementPoster";
import type { PosterStatus } from "./AllSizes";
import { DraftPoster } from "./DraftPoster";
import { posterThumbnail } from "./exportPoster";
import { planFields, planMoment } from "./postDates";
import type { PosterDraft } from "./posterDraft";
import { draftForIdea, postIdeas, type PostIdea } from "./postIdeas";
import { contentOf } from "./savedDraft";
import { announcementTemplate, announcementText } from "./templates/announcementRenderers";
import { FORMATS } from "./templates/brandTokens";
import { type ShopContact, useShopContact, withShopContact } from "./useShopContact";
import { nextWeek, weekSlots } from "./weekPlan";

const COUNTS = [3, 5, 7];
const LOOKS: LuxuryLook[] = ["emerald_silk", "espresso_frame"];
const PREVIEW = 160;

interface PlannedPost {
  key: string;
  day: string;
  time: string;
  style: LuxuryLook;
  /** A product post, or else the announcement for a special day. */
  idea: PostIdea | null;
  special: string | null;
}

interface Props {
  onBack: () => void;
  onDone: () => void;
}

/** Proposes the posts for the coming week and puts them on the Calendar together. */
export function PlanWeek(props: Props) {
  const { data: products } = useStudioProducts();
  const { data: activity, isError } = useProductActivity();
  const planned = useStudioPostList("planned");
  if (isError || planned.isError)
    return <p role="alert" className="text-sm text-destructive">The ideas could not be loaded. Refresh the page to try again.</p>;
  if (!products || !activity || !planned.data) return <p className="py-6 text-sm text-muted-foreground">Choosing products…</p>;
  const ideas = postIdeas(products.filter((p) => p.images?.length), activity, { max: Infinity, fill: true });
  const taken = planned.data.pages.flat().map((post) => planFields(post.planned_for).day);
  return <WeekForm {...props} ideas={ideas} taken={taken} />;
}

function WeekForm({ ideas, taken, onBack, onDone }: Props & { ideas: PostIdea[]; taken: string[] }) {
  const today = kigaliToday();
  const { language } = useStudioLanguage();
  const contact = useShopContact();
  const { addAll } = useStudioPostActions();
  const stages = useRef<Record<string, Konva.Stage | null>>({});
  const [ready, setReady] = useState<Record<string, PosterStatus>>({});

  const propose = (count: number): PlannedPost[] => {
    const left = [...ideas];
    return weekSlots(today, count, taken)
      .map(({ day, special }, i) => ({
        // Wishes go out in the morning, products when people are home from work.
        key: `${count}-${day}`, day, special, time: special ? "09:00" : "18:00", style: LOOKS[i % 2], idea: special ? null : left.shift() ?? null,
      }))
      .filter((post) => post.special || post.idea);
  };
  const [count, setCount] = useState(COUNTS[0]);
  const [posts, setPosts] = useState(() => propose(COUNTS[0]));
  const patch = (key: string, changes: Partial<PlannedPost>) =>
    setPosts((prev) => prev.map((post) => (post.key === key ? { ...post, ...changes } : post)));

  // "Another product" walks through all ideas that no other post of this week uses.
  const nextIdea = (post: PlannedPost) => {
    const used = posts.map((p) => p.idea?.product.id);
    const from = ideas.findIndex((idea) => idea.product.id === post.idea?.product.id) + 1;
    return [...ideas.slice(from), ...ideas.slice(0, from)].find((idea) => !used.includes(idea.product.id));
  };

  const loading = posts.some((post) => (ready[post.key] ?? "loading") === "loading");
  // For a special day: a product that is not in this week's posts.
  const photo = ideas[ideas.length - 1]?.product.images?.[0] ?? null;

  const save = () => {
    const rows = posts.map((post): PostChanges => {
      const draft = draftOf(post, contact, photo, language);
      const stage = stages.current[post.key];
      return {
        ...(post.idea
          ? { asset_type: "product_card", product_id: post.idea.product.id, title: post.idea.product.name }
          : { asset_type: "announcement", product_id: null, title: announcementTemplate(post.special!).title }),
        style_variant: post.style,
        platform_format: draft.format,
        config: contentOf(draft),
        thumbnail: stage ? posterThumbnail(stage) : null,
        status: "planned",
        planned_for: planMoment(post.day, post.time).toISOString(),
      };
    });
    addAll.mutate(rows, {
      onSuccess: () => {
        toast({ title: `${rows.length} ${rows.length === 1 ? "post" : "posts"} planned`, description: "They are on the Calendar, with a reminder for the team." });
        onDone();
      },
      onError: () => toast({ title: "The week could not be saved", description: "Check the internet and try again.", variant: "destructive" }),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <h2 className="text-base font-semibold">Plan my week</h2>
        <div role="group" aria-label="How many posts" className="flex items-center gap-2 sm:ml-auto">
          {COUNTS.map((n) => (
            <Button key={n} size="sm" variant={count === n ? "default" : "outline"} aria-pressed={count === n} onClick={() => {
              setCount(n);
              setPosts(propose(n));
            }}>
              {n} posts
            </Button>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Change what you like, then put them on the Calendar. You can still edit each post in My posts, and the team gets a reminder
        when it is time. The Studio does not post by itself.
      </p>
      {posts.length < count && (
        <p className="rounded-md bg-amber-100 p-2 text-sm text-amber-950">
          {posts.length ? `Only ${posts.length} this time.` : "Nothing to propose."} Days that already have a post, the week of mourning in April and products
          that are planned, out of stock or posted in the last 14 days are left out.
        </p>
      )}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {posts.map((post) => {
          const other = post.idea && nextIdea(post);
          const title = post.idea ? post.idea.product.name : announcementTemplate(post.special!).title;
          return (
            <li key={post.key}>
              <Card className="flex h-full gap-3 p-3">
                <div className="shrink-0 self-start overflow-hidden rounded-md" style={{ width: PREVIEW, height: PREVIEW }}>
                  <PosterPreview post={post} contact={contact} photo={photo} language={language}
                    stageRef={(stage) => {
                      stages.current[post.key] = stage;
                    }}
                    onStatus={(status) => setReady((prev) => ({ ...prev, [post.key]: status }))} />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-start gap-1">
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-medium leading-snug">{title}</div>
                      <div className="text-xs text-muted-foreground">{post.idea?.reason ?? "Special day"}</div>
                    </div>
                    <Button variant="ghost" size="icon" className="-mr-1 -mt-1 h-8 w-8 shrink-0" aria-label={`Remove ${title}`}
                      onClick={() => setPosts((prev) => prev.filter((p) => p.key !== post.key))}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  <Select value={post.day} onValueChange={(day) => patch(post.key, { day })}>
                    <SelectTrigger className="h-9" aria-label={`Day for ${title}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {nextWeek(today).map((day) => <SelectItem key={day} value={day}>{dayLabel(day, today)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Input type="time" className="h-9" aria-label={`Time for ${title}`} value={post.time} required
                    onChange={(e) => e.target.value && patch(post.key, { time: e.target.value })} />
                  {other && (
                    <Button variant="link" size="sm" className="h-auto justify-start p-0 text-xs" onClick={() => patch(post.key, { idea: other })}>
                      <RefreshCw className="h-3 w-3" /> Another product
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {posts.length > 0 && (
        <Button className="h-11 w-full sm:w-auto" disabled={loading || addAll.isPending} onClick={save}>
          <CalendarCheck className="h-4 w-4" /> Put {posts.length === 1 ? "it" : `all ${posts.length}`} on the Calendar
        </Button>
      )}
    </div>
  );
}

function draftOf(post: PlannedPost, contact: ShopContact, photoUrl: string | null, language: StudioLanguage): PosterDraft | AnnouncementDraft {
  if (!post.idea) return emptyAnnouncement({ templateKey: post.special!, style: post.style, photoUrl });
  const draft = draftForIdea(post.idea);
  return { ...draft, language, style: post.style, overlays: withShopContact(draft.overlays, contact) };
}

function PosterPreview({ post, contact, photo, language, stageRef, onStatus }: {
  post: PlannedPost;
  contact: ShopContact;
  photo: string | null;
  language: StudioLanguage;
  stageRef: (stage: Konva.Stage | null) => void;
  onStatus: (status: PosterStatus) => void;
}) {
  const draft = useMemo(() => draftOf(post, contact, photo, language), [post, contact, photo, language]);
  const scale = PREVIEW / FORMATS[draft.format].w;
  if ("templateKey" in draft) return <AnnouncementPoster ref={stageRef} draft={draft} contact={contact} scale={scale} onStatus={onStatus} />;
  return <DraftPoster ref={stageRef} draft={draft} product={post.idea!.product} scale={scale} onStatus={onStatus} />;
}
