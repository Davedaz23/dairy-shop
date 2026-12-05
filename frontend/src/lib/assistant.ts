import type { Language } from "@/i18n";
import type { Product } from "@/types/shop";

export type AssistantSuggestion = {
  product: Product;
  reason: string;
};

const SYNONYM_GROUPS: string[][] = [
  ["milk", "ወተት", "ተጠር", "ጠርቶ"],
  ["yogurt", "yoghurt", "እርጎ", "ላብነ", "curd"],
  ["cheese", "አይብ", "cottage", "feta", "gouda"],
  ["butter", "ቅቤ", "ghee", "ንጥር"],
  ["cream", "ክሬም", "ቅቤ"],
  ["egg", "eggs", "እንቁላል"],
  ["juice", "ጭማቂ", "drink", "beverage"],
  ["breakfast", "ቁርስ", "morning", "ቁርስ"],
  ["family", "ቤተሰብ", "kids", "children", "ልጆች", "bulk", "pack"],
  ["protein", "ፕሮቲን", "energy", "strong", "ኃይል"],
  ["snack", "መክሰስ", "ስናክ", "light"],
  ["fresh", "ትኩስ", "daily", "አዲስ", "new"],
  ["sweet", "ጣፋጭ", "dessert", "honey", "ማር"],
];

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFKC");
}

function tokenize(text: string): string[] {
  return normalize(text)
    .split(/[^a-z0-9\u1200-\u137f]+/)
    .filter((token) => token.length >= 2);
}

function expandTokens(tokens: string[]): string[] {
  const set = new Set(tokens);
  for (const group of SYNONYM_GROUPS) {
    const hit = group.some((word) => tokens.some((token) => token.includes(word) || word.includes(token)));
    if (hit) group.forEach((word) => set.add(word));
  }
  return [...set];
}

function productHaystack(product: Product): string {
  return normalize(
    [
      product.name,
      product.nameAm ?? "",
      product.description ?? "",
      product.category.name,
      product.category.nameAm ?? "",
      product.unit.name,
    ].join(" "),
  );
}

export function parseBudget(query: string): number | null {
  const text = normalize(query);
  const patterns = [
    /(\d+(?:\.\d+)?)\s*(?:etb|birr|ብር)/,
    /(?:under|below|less than|max|up to|within|budget)[^\d]{0,10}(\d+(?:\.\d+)?)/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  return null;
}

export function matchesQuery(product: Product, query: string): boolean {
  const terms = expandTokens(tokenize(query));
  if (terms.length === 0) return true;
  const haystack = productHaystack(product);
  return terms.some((term) => haystack.includes(term));
}

function reasonFor(product: Product, language: Language, budget: number | null, hasQuery: boolean): string {
  const price = Number(product.price);
  if (budget !== null && price <= budget) {
    return language === "am" ? "በበጀትዎ ውስጥ ይገኛል" : "Fits your budget";
  }
  if (product.isFeatured) {
    return language === "am" ? "ተመራጭ ምርት" : "Featured pick";
  }
  if (!product.canOrder) {
    return language === "am" ? "አሁን አይገኝም" : "Currently unavailable";
  }
  if (!hasQuery) {
    return language === "am" ? "ተወዳጅ ምርጫ" : "Popular pick";
  }
  return language === "am" ? "በጥያቄዎ መሰረት" : "Matches your request";
}

export function recommend(products: Product[], query: string, language: Language, limit = 4): AssistantSuggestion[] {
  const budget = parseBudget(query);
  const terms = expandTokens(tokenize(query));
  const unitOnly = terms.length === 0 && budget === null;

  const scored = products
    .filter((product) => product.canOrder)
    .map((product) => {
      const haystack = productHaystack(product);
      let score = unitOnly ? (product.isFeatured ? 3 : 1) : 0;

      for (const term of terms) {
        if (haystack.includes(term)) score += term.length > 2 ? 2 : 1;
      }

      if (product.isFeatured) score += 1;

      if (budget !== null) {
        const price = Number(product.price);
        score += price <= budget ? 4 : -6;
      }

      return { product, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || Number(a.product.price) - Number(b.product.price))
    .slice(0, limit);

  return scored.map(({ product }) => ({
    product,
    reason: reasonFor(product, language, budget, terms.length > 0 || budget !== null),
  }));
}

export const QUICK_PROMPTS = [
  { en: "Breakfast for two", am: "የሁለት ሰው ቁርስ", query: "breakfast for two" },
  { en: "Yogurt under 100 ETB", am: "ከ100 ብር በታች እርጎ", query: "yogurt under 100 ETB" },
  { en: "High-protein picks", am: "ከፍተኛ ፕሮቲን", query: "high protein" },
  { en: "Family pack", am: "የቤተሰብ ጥቅል", query: "family pack" },
  { en: "Fresh cheese", am: "ትኩስ አይብ", query: "fresh cheese" },
] as const;
