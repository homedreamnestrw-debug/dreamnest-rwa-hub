/** What the website says when a text is empty in Settings. */
export const BUILT_IN = {
  hero_title: "Sleep, *beautifully.*",
  hero_subtitle: "Beddings · Literie · Home Décor",
  hero_description: "Premium bedding and home décor, chosen for Kigali homes. Visit our showroom or order from your sofa.",
  about_value_1_title: "Considered Materials",
  about_value_1_desc: "Fabrics chosen for how they feel against the skin and how they age, sourced with care for people and planet.",
  about_value_2_title: "Rooted in Kigali",
  about_value_2_desc: "A Rwandan house, working with local partners and welcoming you to our showroom in the heart of the city.",
  about_value_3_title: "Uncompromising Quality",
  about_value_3_desc: "Every piece is inspected against our own standard for comfort, finish and durability before it reaches your home.",
  about_title: "The Art of Coming Home",
  about_description: "DreamNest was born from that simple belief. From our home in Kigali, we curate premium bedding, bedroom sets, pillows, storage and home decor — pieces that bring calm to a room and stay beautiful long after the first night.",
  contact_label_visit: "Visit the Showroom",
  contact_label_call: "Call Us",
  contact_label_email: "Email Us",
  contact_title: "We'd Love to Hear From You",
  contact_description: "Whether you are dressing a new bedroom or have a question about an order, our team in Kigali is here to help.",
  newsletter_title: "Stay in the Loop",
  terms_title: "Terms & Conditions",
  privacy_title: "Privacy Policy",
};

export interface TextField { key: string; label: string; long?: boolean; hint?: string }
export interface TextGroup { title: string; note?: string; fields: TextField[] }

const value = (n: number): TextField[] => [
  { key: `about_value_${n}_title`, label: `Value ${n}` },
  { key: `about_value_${n}_desc`, label: `Value ${n}, text`, long: true },
];

/** The texts that can be changed in Settings, page by page. Every one of them is shown on the website. */
export const TEXT_GROUPS: TextGroup[] = [
  { title: "Home page", fields: [
    { key: "hero_subtitle", label: "Small line above the title" },
    { key: "hero_title", label: "Title", hint: "Put stars around the words to show in gold italics, such as Comfort meets *effortless elegance*. Without stars, the last word is gold." },
    { key: "hero_description", label: "Text under the title", long: true },
  ] },
  { title: "About page", fields: [
    { key: "about_title", label: "Title" },
    { key: "about_description", label: "Our story", long: true },
    ...value(1), ...value(2), ...value(3),
  ] },
  { title: "Contact page", note: "The address, phone and email come from Shop details.", fields: [
    { key: "contact_title", label: "Title" },
    { key: "contact_description", label: "Text under the title", long: true },
    { key: "contact_label_visit", label: "Heading above the address" },
    { key: "contact_label_call", label: "Heading above the phone" },
    { key: "contact_label_email", label: "Heading above the email" },
  ] },
  { title: "Bottom of every page", fields: [
    { key: "newsletter_title", label: "Newsletter title" },
    { key: "social_instagram", label: "Instagram link" },
    { key: "social_tiktok", label: "TikTok link" },
    { key: "social_facebook", label: "Facebook link" },
  ] },
  { title: "Terms and privacy", note: "Leave a text empty to show the built-in one. Anything written here replaces it completely.", fields: [
    { key: "terms_title", label: "Terms, title" },
    { key: "terms_content", label: "Terms, text", long: true },
    { key: "privacy_title", label: "Privacy policy, title" },
    { key: "privacy_content", label: "Privacy policy, text", long: true },
  ] },
];
export const TEXT_LABELS: Record<string, string> = Object.fromEntries(
  TEXT_GROUPS.flatMap((g) => g.fields.map((f) => [f.key, `${g.title}: ${f.label.toLowerCase()}`])),
);
