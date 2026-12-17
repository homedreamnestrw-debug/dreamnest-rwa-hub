import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const GUEST_KEY = "dreamnest_guest_wishlist";
const EVENT = "dreamnest-wishlist-change";

function readGuest(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(GUEST_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeGuest(ids: string[]) {
  localStorage.setItem(GUEST_KEY, JSON.stringify(ids));
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Wishlist for everyone: signed-in shoppers use wishlist_items, guests keep
 * product ids on the phone. Guest hearts move to the account at sign-in.
 */
export function useWishlist() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [guestIds, setGuestIds] = useState<string[]>(readGuest);

  // Keep every heart on the page in step (and across tabs).
  useEffect(() => {
    const sync = () => setGuestIds(readGuest());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // Move guest hearts into the account after sign-in.
  useEffect(() => {
    if (!user) return;
    const pending = readGuest();
    if (pending.length === 0) return;
    (async () => {
      // Only keep products that still exist, so one deleted item can't fail the whole move.
      const { data: live } = await supabase.from("products").select("id").in("id", pending);
      const liveIds = (live ?? []).map((p) => p.id as string);
      if (liveIds.length) {
        const { error } = await supabase
          .from("wishlist_items")
          .upsert(liveIds.map((product_id) => ({ user_id: user.id, product_id })), {
            onConflict: "user_id,product_id",
            ignoreDuplicates: true,
          });
        if (error) return; // keep the guest list and try again next time
      }
      writeGuest([]);
      queryClient.invalidateQueries({ queryKey: ["wishlist-ids"] });
      queryClient.invalidateQueries({ queryKey: ["my-wishlist"] });
    })();
  }, [user, queryClient]);

  const { data: userIds } = useQuery({
    queryKey: ["wishlist-ids", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("wishlist_items").select("product_id").eq("user_id", user!.id);
      return (data ?? []).map((r) => r.product_id as string);
    },
    enabled: !!user,
    staleTime: 60_000,
  });

  const ids = useMemo(() => new Set(user ? userIds ?? [] : guestIds), [user, userIds, guestIds]);

  const toggle = useCallback(
    async (productId: string) => {
      const saved = ids.has(productId);
      if (!user) {
        writeGuest(saved ? guestIds.filter((id) => id !== productId) : [productId, ...guestIds]);
        toast.success(saved ? "Removed from wishlist" : "Saved to your wishlist");
        return;
      }
      if (saved) {
        await supabase.from("wishlist_items").delete().eq("user_id", user.id).eq("product_id", productId);
      } else {
        const { error } = await supabase.from("wishlist_items").insert({ user_id: user.id, product_id: productId });
        if (error && error.code !== "23505") {
          toast.error("Could not save to wishlist");
          return;
        }
      }
      queryClient.invalidateQueries({ queryKey: ["wishlist-ids"] });
      queryClient.invalidateQueries({ queryKey: ["my-wishlist"] });
      toast.success(saved ? "Removed from wishlist" : "Saved to your wishlist");
    },
    [ids, user, guestIds, queryClient],
  );

  return { ids, count: ids.size, isSaved: (id: string) => ids.has(id), toggle };
}
