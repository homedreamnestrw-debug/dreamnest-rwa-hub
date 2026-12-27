import { DEFAULT_SHOP_ADDRESS } from "@/lib/storeAddress";

export type AnnouncementCategory = "business" | "seasonal" | "engagement";

export interface AnnouncementField {
  key: string;
  label: string;
  type: "text" | "textarea" | "date" | "number" | "rating";
  placeholder?: string;
  optional?: boolean;
}

export interface AnnouncementTemplate {
  key: string;
  category: AnnouncementCategory;
  title: string;
  defaultHeadline: string;
  defaultSubline?: string;
  badge?: string;
  fields: AnnouncementField[];
  buildHeadline?: (v: Record<string, string>) => string;
  buildSubline?: (v: Record<string, string>) => string;
  /** A day of remembrance: no contact details, no photo and no shop link. */
  respectful?: boolean;
}

export const ANNOUNCEMENT_TEMPLATES: AnnouncementTemplate[] = [
  // Business
  {
    key: "we_are_open",
    category: "business",
    title: "We Are Open",
    defaultHeadline: "We're Open!",
    badge: "OPEN",
    fields: [
      { key: "hours", label: "Opening hours", type: "text", placeholder: "Mon–Sat · 9 AM – 7 PM" },
      { key: "address", label: "Address", type: "text", placeholder: DEFAULT_SHOP_ADDRESS },
      { key: "phone", label: "Phone", type: "text", placeholder: "0788 742 122" },
    ],
    buildSubline: (v) =>
      [v.hours, v.address, v.phone].filter(Boolean).join("  ·  "),
  },
  {
    key: "closed_today",
    category: "business",
    title: "Closed Today",
    defaultHeadline: "Closed Today",
    badge: "CLOSED",
    fields: [
      { key: "date", label: "Date", type: "text", placeholder: "Friday, May 2" },
      { key: "reason", label: "Reason", type: "text", optional: true },
      { key: "reopen", label: "Reopens", type: "text", placeholder: "Monday at 9 AM" },
    ],
    buildHeadline: (v) => `Closed${v.date ? ` · ${v.date}` : ""}`,
    buildSubline: (v) =>
      [v.reason, v.reopen ? `Reopens ${v.reopen}` : ""].filter(Boolean).join("\n"),
  },
  {
    key: "new_arrival",
    category: "business",
    title: "New Arrival",
    defaultHeadline: "Just landed at DreamNest!",
    badge: "NEW",
    fields: [{ key: "product", label: "Product name", type: "text" }],
    buildSubline: (v) => v.product ?? "",
  },
  {
    key: "restock_alert",
    category: "business",
    title: "Restock Alert",
    defaultHeadline: "It's back!",
    badge: "BACK IN STOCK",
    fields: [{ key: "product", label: "Product", type: "text" }],
    buildSubline: (v) => v.product ?? "",
  },
  {
    key: "flash_sale",
    category: "business",
    title: "Flash Sale",
    defaultHeadline: "FLASH SALE",
    badge: "LIMITED",
    fields: [
      { key: "percent", label: "Discount %", type: "number", placeholder: "20" },
      { key: "duration", label: "Duration", type: "text", placeholder: "48 hours only" },
      { key: "scope", label: "What's on sale", type: "text", placeholder: "All bedding sets" },
    ],
    buildHeadline: (v) => (v.percent ? `${v.percent}% OFF` : ""),
    buildSubline: (v) =>
      [v.scope, v.duration].filter(Boolean).join("\n"),
  },
  {
    key: "promotion",
    category: "business",
    title: "Promotion",
    defaultHeadline: "Special Offer",
    badge: "PROMO",
    fields: [
      { key: "details", label: "Details", type: "text", placeholder: "Buy 2, get 1 free" },
      { key: "validity", label: "Valid until", type: "text", placeholder: "May 31" },
      { key: "code", label: "Promo code", type: "text", optional: true },
    ],
    buildSubline: (v) =>
      [v.details, v.validity ? `Valid until ${v.validity}` : "", v.code ? `Code: ${v.code}` : ""]
        .filter(Boolean)
        .join("\n"),
  },
  {
    key: "free_delivery",
    category: "business",
    title: "Free Delivery",
    defaultHeadline: "Free delivery in Kigali",
    badge: "FREE SHIPPING",
    fields: [
      { key: "period", label: "Period", type: "text", placeholder: "All May long" },
      { key: "conditions", label: "Conditions", type: "text", optional: true },
    ],
    buildSubline: (v) =>
      [v.period, v.conditions].filter(Boolean).join("\n"),
  },
  {
    key: "milestone",
    category: "business",
    title: "Thank You Milestone",
    defaultHeadline: "Thank you, Rwanda!",
    fields: [
      { key: "milestone", label: "Milestone", type: "text", placeholder: "1,000 happy customers" },
    ],
    buildSubline: (v) => v.milestone ?? "",
  },
  // Seasonal & cultural
  {
    key: "memorial_day",
    category: "seasonal",
    title: "Genocide Memorial",
    defaultHeadline: "Kwibuka",
    defaultSubline:
      "We remember. We unite. We renew.\n\nNo promotions today out of respect.",
    fields: [],
    respectful: true,
  },
  {
    key: "liberation_day",
    category: "seasonal",
    title: "Liberation Day",
    defaultHeadline: "Happy Liberation Day",
    defaultSubline: "Celebrating freedom and a renewed Rwanda.",
    fields: [],
  },
  {
    key: "umuganura",
    category: "seasonal",
    title: "Umuganura Harvest",
    defaultHeadline: "Happy Umuganura",
    defaultSubline: "A season of gratitude — bring its warmth into your home.",
    fields: [],
  },
  {
    key: "christmas",
    category: "seasonal",
    title: "Christmas",
    defaultHeadline: "Cozy holidays from DreamNest",
    defaultSubline: "Wrap your bedroom in festive comfort.",
    fields: [],
  },
  {
    key: "new_year",
    category: "seasonal",
    title: "New Year",
    defaultHeadline: "Happy New Year",
    defaultSubline: "Thank you for being with us. We wish you a year of peaceful nights.",
    fields: [],
  },
  {
    key: "mothers_day",
    category: "seasonal",
    title: "Mother's Day",
    defaultHeadline: "Happy Mother's Day",
    defaultSubline: "For the woman who makes every house a home, wrap her in comfort.",
    fields: [
      { key: "message", label: "Personal message", type: "textarea", optional: true, placeholder: "To every amazing mother in Rwanda…" },
    ],
    buildSubline: (v) =>
      v.message?.trim() ||
      "For the woman who makes every house a home, wrap her in comfort.",
  },
  {
    key: "fathers_day",
    category: "seasonal",
    title: "Father's Day",
    defaultHeadline: "Happy Father's Day",
    defaultSubline: "Because every great dad deserves the softest rest.",
    fields: [
      { key: "message", label: "Personal message", type: "textarea", optional: true },
    ],
    buildSubline: (v) =>
      v.message?.trim() || "Because every great dad deserves the softest rest.",
  },
  {
    key: "valentines",
    category: "seasonal",
    title: "Valentine's Day",
    defaultHeadline: "Gift comfort this Valentine's",
    defaultSubline: "The softest way to say I love you.",
    fields: [],
  },
  {
    key: "back_to_school",
    category: "seasonal",
    title: "Back to School",
    defaultHeadline: "Back to school. Back to bed.",
    defaultSubline: "Set up the perfect study & sleep sanctuary.",
    fields: [],
  },
  {
    key: "rainy_season",
    category: "seasonal",
    title: "Rainy Season",
    defaultHeadline: "Cozy season is here",
    defaultSubline: "Layer up — and hibernate in style.",
    fields: [],
  },
  // Engagement
  {
    key: "customer_spotlight",
    category: "engagement",
    title: "Customer Spotlight",
    defaultHeadline: "Happy Customer",
    badge: "SPOTLIGHT",
    fields: [
      { key: "name", label: "Customer first name", type: "text" },
      { key: "rating", label: "Stars (1–5)", type: "rating" },
    ],
    buildHeadline: (v) => `${v.name ?? "A friend"} loves DreamNest`,
    buildSubline: (v) => "★".repeat(Math.min(5, Math.max(1, Number(v.rating || 5)))),
  },
  {
    key: "testimonial",
    category: "engagement",
    title: "Testimonial",
    defaultHeadline: "“The softest sleep I've had in years.”",
    fields: [
      { key: "quote", label: "Customer quote", type: "textarea" },
      { key: "name", label: "Customer first name", type: "text" },
    ],
    buildHeadline: (v) => (v.quote ? `“${v.quote}”` : "“Add a quote…”"),
    buildSubline: (v) => (v.name ? `— ${v.name}` : ""),
  },
  {
    key: "poll",
    category: "engagement",
    title: "Poll / Question",
    defaultHeadline: "Which do you prefer?",
    fields: [
      { key: "left", label: "Option A", type: "text" },
      { key: "right", label: "Option B", type: "text" },
    ],
    buildSubline: (v) => `${v.left ?? "Option A"}   vs   ${v.right ?? "Option B"}`,
  },
  {
    key: "behind_scenes",
    category: "engagement",
    title: "Behind the Scenes",
    defaultHeadline: "Meet the team",
    defaultSubline: "Crafting your sanctuary, one detail at a time.",
    fields: [{ key: "subline", label: "Subtitle", type: "text", optional: true }],
    buildSubline: (v) => v.subline || "Crafting your sanctuary, one detail at a time.",
  },
];

export const announcementTemplate = (key: string) =>
  ANNOUNCEMENT_TEMPLATES.find((t) => t.key === key) ?? ANNOUNCEMENT_TEMPLATES[0];

/** What the announcement says: the user's own words, else those made from the details, else the standard ones. */
export function announcementText(template: AnnouncementTemplate, values: Record<string, string>) {
  return {
    headline: values._headline?.trim() || template.buildHeadline?.(values) || template.defaultHeadline,
    message: values._subline?.trim() || template.buildSubline?.(values) || template.defaultSubline || "",
  };
}
