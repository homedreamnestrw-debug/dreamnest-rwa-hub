import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { ProductActivity } from "@/components/admin/studio/postIdeas";

export type PostStatus = "draft" | "planned" | "posted";

export interface StudioPost {
  id: string;
  asset_type: "product_card" | "announcement";
  title: string | null;
  status: PostStatus;
  product_id: string | null;
  /** The PosterDraft or AnnouncementDraft it was made from. */
  config: Record<string, unknown>;
  thumbnail: string | null;
  planned_for: string | null;
  posted_at: string | null;
  posted_on: string[];
  updated_at: string;
}

export type PostChanges = Partial<
  Omit<StudioPost, "id" | "updated_at"> & {
    caption: string;
    template_key: string;
    style_variant: string;
    platform_format: string;
  }
>;

export interface PostResult {
  post_id: string;
  sold_before: number;
  sold_after: number;
}

const PAGE = 24;
const COLUMNS = "id, asset_type, title, status, product_id, config, thumbnail, planned_for, posted_at, posted_on, updated_at";

// The generated types don't know the "My posts" columns yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const assets = () => (supabase.from as any)("creative_assets");

/** False until the database update for My posts has been run; undefined while asking. */
export function useMyPostsReady(): boolean | undefined {
  return useQuery({
    queryKey: ["studio-posts-ready"],
    staleTime: Infinity,
    queryFn: async () => {
      const { error } = await assets().select("status").limit(1);
      if (error && !["42703", "PGRST204"].includes(error.code)) throw error;
      return !error;
    },
  }).data;
}

export const fetchPost = async (id: string): Promise<StudioPost | null> => {
  const { data, error } = await assets().select(COLUMNS).eq("id", id).not("status", "is", null).maybeSingle();
  if (error) throw error;
  return data;
};

/** The saved post that is open in the Studio; null when someone deleted it. */
export const useStudioPost = (id: string | null) =>
  useQuery({ queryKey: ["studio-posts", "one", id], queryFn: () => fetchPost(id!), enabled: !!id });

/** Saved posts, the next planned one first and otherwise the newest first. */
export const useStudioPostList = (status: PostStatus | "all") =>
  useInfiniteQuery({
    queryKey: ["studio-posts", "list", status],
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<StudioPost[]> => {
      const rows = assets().select(COLUMNS);
      const chosen = status === "all" ? rows.not("status", "is", null) : rows.eq("status", status);
      const ordered =
        status === "planned" ? chosen.order("planned_for")
        : status === "posted" ? chosen.order("posted_at", { ascending: false })
        : chosen.order("updated_at", { ascending: false });
      const { data, error } = await ordered.order("id").range(pageParam, pageParam + PAGE - 1);
      if (error) throw error;
      return data;
    },
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
  });

export const useProductActivity = () =>
  useQuery({
    queryKey: ["studio-posts", "activity"],
    queryFn: async (): Promise<ProductActivity[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)("studio_product_activity");
      if (error) throw error;
      return data;
    },
  });

/** Pieces sold in the week before and after the latest posts. Admins only. */
export const usePostResults = (enabled: boolean) =>
  useQuery({
    queryKey: ["studio-posts", "results"],
    enabled,
    queryFn: async (): Promise<(PostResult & Pick<StudioPost, "title" | "posted_at">)[]> => {
      const { data: posts, error } = await assets()
        .select("id, title, posted_at")
        .eq("status", "posted")
        .not("product_id", "is", null)
        .order("posted_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      if (!posts.length) return [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const results = await (supabase.rpc as any)("studio_post_results", { p_ids: posts.map((p: StudioPost) => p.id) });
      if (results.error) throw results.error;
      return posts.flatMap((post: StudioPost) => {
        const result = results.data.find((r: PostResult) => r.post_id === post.id);
        return result ? [{ ...result, title: post.title, posted_at: post.posted_at }] : [];
      });
    },
  });

export function useStudioPostActions() {
  const { user } = useAuth();
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["studio-posts"] });
    void client.invalidateQueries({ queryKey: ["admin-calendar"] });
  };

  /** Changes the post, or makes a new one when there is none (any more). Gives back its id. */
  const save = useMutation({
    mutationFn: async ({ id, changes }: { id: string | null; changes: PostChanges }): Promise<string> => {
      if (id) {
        const { data, error } = await assets().update(changes).eq("id", id).select("id");
        if (error) throw error;
        if (data.length) return id;
      }
      const { data, error } = await assets()
        .insert({ created_by: user?.id ?? null, status: "draft", ...changes })
        .select("id")
        .single();
      if (error) throw error;
      return data.id;
    },
    onSuccess: refresh,
  });

  /** New posts, all of them or none. */
  const addAll = useMutation({
    mutationFn: async (posts: PostChanges[]) => {
      const { error } = await assets().insert(posts.map((post) => ({ created_by: user?.id ?? null, ...post })));
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await assets().delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  return { save, addAll, remove };
}

/** Whether a post in My posts uses this uploaded photo. When unsure it says yes, so the file is kept. */
export async function photoInSavedPost(url: string): Promise<boolean> {
  const { data, error } = await assets().select("id").not("status", "is", null).contains("config", { uploads: [url] }).limit(1);
  return error ? error.code !== "42703" : data.length > 0;
}
