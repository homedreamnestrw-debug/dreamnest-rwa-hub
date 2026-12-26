import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Star } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface Review {
  id: string; rating: number; comment: string | null; created_at: string; user_id: string;
  products: { name: string; slug: string } | null;
  author: string;
}

/** Customer reviews wait here until someone on the team lets them into the shop. */
export default function Reviews() {
  const queryClient = useQueryClient();
  const [approved, setApproved] = useState(false);
  const [removing, setRemoving] = useState<Review | null>(null);

  const { data: reviews, isError } = useQuery({
    queryKey: ["admin-reviews", approved],
    queryFn: async () => {
      const { data, error } = await supabase.from("reviews")
        .select("id, rating, comment, created_at, user_id, products!reviews_product_id_fkey(name, slug)")
        .eq("is_approved", approved).order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      const rows = data as unknown as Omit<Review, "author">[];
      const { data: people } = rows.length
        ? await supabase.from("profiles").select("user_id, full_name").in("user_id", [...new Set(rows.map((r) => r.user_id))])
        : { data: [] };
      const names = new Map((people ?? []).map((p) => [p.user_id, p.full_name]));
      return rows.map((r): Review => ({ ...r, author: names.get(r.user_id) || "Customer" }));
    },
  });

  const change = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "approve" | "delete" }) => {
      const table = supabase.from("reviews");
      const { data, error } = await (action === "approve" ? table.update({ is_approved: true }) : table.delete()).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("You may not change this review, or it is already gone");
    },
    onSuccess: (_data, { action }) => toast.success(action === "approve" ? "The review is now in the shop" : "Review deleted"),
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-menu-counts"] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-semibold">Reviews</h1>
        <p className="text-sm text-muted-foreground">A customer's review shows on the product page once you approve it. Shoppers don't see the writer's name.</p>
      </div>
      <Tabs value={approved ? "shown" : "waiting"} onValueChange={(v) => setApproved(v === "shown")}>
        <TabsList><TabsTrigger value="waiting">Waiting</TabsTrigger><TabsTrigger value="shown">In the shop</TabsTrigger></TabsList>
      </Tabs>

      {isError ? <p role="alert" className="text-sm text-destructive">The reviews could not be loaded. Refresh the page to try again.</p>
        : !reviews ? <p className="text-sm text-muted-foreground">Loading…</p>
        : !reviews.length ? <p className="text-sm text-muted-foreground">{approved ? "No reviews in the shop yet." : "No reviews are waiting."}</p>
        : (
          <div className="grid gap-3 lg:grid-cols-2">
            {reviews.map((r) => (
              <Card key={r.id}>
                <CardContent className="space-y-2 p-4 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {r.products
                        ? <Link to={`/product/${r.products.slug}`} target="_blank" className="font-medium hover:underline">{r.products.name}</Link>
                        : <span className="font-medium">Deleted product</span>}
                      <p className="text-xs text-muted-foreground">{r.author}, {format(new Date(r.created_at), "d MMM yyyy")}</p>
                    </div>
                    <span role="img" aria-label={`${r.rating} out of 5`} className="flex shrink-0">
                      {[1, 2, 3, 4, 5].map((s) => <Star key={s} className={cn("h-4 w-4", s <= r.rating ? "fill-[#D4AC6A] text-[#D4AC6A]" : "text-foreground/20")} />)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words">{r.comment || <span className="text-muted-foreground">Only stars, no text</span>}</p>
                  <div className="flex gap-2 pt-1">
                    {!approved && <Button size="sm" disabled={change.isPending} onClick={() => change.mutate({ id: r.id, action: "approve" })}>Approve</Button>}
                    <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => setRemoving(r)}>Delete</Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this review?</AlertDialogTitle>
            <AlertDialogDescription>It is removed for good. The customer can write a new one.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && change.mutate({ id: removing.id, action: "delete" })}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
