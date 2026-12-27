import { readDraft, type SavedDraft, startFrom, writeDraft } from "./savedDraft";
import { ANNOUNCEMENT_TEMPLATES } from "./templates/announcementRenderers";
import type { PlatformFormat } from "./templates/brandTokens";

export type LuxuryLook = "emerald_silk" | "espresso_frame";

/** Everything needed to open an announcement again. */
export interface AnnouncementDraft extends SavedDraft {
  templateKey: string;
  values: Record<string, string>;
  format: PlatformFormat;
  style: LuxuryLook;
  photoUrl: string | null;
  uploads: string[];
}

export const emptyAnnouncement = (changes: Partial<AnnouncementDraft> = {}): AnnouncementDraft =>
  startFrom({
    templateKey: ANNOUNCEMENT_TEMPLATES[0].key,
    values: {},
    format: "ig_post",
    style: "emerald_silk",
    photoUrl: null,
    uploads: [],
    postId: null,
    savedAs: "",
    ...changes,
  });

/** Fields added since it was saved get their default. */
export function restoreAnnouncement(saved: Partial<AnnouncementDraft>): AnnouncementDraft {
  const empty = emptyAnnouncement();
  return { ...empty, ...Object.fromEntries(Object.entries(saved).filter(([field]) => field in empty)) };
}

const key = (userId: string) => `dn_studio_announcement:${userId}`;

export const loadAnnouncement = (userId: string) => restoreAnnouncement(readDraft<AnnouncementDraft>(key(userId)) ?? {});

export const saveAnnouncement = (userId: string, draft: AnnouncementDraft) => writeDraft(key(userId), draft);
