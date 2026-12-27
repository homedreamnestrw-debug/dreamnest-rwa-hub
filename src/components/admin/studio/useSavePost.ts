import { useRef, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { useCreativeHistory } from "@/hooks/useCreativeHistory";
import { useStudioPostActions, type PostChanges } from "@/hooks/useStudioPosts";
import { contentOf, type SavedDraft } from "./savedDraft";

type PostContent = PostChanges & Required<Pick<PostChanges, "asset_type" | "config">>;

interface Options<D extends SavedDraft> {
  draft: D;
  /** False until the database update for My posts has been run; undefined while that is not known yet. */
  canSave?: boolean;
  /** The post as it is on screen now. */
  content: () => PostContent;
  /** The draft kept in this browser. */
  read: () => D;
  write: (draft: D) => void;
  onSaved: (saved: SavedDraft) => void;
}

/** Saves what is open in the Studio as one row in My posts. */
export function useSavePost<D extends SavedDraft>({ draft, canSave, content, read, write, onSaved }: Options<D>) {
  // The row that belongs to what is on screen. Something new gets a new one.
  const current = useRef({ id: draft.postId });
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const { save } = useStudioPostActions();
  const { log } = useCreativeHistory();
  const [shared, setShared] = useState(false);

  /** One at a time, so that two quick taps never make two posts. */
  const savePost = (changes: PostChanges = {}) => {
    const row = current.current;
    const savedAs = JSON.stringify(contentOf(draft));
    const post = { ...content(), ...changes };
    const run = async () => {
      row.id = await save.mutateAsync({ id: row.id, changes: post });
      const saved = { postId: row.id, savedAs };
      if (current.current === row) onSaved(saved);
      // Also when another tab was opened before the answer came.
      const stored = read();
      if (JSON.stringify(contentOf(stored)) === savedAs) write({ ...stored, ...saved });
    };
    const result = saving.current.then(run, run);
    saving.current = result;
    return result;
  };

  /** Every picture that leaves the Studio is kept in My posts. */
  const recordExport = () => {
    if (canSave !== false)
      return void savePost().then(
        () => setShared(true),
        () => toast({ title: "The picture is not in My posts yet", description: "Choose “Save for later” to try again.", variant: "destructive" }),
      );
    const { title, thumbnail, status, ...old } = content();
    log.mutate(old);
  };

  const startNew = () => {
    current.current = { id: null };
    setShared(false);
  };

  return { savePost, recordExport, startNew, shared };
}
