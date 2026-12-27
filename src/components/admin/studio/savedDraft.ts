/** What a poster and an announcement in the making have in common. */
export interface SavedDraft {
  /** Its row in My posts, once it is saved there. */
  postId: string | null;
  /** The content when it was opened or last saved, to know whether anything changed since. */
  savedAs: string;
}

/** The work itself, without where it is saved. */
export const contentOf = <D extends SavedDraft>({ postId, savedAs, ...content }: D) => content;

export const isChanged = (draft: SavedDraft) => JSON.stringify(contentOf(draft)) !== draft.savedAs;

/** Work to open, with nothing to lose yet. */
export const startFrom = <D extends SavedDraft>(draft: D, postId: string | null = null): D => ({
  ...draft,
  postId,
  savedAs: JSON.stringify(contentOf(draft)),
});

/** Work in the making survives a refresh. */
export function readDraft<D>(key: string): Partial<D> | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function writeDraft(key: string, draft: SavedDraft) {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage is full or blocked: it still works, it just won't survive a refresh.
  }
}
