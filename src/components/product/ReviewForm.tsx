import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Star } from "lucide-react";
import { toast } from "sonner";

interface ReviewFormProps {
  productId: string;
  userId: string;
  onSubmitted: () => void;
  title?: string;
}

export function ReviewForm({ productId, userId, onSubmitted, title = "Write a review" }: ReviewFormProps) {
  const [rating, setRating] = useState(5);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    setSubmitting(true);
    const { error } = await supabase.from("reviews").insert({
      product_id: productId,
      user_id: userId,
      rating,
      comment: comment.trim() || null,
    });
    setSubmitting(false);

    if (error) {
      if (error.code === "23505") toast.info("You've already reviewed this product");
      else toast.error("Failed to submit review");
      return;
    }
    toast.success("Review submitted! It will appear after approval.");
    setComment("");
    setRating(5);
    onSubmitted();
  };

  return (
    <div className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-[#3A2216]/[0.06]">
      <h3 className="font-brand text-[11px] uppercase tracking-[0.22em] text-[#A9824A]">{title}</h3>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setRating(s)}
            onMouseEnter={() => setHover(s)}
            onMouseLeave={() => setHover(0)}
            aria-label={`${s} star${s > 1 ? "s" : ""}`}
          >
            <Star
              className={`h-6 w-6 transition-colors ${
                s <= (hover || rating) ? "fill-[#D4AC6A] text-[#D4AC6A]" : "text-foreground/20"
              }`}
            />
          </button>
        ))}
        <span className="text-sm text-muted-foreground ml-2">{rating}/5</span>
      </div>
      <Textarea
        placeholder="Share your experience with this product..."
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={3}
        className="rounded-xl"
      />
      <Button onClick={handleSubmit} disabled={submitting}>
        {submitting ? "Submitting..." : "Submit Review"}
      </Button>
    </div>
  );
}
