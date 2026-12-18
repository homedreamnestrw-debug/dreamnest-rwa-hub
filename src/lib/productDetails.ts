// Product details that can be filled in one go: from text pasted out of
// Google (or any listing) or from an AI look at a product photo.

export type ProductDetails = {
  title: string;
  description: string;
  key_features: string[];
  whats_included: string[];
  /** Category name suggested by the AI (photo mode only). */
  category?: string;
};

type Section = "title" | "description" | "features" | "included";

// Headings we recognise, matched against the start of a line (case-insensitive).
const HEADINGS: Array<[RegExp, Section]> = [
  [/^(product\s+)?(title|name)\s*:?/i, "title"],
  [/^(product\s+)?(description|overview|about\s+(this|the)\s+(item|product))\s*:?/i, "description"],
  [/^(key\s+)?(features|highlights|benefits)(\s*(&|and)\s*benefits)?\s*:?/i, "features"],
  [/^(what['’]?s|what\s+is)\s+(included|in\s+the\s+box)\s*:?|^(package\s+)?(includes|contents)\s*:?|^in\s+the\s+box\s*:?/i, "included"],
];

const BULLET = /^\s*(?:[*•\-–·▪●◦]|\d+[.)])\s+/;

function cleanInline(s: string) {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1") // **bold** markdown
    .replace(/__(.+?)__/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip markdown heading marks / bold around a heading line, e.g. "## **Key Features:**". */
function headingText(line: string) {
  return line.replace(/^#+\s*/, "").replace(/\*\*/g, "").replace(/__/g, "").trim();
}

function matchHeading(line: string): { section: Section; rest: string } | null {
  const text = headingText(line);
  for (const [re, section] of HEADINGS) {
    const m = text.match(re);
    if (!m) continue;
    const rest = text.slice(m[0].length).trim();
    // "Description: Bring a touch..." keeps its text; a bare word like
    // "Features of this set are..." (no colon) is prose, not a heading.
    const hadColon = /:\s*$/.test(m[0]) || rest === "";
    if (!hadColon) continue;
    return { section, rest };
  }
  return null;
}

/**
 * Turn pasted text into title / description / key features / what's included.
 * Works with the "Product Title: / Product Description: / What's Included: /
 * Key Features:" layout Google returns, markdown variants of it, and plain
 * text (which all goes into the description).
 */
export function parseProductDetails(raw: string): ProductDetails {
  const out: ProductDetails = { title: "", description: "", key_features: [], whats_included: [] };
  const descParts: string[] = [];
  const prelude: string[] = [];
  let current: Section | null = null;
  let sawHeading = false;

  const push = (section: Section, text: string, isBullet: boolean) => {
    const t = cleanInline(text);
    if (!t) return;
    if (section === "title") {
      if (!out.title) out.title = t;
      else descParts.push(t);
    } else if (section === "description") {
      descParts.push(t);
    } else {
      const list = section === "features" ? out.key_features : out.whats_included;
      // A wrapped line that isn't a new bullet continues the previous one.
      if (!isBullet && list.length > 0) list[list.length - 1] += " " + t;
      else list.push(t);
    }
  };

  for (const line of raw.replace(/\r/g, "").split("\n")) {
    if (!line.trim()) continue;
    const isBullet = BULLET.test(line);
    if (!isBullet) {
      const h = matchHeading(line);
      if (h) {
        sawHeading = true;
        current = h.section;
        if (h.rest) push(current, h.rest, false);
        continue;
      }
    }
    const body = line.replace(BULLET, "");
    if (current === null) {
      // Text before any heading; sorted out after the loop.
      prelude.push(cleanInline(body));
      continue;
    }
    push(current, body, isBullet);
  }

  // A short first line before the headings (no "Title:" label) is the title.
  if (sawHeading && !out.title && prelude.length > 0 && prelude[0].length <= 90 && !/[.!?]$/.test(prelude[0])) {
    out.title = prelude.shift()!;
  }
  out.description = [...prelude, ...descParts].filter(Boolean).join("\n\n");
  if (!sawHeading) {
    out.title = "";
    out.description = raw
      .replace(/\r/g, "")
      .split(/\n\s*\n/)
      .map((p) => cleanInline(p))
      .filter(Boolean)
      .join("\n\n");
  }
  return out;
}

/** "Eye-Catching Design: Brilliant black..." -> { label, text } for bold labels on the site. */
export function splitLabel(item: string): { label: string | null; text: string } {
  const m = item.match(/^([^:]{2,40}):\s+(.+)$/);
  if (!m) return { label: null, text: item };
  return { label: m[1].trim(), text: m[2].trim() };
}

/** One item per line, for the admin textareas. */
export function listToText(list: string[] | null | undefined) {
  return (list ?? []).join("\n");
}

export function textToList(text: string) {
  return text
    .split("\n")
    .map((l) => cleanInline(l.replace(BULLET, "")))
    .filter(Boolean);
}

const STOP_WORDS = new Set(["and", "the", "of", "for", "with", "a", "an", "&", "other", "more", "set", "sets"]);

function stem(word: string) {
  const w = word.toLowerCase();
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

function words(text: string) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .map(stem);
}

/**
 * Pick the existing category that the product text clearly points to, or
 * null when nothing matches or two categories tie. A category word counts
 * when a product word starts with it ("bath" matches "bathroom"); words in
 * the title count three times as much as words in the description.
 */
export function guessCategory(
  details: Pick<ProductDetails, "title" | "description" | "key_features" | "whats_included">,
  categories: Array<{ id: string; name: string }>,
): string | null {
  const titleWords = words(details.title);
  const bodyWords = words(
    [details.description, ...details.whats_included, ...details.key_features].join(" "),
  );
  const hits = (catWord: string, list: string[]) =>
    list.some((w) => w === catWord || (catWord.length >= 4 && w.startsWith(catWord)));

  let best: { id: string; score: number } | null = null;
  let tie = false;
  for (const c of categories) {
    const catWords = words(c.name);
    if (catWords.length === 0) continue;
    let score = 0;
    for (const cw of catWords) {
      if (hits(cw, titleWords)) score += 3;
      else if (hits(cw, bodyWords)) score += 1;
    }
    if (score === 0) continue;
    if (!best || score > best.score) {
      best = { id: c.id, score };
      tie = false;
    } else if (score === best.score) {
      tie = true;
    }
  }
  return best && !tie ? best.id : null;
}

/** Match a category name the AI returned to one of ours (case and spacing ignored). */
export function matchCategoryName(name: string | null | undefined, categories: Array<{ id: string; name: string }>) {
  const n = (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!n) return null;
  return categories.find((c) => c.name.trim().toLowerCase().replace(/\s+/g, " ") === n)?.id ?? null;
}
