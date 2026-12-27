import { useEffect, useState } from "react";

export type StudioLanguage = "en" | "fr" | "rw";

export const LANGUAGE_OPTIONS: { value: StudioLanguage; label: string; flag: string }[] = [
  { value: "en", label: "English", flag: "🇬🇧" },
  { value: "fr", label: "Français", flag: "🇫🇷" },
  { value: "rw", label: "Kinyarwanda", flag: "🇷🇼" },
];

const STORAGE_KEY = "dn_studio_language";

export function useStudioLanguage(initial: StudioLanguage = "en") {
  const [language, setLanguageState] = useState<StudioLanguage>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const v = sessionStorage.getItem(STORAGE_KEY) as StudioLanguage | null;
      return v && ["en", "fr", "rw"].includes(v) ? v : initial;
    } catch {
      return initial;
    }
  });
  const setLanguage = (v: StudioLanguage) => {
    setLanguageState(v);
    try {
      sessionStorage.setItem(STORAGE_KEY, v);
    } catch {}
  };
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, language);
    } catch {}
  }, [language]);
  return { language, setLanguage };
}

/** Tagline on the poster. */
export const POSTER_TAGLINE: Record<StudioLanguage, string> = {
  en: "Sweet dreams start with the perfect bedding...",
  fr: "Les beaux rêves commencent avec une literie parfaite...",
  rw: "Inzozi nziza zitangirana n'uburiri bwiza...",
};

/** "From" in front of the lowest price when a product has options at different prices. */
export const PRICE_WORDS: Record<StudioLanguage, { from: string }> = {
  en: { from: "From" },
  fr: { from: "Dès" },
  rw: { from: "Guhera kuri" },
};

export const BADGE_WORDS: Record<
  StudioLanguage,
  {
    newArrival: string;
    backInStock: string;
    bestSeller: string;
    sale: (pct: number, upTo: boolean) => string;
    onlyLeft: (n: number) => string;
  }
> = {
  en: {
    newArrival: "NEW ARRIVAL",
    backInStock: "BACK IN STOCK",
    bestSeller: "BEST SELLER",
    sale: (pct, upTo) => `${upTo ? "UP TO " : ""}${pct}% OFF`,
    onlyLeft: (n) => `ONLY ${n} LEFT`,
  },
  fr: {
    newArrival: "NOUVEAUTÉ",
    backInStock: "DE RETOUR",
    bestSeller: "MEILLEURE VENTE",
    sale: (pct, upTo) => `${upTo ? "JUSQU'À " : ""}-${pct}%`,
    onlyLeft: (n) => (n === 1 ? "LE DERNIER" : `PLUS QUE ${n}`),
  },
  rw: {
    newArrival: "GISHYA",
    backInStock: "CYAGARUTSE",
    bestSeller: "GIKUNZWE CYANE",
    sale: (pct, upTo) => `${upTo ? "KUGEZA KURI " : ""}-${pct}%`,
    onlyLeft: (n) => `HASIGAYE ${n}`,
  },
};

// Detect best language from browser locale, falling back to English
export function detectBrowserLanguage(): StudioLanguage {
  if (typeof navigator === "undefined") return "en";
  const langs = (navigator.languages ?? [navigator.language ?? "en"]).map((l) =>
    l.toLowerCase(),
  );
  for (const l of langs) {
    if (l.startsWith("fr")) return "fr";
    if (l.startsWith("rw") || l.startsWith("kin")) return "rw";
    if (l.startsWith("en")) return "en";
  }
  return "en";
}

export function pickLocalizedDescription(
  product: {
    description?: string | null;
    description_fr?: string | null;
    description_rw?: string | null;
  },
  lang: StudioLanguage = detectBrowserLanguage(),
): string {
  if (lang === "fr" && product.description_fr) return product.description_fr;
  if (lang === "rw" && product.description_rw) return product.description_rw;
  return product.description || "";
}
