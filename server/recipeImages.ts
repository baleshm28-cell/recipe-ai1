import { normalizeCulinaryDishName, normalizeCulinaryWord } from './culinarySpelling.ts';

/**
 * Exact-dish real recipe photograph retriever — strictly isolated from RAG knowledge retrieval.
 * Internet access here is used ONLY to borrow genuine, unedited food photographs matching a dish name.
 * Never edits, enhances, filters, or generates images; never returns recipe text or instructions.
 */

interface CacheEntry {
  url: string | null;
  expiresAt: number;
}

interface CandidateItem {
  url: string;
  title: string;
  context: string;
  width?: number;
  height?: number;
  sourceBoost?: number;
}

const CACHE_HIT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const CACHE_MISS_TTL_MS = 10 * 60 * 1000; // 10 minutes
const REQUEST_TIMEOUT_MS = 6500;
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 RecipeAI/1.0';
const WIKI_USER_AGENT = 'RecipeAIApp/1.0 (https://recipe-ai.local; culinary photograph lookup)';

const imageCache = new Map<string, CacheEntry>();
const inFlightLookups = new Map<string, Promise<string | null>>();

// Only strip conversational/filler words; KEEP qualifiers like classic, spicy, masala, cheese, hyderabadi!
const FILLER_WORDS = new Set([
  'the', 'and', 'with', 'for', 'style', 'recipe', 'recipes', 'how', 'to', 'make',
  'of', 'in', 'a', 'an', 'on', 'dish', 'food', 'type', 'homemade', 'easy', 'quick',
]);

// Style adjectives that may be trimmed ONLY as a secondary exact-dish fallback (never drop cheese/masala/butter/paneer)
const SOFT_QUALIFIER_WORDS = new Set([
  'classic', 'traditional', 'authentic', 'special', 'simple', 'best', 'crispy',
  'soft', 'mumbai', 'indian', 'street', 'home', 'style',
]);

const BLOCKED_DOMAINS = [
  'amazon.', 'flipkart.', 'bigbasket.', 'blinkit.', 'zepto.', 'jiomart.',
  'walmart.', 'target.', 'ebay.', 'boropantry.', 'indiamart.', 'tradeindia.',
  'ubuy.', 'etsy.', 'redbubble.', 'zazzle.',
  'shutterstock.', 'dreamstime.', 'istockphoto.', 'alamy.', '123rf.',
  'depositphotos.', 'gettyimages.', 'vecteezy.', 'freepik.', 'pngtree.', 'cleanpng.',
];

const REJECT_WORDS = [
  'logo', 'icon', 'diagram', 'chart', 'map', 'flag', 'poster', 'advertisement',
  'advert', 'packet', 'packaging', 'wrapper', 'label', 'barcode', 'nutrition',
  'pouch', 'sachet', 'carton', 'mrp', 'grocery', 'supermarket', 'shelf', 'buy online',
  'meme', 'cartoon', 'drawing', 'illustration', 'vector', 'clipart', 'screenshot',
  'menu', 'receipt', 'building', 'person', 'portrait', 'selfie', 'book', 'magazine',
  'cover', 'stamp', 'coin', 'birthday', 'celebration', 'conference', 'festival',
  'wikipedia s', 'meetup', 'raw cheese', 'cheese fresh', 'indian cheese',
  'cheese block', 'raw meat', 'spice jar', 'spice powder', 'ingredient list',
  'midjourney', 'dall e', 'dalle', 'ai generated', 'stable diffusion',
];

function expandTokenVariants(token: string): string[] {
  const norm = normalizeCulinaryWord(token) || token.toLowerCase();
  const variants = new Set([token.toLowerCase(), norm]);
  if (norm === 'maggi') variants.add('maggie');
  if (norm === 'paneer') variants.add('panir');
  if (norm === 'biryani') variants.add('biriyani');
  if (norm === 'dosa') variants.add('dosai');
  if (norm === 'idli') variants.add('idly');
  if (norm === 'chana') variants.add('channa');
  if (norm === 'dal') variants.add('daal');
  if (norm === 'chilli') variants.add('chili');
  if (norm === 'golgappa') {
    variants.add('pani');
    variants.add('puri');
  }
  if (norm === 'ladoo') {
    variants.add('laddoo');
    variants.add('laddu');
  }
  if (norm.endsWith('s') && norm.length > 4) variants.add(norm.slice(0, -1));
  return Array.from(variants);
}

function tokenizeDish(text: string): string[] {
  const normalized = normalizeCulinaryDishName(text);
  return normalized
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !FILLER_WORDS.has(w));
}

export function isSafeExternalImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 800) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    return false;
  }

  if (BLOCKED_DOMAINS.some((d) => host.includes(d))) {
    return false;
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (
    lowerPath.endsWith('.svg') ||
    lowerPath.includes('.svg/') ||
    lowerPath.endsWith('.gif') ||
    lowerPath.endsWith('.pdf') ||
    lowerPath.endsWith('.ico')
  ) {
    return false;
  }
  return true;
}

function scoreCandidate(
  candidate: CandidateItem,
  dishTokens: string[],
  mustIncludeTokens: string[]
): number {
  const combinedRaw = `${candidate.title} ${candidate.context} ${candidate.url}`;
  const combined = combinedRaw.toLowerCase();
  const normalizedCombined = normalizeCulinaryDishName(combinedRaw);

  for (const bad of REJECT_WORDS) {
    if (combined.includes(bad) && !dishTokens.some((qt) => bad.includes(qt))) {
      return -1;
    }
  }

  // Never allow packaging weight markers in URLs/titles (e.g. 70g, 280g, 560g packs)
  if (/\b\d{2,4}\s?(?:g|gm|gms|grams|kg|ml)\b/.test(combined) && /\b(maggi|noodle|packet|pack|masala)\b/.test(combined)) {
    return -1;
  }

  if (dishTokens.length === 0) return -1;

  const lowerTitle = `${candidate.title} ${candidate.url.split('/').pop() || ''}`.toLowerCase();
  let matchedCount = 0;
  let titleHits = 0;

  for (const tok of dishTokens) {
    const variants = expandTokenVariants(tok);
    const inTitle = variants.some((v) => lowerTitle.includes(v));
    const inAny = inTitle || variants.some((v) => combined.includes(v) || normalizedCombined.includes(v));
    if (inAny) {
      matchedCount++;
      if (inTitle) titleHits++;
    }
  }

  if (matchedCount === 0) return -1;

  // Enforce strict minimum matching tokens so single generic words (e.g., "paneer" -> raw cheese) never slip through
  const minRequired =
    dishTokens.length === 1
      ? 1
      : dishTokens.length === 2
      ? 2
      : Math.max(2, dishTokens.length - 1);

  if (matchedCount < minRequired) {
    return -1;
  }

  // Ensure the distinctive core noun(s) match (e.g. "maggi", "biryani", "paneer", "dosa", "samosa")
  for (const core of mustIncludeTokens) {
    const variants = expandTokenVariants(core);
    const hit = variants.some((v) => combined.includes(v) || normalizedCombined.includes(v));
    if (!hit) return -1;
  }

  // For single-token queries like "Maggi" or "Samosa", ensure cooked culinary dish context
  const hasCookedFoodContext =
    /\b(recipe|cooked|bowl|plate|plated|dish|food|curry|gravy|chutney|thali|noodles?|biryani|masala|street food|indian food|homemade|kitchen|serve|hot|fresh|crispy|tadka|fry|fried|roast|snack|meal|lunch|dinner|breakfast|samosas?|pakoras?|puris?|dosa|idli|vada|paratha)\b/.test(
      combined
    );

  if (dishTokens.length === 1 && !hasCookedFoodContext && (candidate.sourceBoost || 0) < 6) {
    return -1;
  }

  // Prevent flavor mixups unless the exact dish phrase appears cleanly
  const fullPhrase = dishTokens.join(' ');
  const exactPhrasePresent = normalizedCombined.includes(fullPhrase);
  if (!exactPhrasePresent) {
    if (!dishTokens.includes('cheese') && /\bcheese\b/.test(lowerTitle)) {
      return -1;
    }
    if (!dishTokens.includes('pizza') && /\bpizza\b/.test(lowerTitle)) {
      return -1;
    }
  }

  let score = matchedCount * 15 + titleHits * 8 + (candidate.sourceBoost || 0);
  if (hasCookedFoodContext) score += 6;
  if (candidate.url.includes('pinimg.com')) score -= 3;

  if (exactPhrasePresent) score += 16;

  if (candidate.width && candidate.height) {
    if (candidate.width < 260 || candidate.height < 180) return -1;
    const ratio = candidate.width / candidate.height;
    if (ratio < 0.5 || ratio > 2.6) return -1;
    if (ratio >= 1.0 && ratio <= 1.95) score += 5;
    if (candidate.width >= 600) score += 3;
  }

  return score;
}

let ddgQueueTail: Promise<void> = Promise.resolve();
let ddgCooldownUntil = 0;

async function runDdgTask<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  if (Date.now() < ddgCooldownUntil) return fallback;
  let release!: () => void;
  const prev = ddgQueueTail;
  ddgQueueTail = new Promise<void>((res) => {
    release = res;
  });
  await prev;
  try {
    if (Date.now() < ddgCooldownUntil) return fallback;
    await new Promise((r) => setTimeout(r, 350));
    return await fn();
  } finally {
    release();
  }
}

async function fetchDuckDuckGoFoodImages(
  searchPhrase: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  return runDdgTask(async () => {
    try {
      const query = `${searchPhrase} cooked dish food -pack -packet -pouch -logo -wrapper -amazon -flipkart`;
      const tokenPageRes = await fetch(
        `https://duckduckgo.com/?q=${encodeURIComponent(query)}&ia=images&iax=images`,
        {
          headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }
      );
      if (!tokenPageRes.ok) {
        if (tokenPageRes.status === 403 || tokenPageRes.status === 429) {
          ddgCooldownUntil = Date.now() + 90_000;
        }
        return [];
      }
      const html = await tokenPageRes.text();
      const vqdMatch =
        html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([0-9-]+)&/);
      if (!vqdMatch?.[1]) return [];

      const imgApiUrl = `https://duckduckgo.com/i.js?l=in-en&o=json&q=${encodeURIComponent(
        query
      )}&vqd=${encodeURIComponent(vqdMatch[1])}&f=,,,,,&p=1`;

      const imgRes = await fetch(imgApiUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Referer: 'https://duckduckgo.com/',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!imgRes.ok) {
        if (imgRes.status === 403 || imgRes.status === 429 || imgRes.status === 202) {
          ddgCooldownUntil = Date.now() + 90_000;
        }
        return [];
      }
      const rawBody = await imgRes.text();
      if (!rawBody.trim().startsWith('{')) {
        ddgCooldownUntil = Date.now() + 90_000;
        return [];
      }

      const data = JSON.parse(rawBody) as {
        results?: Array<{
          image?: string;
          thumbnail?: string;
          title?: string;
          source?: string;
          width?: number;
          height?: number;
        }>;
      };

      const scored: Array<CandidateItem & { score: number }> = [];
      for (const r of data.results || []) {
        const candidateUrl = r.image || r.thumbnail;
        if (!isSafeExternalImageUrl(candidateUrl)) continue;
        const item: CandidateItem = {
          url: candidateUrl,
          title: r.title || '',
          context: `${r.source || ''} recipe cooked dish`,
          width: r.width,
          height: r.height,
          sourceBoost: 8,
        };
        const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
        if (sc > 0) scored.push({ ...item, score: sc });
      }
      return scored.sort((a, b) => b.score - a.score).slice(0, 6);
    } catch {
      return [];
    }
  }, []);
}

async function fetchWikipediaSummaryImage(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  try {
    const slug = dishName.trim().replace(/\s+/g, '_');
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`,
      {
        headers: { 'User-Agent': WIKI_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      title?: string;
      description?: string;
      extract?: string;
      thumbnail?: { source?: string; width?: number; height?: number };
      originalimage?: { source?: string; width?: number; height?: number };
    };

    const summaryText = `${data.title || ''} ${data.description || ''} ${data.extract || ''}`.toLowerCase();
    const isFoodArticle =
      /\b(dish|food|snack|curry|noodle|rice|bread|sweet|dessert|beverage|street food|indian|cuisine|chaat|flatbread|dumpling)\b/.test(
        summaryText
      );
    if (!isFoodArticle) return [];

    const imgUrl = data.thumbnail?.source || data.originalimage?.source;
    if (!isSafeExternalImageUrl(imgUrl)) return [];

    // Canonical Wikipedia page resolved from exact dish slug (e.g. "Chicken_biryani" -> "Biryani",
    // "Paneer_butter_masala" -> "Shahi paneer"). Still strictly apply REJECT_WORDS & image dimensions.
    const item: CandidateItem = {
      url: imgUrl,
      title: `${dishName} ${data.title || ''}`,
      context: `${data.description || ''} ${data.extract?.slice(0, 140) || ''}`,
      width: data.thumbnail?.width || data.originalimage?.width,
      height: data.thumbnail?.height || data.originalimage?.height,
      sourceBoost: 6,
    };

    const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
    return sc > 0 ? [item] : [];
  } catch {
    return [];
  }
}

async function fetchWikipediaSearchImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      `${dishName} dish`
    )}&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=800&format=json`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            thumbnail?: { source?: string; width?: number; height?: number };
          }
        >;
      };
    };

    const scored: Array<CandidateItem & { score: number }> = [];
    for (const page of Object.values(data.query?.pages || {})) {
      const thumb = page.thumbnail;
      if (!thumb || !isSafeExternalImageUrl(thumb.source)) continue;
      const item: CandidateItem = {
        url: thumb.source,
        title: page.title || '',
        context: 'dish food',
        width: thumb.width,
        height: thumb.height,
        sourceBoost: 5,
      };
      const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
      if (sc > 0) scored.push({ ...item, score: sc });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 4);
  } catch {
    return [];
  }
}

async function fetchTheMealDbImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  try {
    const res = await fetch(
      `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(dishName)}`,
      {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      meals?: Array<{ strMeal?: string; strCategory?: string; strArea?: string; strMealThumb?: string }>;
    };
    const scored: Array<CandidateItem & { score: number }> = [];
    for (const m of data.meals || []) {
      if (!isSafeExternalImageUrl(m.strMealThumb)) continue;
      const item: CandidateItem = {
        url: m.strMealThumb,
        title: m.strMeal || '',
        context: `${m.strArea || ''} ${m.strCategory || ''} cooked dish recipe`,
        sourceBoost: 9,
      };
      const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
      if (sc > 0) scored.push({ ...item, score: sc });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 3);
  } catch {
    return [];
  }
}

async function fetchPexelsImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  const apiKey = process.env.PEXELS_API_KEY?.trim();
  if (!apiKey) return [];
  try {
    const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(
      `${dishName} food dish`
    )}&per_page=6&orientation=landscape`;
    const res = await fetch(url, {
      headers: { Authorization: apiKey },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      photos?: Array<{ alt?: string; width?: number; height?: number; src?: { large?: string; medium?: string } }>;
    };
    const scored: Array<CandidateItem & { score: number }> = [];
    for (const p of data.photos || []) {
      const candidate = p.src?.large || p.src?.medium;
      if (!isSafeExternalImageUrl(candidate)) continue;
      const item: CandidateItem = {
        url: candidate,
        title: p.alt || '',
        context: 'food dish',
        width: p.width,
        height: p.height,
        sourceBoost: 6,
      };
      const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
      if (sc > 0) scored.push({ ...item, score: sc });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 3);
  } catch {
    return [];
  }
}

async function fetchWikimediaCommonsImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  const queryOnce = async (searchStr: string): Promise<{ busy: boolean; items: CandidateItem[] }> => {
    try {
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        searchStr
      )}&gsrlimit=8&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800&format=json`;
      const res = await fetch(url, {
        headers: { 'User-Agent': WIKI_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) return { busy: false, items: [] };
      const data = (await res.json()) as {
        error?: { code?: string };
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                mime?: string;
                width?: number;
                height?: number;
                thumburl?: string;
                url?: string;
              }>;
            }
          >;
        };
      };
      if (data.error?.code) {
        return { busy: data.error.code.includes('too-busy'), items: [] };
      }

      const scored: Array<CandidateItem & { score: number }> = [];
      for (const page of Object.values(data.query?.pages || {})) {
        const info = page.imageinfo?.[0];
        if (!info) continue;
        if (!info.mime || !/^image\/(jpeg|png|webp)$/.test(info.mime)) continue;
        const candidate = info.thumburl || info.url;
        if (!isSafeExternalImageUrl(candidate)) continue;
        const cleanTitle = (page.title || '').replace(/^File:/i, '').replace(/[_-]+/g, ' ');
        const item: CandidateItem = {
          url: candidate,
          title: cleanTitle,
          context: 'dish food',
          width: info.width,
          height: info.height,
          sourceBoost: 6,
        };
        const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
        if (sc > 0) scored.push({ ...item, score: sc });
      }
      return {
        busy: false,
        items: scored.sort((a, b) => b.score - a.score).slice(0, 4),
      };
    } catch {
      return { busy: false, items: [] };
    }
  };

  const primaryPhrase = dishTokens.join(' ') || dishName;
  const first = await queryOnce(primaryPhrase);
  if (first.items.length > 0 || first.busy) return first.items;

  const altPhrase = dishTokens
    .map((tok) => {
      const variants = expandTokenVariants(tok);
      return variants[1] || variants[0];
    })
    .join(' ');
  if (altPhrase && altPhrase !== primaryPhrase) {
    const second = await queryOnce(altPhrase);
    return second.items;
  }
  return [];
}

let openverseBackoffUntil = 0;

async function fetchOpenverseImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  if (Date.now() < openverseBackoffUntil) return [];
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(
      dishName
    )}&page_size=10&mature=false`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 429) {
      openverseBackoffUntil = Date.now() + 30 * 60 * 1000;
      return [];
    }
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        thumbnail?: string;
        width?: number;
        height?: number;
        tags?: Array<{ name?: string }>;
      }>;
    };

    const scored: Array<CandidateItem & { score: number }> = [];
    for (const itemData of data.results || []) {
      const cleanDirect = itemData.url ? itemData.url.split('?')[0] : '';
      const candidate =
        itemData.url && isSafeExternalImageUrl(itemData.url) && /\.(jpe?g|png|webp)$/i.test(cleanDirect)
          ? itemData.url
          : itemData.thumbnail;
      if (!isSafeExternalImageUrl(candidate)) continue;
      const tagsText = (itemData.tags || []).map((t) => t.name || '').join(' ');
      const item: CandidateItem = {
        url: candidate,
        title: itemData.title || '',
        context: `${tagsText} dish food`,
        width: itemData.width,
        height: itemData.height,
        sourceBoost: 6,
      };
      const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
      if (sc > 0) scored.push({ ...item, score: sc });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 5);
  } catch {
    return [];
  }
}

async function fetchWikipediaEmbeddedImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
      dishName.trim()
    )}&redirects=1&generator=images&gimlimit=10&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800&format=json`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKI_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              mime?: string;
              width?: number;
              height?: number;
              thumburl?: string;
              url?: string;
            }>;
          }
        >;
      };
    };

    const scored: Array<CandidateItem & { score: number }> = [];
    for (const page of Object.values(data.query?.pages || {})) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      if (!info.mime || !/^image\/(jpeg|png|webp)$/.test(info.mime)) continue;
      const candidate = info.thumburl || info.url;
      if (!isSafeExternalImageUrl(candidate)) continue;
      const cleanTitle = (page.title || '').replace(/^File:/i, '').replace(/[_-]+/g, ' ');
      const item: CandidateItem = {
        url: candidate,
        title: cleanTitle,
        context: `${dishName} dish food`,
        width: info.width,
        height: info.height,
        sourceBoost: 4,
      };
      const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
      if (sc > 0) scored.push({ ...item, score: sc });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 4);
  } catch {
    return [];
  }
}

async function fetchFlickrPublicFoodImages(
  dishName: string,
  dishTokens: string[],
  mustIncludeTokens: string[]
): Promise<CandidateItem[]> {
  try {
    const tags = dishTokens.slice(0, 4).join(',');
    if (!tags) return [];
    const url = `https://www.flickr.com/services/feeds/photos_public.gne?format=json&nojsoncallback=1&tagmode=all&tags=${encodeURIComponent(
      tags
    )}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{ title?: string; media?: { m?: string } }>;
    };

    const scored: Array<CandidateItem & { score: number }> = [];
    for (const entry of data.items || []) {
      const mUrl = entry.media?.m;
      if (!mUrl) continue;
      // Upgrade Flickr thumbnail (_m.jpg = 240px) to standard _z.jpg (640px); verifyReachableImage checks availability
      const largeUrl = mUrl.replace(/_m\.(jpe?g|png)$/i, '_z.$1');
      if (!isSafeExternalImageUrl(largeUrl)) continue;
      // IMPORTANT: Ignore entry.tags (users bulk-tag unrelated photos) — validate strictly against entry.title!
      const title = (entry.title || '').trim();
      const item: CandidateItem = {
        url: largeUrl,
        title,
        context: 'food dish recipe',
        sourceBoost: 4,
      };
      // Require ALL mustIncludeTokens to appear in the actual photo title
      const normTitle = normalizeCulinaryDishName(title);
      const allMustInTitle = mustIncludeTokens.every((core) =>
        expandTokenVariants(core).some((v) => title.toLowerCase().includes(v) || normTitle.includes(v))
      );
      if (!allMustInTitle) continue;

      const sc = scoreCandidate(item, dishTokens, mustIncludeTokens);
      if (sc > 0) scored.push({ ...item, score: sc });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 4);
  } catch {
    return [];
  }
}

async function verifyReachableImage(url: string): Promise<boolean> {
  try {
    const isWiki = url.includes('wikimedia.org') || url.includes('wikipedia.org');
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': isWiki ? WIKI_USER_AGENT : USER_AGENT,
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return false;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp|avif)/.test(contentType)) return false;
    const contentLen = Number(res.headers.get('content-length') || '0');
    if (contentLen > 0 && contentLen < 2500) return false;
    await res.body?.cancel().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

function buildExactSearchVariants(recipeName: string): Array<{
  phrase: string;
  tokens: string[];
  mustInclude: string[];
}> {
  const correctedFull = normalizeCulinaryDishName(recipeName);
  const fullTokens = tokenizeDish(recipeName);
  if (fullTokens.length === 0) return [];

  const coreTokens = fullTokens.filter((t) => !SOFT_QUALIFIER_WORDS.has(t));
  const mustInclude = coreTokens.length > 0 ? coreTokens : [fullTokens[fullTokens.length - 1]];

  const variants: Array<{ phrase: string; tokens: string[]; mustInclude: string[] }> = [];

  // Search core dish phrase first when soft adjectives (like "Classic", "Crispy") wrap an exact dish name
  // so we hit Wikipedia / Openverse / Commons accurately in 1 pass without wasting API quota.
  if (coreTokens.length >= 1 && coreTokens.join(' ') !== fullTokens.join(' ')) {
    variants.push({
      phrase: coreTokens.join(' '),
      tokens: coreTokens,
      mustInclude,
    });
  }

  variants.push({
    phrase: correctedFull || fullTokens.join(' '),
    tokens: fullTokens,
    mustInclude,
  });

  return variants;
}

async function resolveDishImageInternal(recipeName: string): Promise<string | null> {
  const variants = buildExactSearchVariants(recipeName);
  if (variants.length === 0) return null;

  for (const v of variants) {
    const [
      mealDbList,
      pexelsList,
      wikiSummaryList,
      openverseList,
      ddgList,
      wikiSearchList,
      wikiEmbeddedList,
      commonsList,
      flickrList,
    ] = await Promise.all([
      fetchTheMealDbImages(v.phrase, v.tokens, v.mustInclude),
      fetchPexelsImages(v.phrase, v.tokens, v.mustInclude),
      fetchWikipediaSummaryImage(v.phrase, v.tokens, v.mustInclude),
      fetchOpenverseImages(v.phrase, v.tokens, v.mustInclude),
      fetchDuckDuckGoFoodImages(v.phrase, v.tokens, v.mustInclude),
      fetchWikipediaSearchImages(v.phrase, v.tokens, v.mustInclude),
      fetchWikipediaEmbeddedImages(v.phrase, v.tokens, v.mustInclude),
      fetchWikimediaCommonsImages(v.phrase, v.tokens, v.mustInclude),
      fetchFlickrPublicFoodImages(v.phrase, v.tokens, v.mustInclude),
    ]);

    const seenUrls = new Set<string>();
    const orderedCandidates: CandidateItem[] = [
      ...mealDbList,
      ...pexelsList,
      ...ddgList,
      ...openverseList,
      ...wikiSummaryList,
      ...wikiSearchList,
      ...wikiEmbeddedList,
      ...commonsList,
      ...flickrList,
    ].filter((item) => {
      if (seenUrls.has(item.url)) return false;
      seenUrls.add(item.url);
      return true;
    });

    for (const candidate of orderedCandidates.slice(0, 8)) {
      const ok = await verifyReachableImage(candidate.url);
      if (ok) {
        return `/api/image-proxy?url=${encodeURIComponent(candidate.url)}`;
      }
    }
  }

  return null;
}

export async function fetchRecipeImageUrl(
  recipeName: string,
  _category?: string,
  _variety?: string
): Promise<string | null> {
  const normalizedName = normalizeCulinaryDishName(recipeName);
  if (!normalizedName) return null;

  const cached = imageCache.get(normalizedName);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const existingFlight = inFlightLookups.get(normalizedName);
  if (existingFlight) {
    return existingFlight;
  }

  const flight = resolveDishImageInternal(recipeName)
    .then((resolvedUrl) => {
      if (imageCache.size > 600) {
        const firstKey = imageCache.keys().next().value;
        if (firstKey) imageCache.delete(firstKey);
      }
      imageCache.set(normalizedName, {
        url: resolvedUrl,
        expiresAt: Date.now() + (resolvedUrl ? CACHE_HIT_TTL_MS : CACHE_MISS_TTL_MS),
      });
      return resolvedUrl;
    })
    .catch(() => null)
    .finally(() => {
      inFlightLookups.delete(normalizedName);
    });

  inFlightLookups.set(normalizedName, flight);
  return flight;
}
