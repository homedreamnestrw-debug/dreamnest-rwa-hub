import { StudioLanguage } from "@/lib/studioLanguage";

/** Written with "www" because that is the shop's official address (see lib/seo.ts). */
export const CAPTION_WEBSITE = "www.dreamnestrw.com";

/** Instagram accepts at most 5 hashtags and 2,200 characters per post. */
export const MAX_HASHTAGS = 5;
export const MAX_CAPTION_LENGTH = 2200;

export type CaptionType = "launch" | "sale" | "restock" | "general" | "full";

export interface CaptionInput {
  productName: string;
  price: number;
  originalPrice?: number;
  discountPct?: number;
  type: CaptionType;
  categoryName?: string | null;
  description?: string | null;
  keyFeatures?: string[] | null;
  whatsIncluded?: string[] | null;
  /** Shop address and phone, from Admin > Settings > Website Content > Contact. */
  address?: string;
  phone?: string;
  language?: StudioLanguage;
}

const fmt = (n: number) => `RWF ${n.toLocaleString("en-US")}`;

const HASHTAG = /#[\p{L}\p{N}_]+/gu;

export const countHashtags = (text: string) => text.match(HASHTAG)?.length ?? 0;

const tidy = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Keep the first `max` different hashtags and drop the rest. */
export function limitHashtags(text: string, max = MAX_HASHTAGS): string {
  const seen = new Set<string>();
  return tidy(
    text.replace(HASHTAG, (tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key) || seen.size >= max) return "";
      seen.add(key);
      return tag;
    }),
  );
}

type TagInput = Pick<
  CaptionInput,
  "productName" | "categoryName" | "description" | "keyFeatures" | "whatsIncluded" | "type"
>;

const allText = (i: TagInput) =>
  [i.productName, i.description, ...(i.keyFeatures ?? []), ...(i.whatsIncluded ?? [])].filter(Boolean).join(" ");

const isPureCotton = (i: TagInput) => /100\s*%\s*(pure\s+|natural\s+|organic\s+)?cotton/i.test(allText(i));

function topicTags(i: TagInput): string[] {
  const groups: Array<[RegExp, () => string[]]> = [
    [/pillow/i, () => ["#BeddingRwanda", /memory\s*foam/i.test(allText(i)) ? "#MemoryFoamPillow" : "#Pillows", "#BedroomDecor"]],
    [/towel/i, () => ["#Towels", isPureCotton(i) ? "#CottonTowels" : "#BathTowels", "#BathroomEssentials"]],
    [/cushion|throw|blanket/i, () => ["#HomeDecorKigali", /cushion/i.test(i.productName) ? "#Cushions" : "#ThrowBlanket", "#CozyHome"]],
    [/storage|organi[sz]|hamper|laundry|basket|rack/i, () => ["#HomeOrganization", "#StorageIdeas", "#HomeDecorKigali"]],
    [/duvet|sheet|mattress|bedding|bedroom|comforter/i, () => ["#BeddingRwanda", isPureCotton(i) ? "#CottonBedding" : "#LuxuryBedding", "#BedroomDecor"]],
    [/bath|toilet|soap/i, () => ["#BathroomEssentials", "#BathroomDecor", "#HomeDecorKigali"]],
  ];
  // The product's own name says more than the category it sits in.
  for (const text of [i.productName, i.categoryName ?? ""]) {
    const match = groups.find(([re]) => re.test(text));
    if (match) return match[1]();
  }
  return ["#HomeDecorKigali", "#HomeDecor", "#InteriorDecor"];
}

/** Exactly 5 hashtags that fit the product. */
export function hashtagsFor(input: TagInput): string {
  const tags = ["#DreamNest", "#KigaliRwanda", ...topicTags(input)];
  if (input.type === "sale") tags[MAX_HASHTAGS - 1] = "#DreamNestSale";
  return tags.slice(0, MAX_HASHTAGS).join(" ");
}

const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();

/** Whole sentences up to `max` characters; a very long first sentence is cut at a word. */
export function summarize(raw: string, max: number): string {
  const text = plain(raw);
  if (text.length <= max) return text;
  let out = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > max) break;
    out = next;
  }
  if (out) return out;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "")}…`;
}

const FULL_LABELS: Record<
  StudioLanguage,
  { included: string; features: string; visit: string; delivery: string; order: string; site: string; bio: string }
> = {
  en: {
    included: "What's included",
    features: "Key features",
    visit: "Visit us",
    delivery: "Same-day delivery in Kigali",
    order: "DM to order, or WhatsApp",
    site: "Shop and get the full description on our website",
    bio: "Link in bio",
  },
  fr: {
    included: "Contenu",
    features: "Points forts",
    visit: "Notre boutique",
    delivery: "Livraison le jour même à Kigali",
    order: "Commandez en DM ou sur WhatsApp",
    site: "Achetez et lisez la description complète sur notre site",
    bio: "Lien dans la bio",
  },
  rw: {
    included: "Ibirimo",
    features: "Ibyiza byacyo",
    visit: "Aho dukorera",
    delivery: "Tubikugezaho uwo munsi muri Kigali",
    order: "Tumiza kuri DM cyangwa WhatsApp",
    site: "Gura kandi usome ibisobanuro byose ku rubuga rwacu",
    bio: "Link iri muri bio",
  },
};

/** How to find the shop inside the building. Only for captions; posters and the website keep the plain address. */
const LANDMARK: Record<StudioLanguage, string> = {
  en: "Ground floor, near The House of Mandi restaurant",
  fr: "Rez-de-chaussée, près du restaurant The House of Mandi",
  rw: "Hasi (ground floor), hafi ya restaurant The House of Mandi",
};

/** The landmark is left out if the address in Settings moves to another building. */
function captionAddress(address: string, lang: StudioLanguage): string {
  if (!/kigali city tower/i.test(address) || /mandi/i.test(address)) return address;
  return `${address.trim().replace(/[.,\s]+$/, "")}. ${LANDMARK[lang]}`;
}

/** Address, how to order, website and hashtags: always our own facts, never written by the AI. */
function fullFooter(input: CaptionInput): string {
  const l = FULL_LABELS[input.language ?? "en"];
  return [
    ...(input.address ? [`📍 ${l.visit}: ${captionAddress(input.address, input.language ?? "en")}`] : []),
    `🚚 ${l.delivery}`,
    `📩 ${l.order}${input.phone ? `: ${input.phone}` : ""}`,
    `🛒 ${l.site}: ${CAPTION_WEBSITE}`,
    `🔗 ${l.bio}`,
    "",
    hashtagsFor(input),
  ].join("\n");
}

const MAX_LIST_ITEMS = 5;

function fullCaption(input: CaptionInput): string {
  const l = FULL_LABELS[input.language ?? "en"];
  const list = (title: string, icon: string, items?: string[] | null) => {
    const lines = (items ?? []).map((i) => summarize(i, 90)).filter(Boolean).slice(0, MAX_LIST_ITEMS);
    return lines.length ? `${title}:\n${lines.map((i) => `${icon} ${i}`).join("\n")}` : "";
  };
  return [
    `✨ ${input.productName}`,
    summarize(input.description ?? "", 280),
    list(l.included, "•", input.whatsIncluded),
    list(l.features, "✔️", input.keyFeatures),
    fullFooter(input),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Make an AI reply safe to post: our own footer on the full caption, never over 5 hashtags. */
export function finishAiCaption(text: string, input: CaptionInput): string {
  if (input.type !== "full") return limitHashtags(text);
  const footer = fullFooter(input);
  const body = summarizeBlock(limitHashtags(text, 0), MAX_CAPTION_LENGTH - footer.length - 2);
  return `${body}\n\n${footer}`;
}

/** Drop whole lines from the end until the text fits. */
function summarizeBlock(text: string, max: number): string {
  const lines = text.split("\n");
  while (lines.length > 1 && lines.join("\n").length > max) lines.pop();
  return lines.join("\n").slice(0, max).trim();
}

export function generateCaption(input: CaptionInput): string {
  const { productName, price, originalPrice, discountPct, type } = input;
  const tags = hashtagsFor(input);

  switch (type) {
    case "full":
      return fullCaption(input);
    case "launch":
      return `Introducing ${productName} ✨\nTransform your bedroom into a cozy sanctuary.\n${fmt(price)} — Shop now at ${CAPTION_WEBSITE} 🛒\n\n${tags}`;
    case "sale": {
      const off = discountPct ?? 10;
      const orig = originalPrice ?? price;
      return `🔥 ${off}% OFF ${productName} — Today only!\n${fmt(orig)} → ${fmt(price)}\nLink in bio 👆\n\n${tags}`;
    }
    case "restock":
      return `It's BACK! 🎉\n${productName} is back in stock. Don't miss it this time — ${CAPTION_WEBSITE}\n\n${tags}`;
    case "general":
    default:
      return `Sweet dreams start with the perfect bedding ✨\n${productName} — ${fmt(price)}\n${CAPTION_WEBSITE}\n\n${tags}`;
  }
}
