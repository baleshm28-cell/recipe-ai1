import { GoogleGenAI } from '@google/genai';
import { fetchRecipeImageUrl } from './recipeImages.ts';
import type { FirestoreRecipeRecord } from './firebaseAuth.ts';

export interface IndiaTrendingItem {
  id: string;
  recipeName: string;
  tag: string;
  subtitle: string;
  sourceLabel: string;
  imageUrl: string | null;
  inKnowledgeBase: boolean;
}

interface RawTrendCandidate {
  recipeName: string;
  tag: string;
  subtitle: string;
  sourceLabel: string;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RSS_TIMEOUT_MS = 7000;

let cachedTrends: { items: Omit<IndiaTrendingItem, 'inKnowledgeBase'>[]; expiresAt: number } | null = null;
let inFlightFetch: Promise<Omit<IndiaTrendingItem, 'inKnowledgeBase'>[]> | null = null;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractRssTitles(xml: string, maxItems: number): Array<{ title: string; pubDate: string }> {
  const results: Array<{ title: string; pubDate: string }> = [];
  const regex = /<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>(?:[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>)?/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null && results.length < maxItems) {
    const title = decodeHtmlEntities(match[1] || '');
    const pubDate = decodeHtmlEntities(match[2] || '');
    if (title) results.push({ title, pubDate });
  }
  return results;
}

// Known Indian food dishes to match cleanly inside live India RSS headlines as deterministic fallback
const KNOWN_INDIAN_DISH_PATTERNS: Array<{ pattern: RegExp; recipeName: string; tag: string }> = [
  { pattern: /\bjhalmuri\b/i, recipeName: 'Jhalmuri', tag: 'Top India Search' },
  { pattern: /\bbiryani\b/i, recipeName: 'Hyderabadi Biryani', tag: 'Trending in India' },
  { pattern: /\bgolgappas?\b|\bpani\s*puri\b/i, recipeName: 'Pani Puri (Golgappa)', tag: 'Viral in India' },
  { pattern: /\bsamosas?\b/i, recipeName: 'Crispy Samosa', tag: 'Viral in India' },
  { pattern: /\bidlis?\b/i, recipeName: 'Soft South Indian Idli', tag: 'Trending in India' },
  { pattern: /\bpaneer\s*tikka\b/i, recipeName: 'Paneer Tikka', tag: 'Trending in India' },
  { pattern: /\bbutter\s*chicken\b/i, recipeName: 'Butter Chicken', tag: 'Trending in India' },
  { pattern: /\bchole\s*bhature\b|\bbhature\b/i, recipeName: 'Chole Bhature', tag: 'Top India Search' },
  { pattern: /\bmasala\s*dosa\b|\bdosa\b/i, recipeName: 'Masala Dosa', tag: 'India Favourite' },
  { pattern: /\bmaggi\b/i, recipeName: 'Classic Masala Maggi', tag: 'Trending Snack' },
  { pattern: /\bpanchamrit\b/i, recipeName: 'Panchamrit', tag: 'Top India Search' },
  { pattern: /\bchurma\s*ladd?oo\b/i, recipeName: 'Churma Laddoo', tag: 'Top India Search' },
  { pattern: /\bkaju\s*katli\b/i, recipeName: 'Kaju Katli', tag: 'Festive Trend' },
  { pattern: /\bvada\s*pav\b/i, recipeName: 'Mumbai Vada Pav', tag: 'Street Food Trend' },
  { pattern: /\bpav\s*bhaji\b/i, recipeName: 'Pav Bhaji', tag: 'Street Food Trend' },
  { pattern: /\bdal\s*makhani\b/i, recipeName: 'Dal Makhani', tag: 'Classic Trend' },
  { pattern: /\bpalak\s*paneer\b/i, recipeName: 'Palak Paneer', tag: 'India Favourite' },
  { pattern: /\bgulab\s*jamun\b/i, recipeName: 'Gulab Jamun', tag: 'Sweet Trend' },
  { pattern: /\bpoha\b/i, recipeName: 'Kanda Poha', tag: 'Morning Trend' },
  { pattern: /\bparatha\b/i, recipeName: 'Aloo Paratha', tag: 'India Breakfast' },
  { pattern: /\bpakora\b|\bpakoda\b/i, recipeName: 'Crispy Veg Pakora', tag: 'Monsoon Favorite' },
  { pattern: /\bbaingan\s*masala\b/i, recipeName: 'Baingan Masala', tag: 'Fresh Recipe' },
];

async function fetchLiveIndiaFoodFeeds(): Promise<{
  newsHeadlines: string[];
  indiaRecipeTitles: string[];
}> {
  const newsUrl =
    'https://news.google.com/rss/search?q=(trending+OR+viral+OR+%22most-searched%22)+(recipe+OR+dish+OR+food)+India&hl=en-IN&gl=IN&ceid=IN:en';
  const hebbarsUrl = 'https://hebbarskitchen.com/feed/';

  const [newsRes, hebbarsRes] = await Promise.allSettled([
    fetch(newsUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 RecipeAI/1.0' },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
    }),
    fetch(hebbarsUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 RecipeAI/1.0' },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
    }),
  ]);

  let newsHeadlines: string[] = [];
  if (newsRes.status === 'fulfilled' && newsRes.value.ok) {
    const xml = await newsRes.value.text();
    newsHeadlines = extractRssTitles(xml, 20).map((i) => i.title);
  }

  let indiaRecipeTitles: string[] = [];
  if (hebbarsRes.status === 'fulfilled' && hebbarsRes.value.ok) {
    const xml = await hebbarsRes.value.text();
    indiaRecipeTitles = extractRssTitles(xml, 14)
      .map((i) => i.title.split('|')[0].replace(/\brecipe\b/gi, '').replace(/[–—-].*$/, '').trim())
      .filter((t) => t.length >= 3 && t.length <= 50);
  }

  return { newsHeadlines, indiaRecipeTitles };
}

async function extractDishesFromFeedsWithGemini(
  newsHeadlines: string[],
  indiaRecipeTitles: string[]
): Promise<RawTrendCandidate[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || (newsHeadlines.length === 0 && indiaRecipeTitles.length === 0)) {
    return [];
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const prompt = `Extract 10 distinct, currently trending INDIAN food recipes/dishes ONLY from these live Indian food news headlines and Indian recipe feeds.
Do NOT include non-Indian dishes (no croissants unless fused, no sushi, no Italian-only dishes).
Return ONLY raw JSON array (no markdown fences) of objects with:
- "recipeName": concise canonical Indian dish name (e.g., "Jhalmuri", "Hyderabadi Biryani", "Pani Puri", "Samosa", "Masala Dosa", "Baingan Masala", "Classic Masala Maggi", "Panchamrit", "Chole Bhature")
- "tag": 2-3 word Indian trend badge (e.g., "Trending in India", "Viral Street Food", "Top India Search")
- "subtitle": 5-8 word short line about why it is trending in India right now (no recipe instructions or ingredients).

LIVE INDIA FOOD HEADLINES:
${newsHeadlines.slice(0, 14).map((h) => `- ${h}`).join('\n')}

LATEST INDIAN RECIPES FEED:
${indiaRecipeTitles.slice(0, 10).map((t) => `- ${t}`).join('\n')}`;

    const res = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      store: false,
      generation_config: { thinking_level: 'minimal' },
    });

    const rawText = (res.output_text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(rawText) as Array<{ recipeName?: string; tag?: string; subtitle?: string }>;
    if (!Array.isArray(parsed)) return [];

    return parsed
      .map((item) => ({
        recipeName: String(item.recipeName || '').trim().slice(0, 60),
        tag: String(item.tag || 'Trending in India').trim().slice(0, 28),
        subtitle: String(item.subtitle || 'Trending across India right now').trim().slice(0, 72),
        sourceLabel: 'India Live Trends',
      }))
      .filter((item) => item.recipeName.length >= 3);
  } catch {
    return [];
  }
}

function extractDishesDeterministically(
  newsHeadlines: string[],
  indiaRecipeTitles: string[]
): RawTrendCandidate[] {
  const candidates: RawTrendCandidate[] = [];
  const seen = new Set<string>();
  const add = (c: RawTrendCandidate) => {
    const key = c.recipeName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(c);
  };

  const combinedNews = newsHeadlines.join(' \n ');
  for (const entry of KNOWN_INDIAN_DISH_PATTERNS) {
    if (entry.pattern.test(combinedNews)) {
      add({
        recipeName: entry.recipeName,
        tag: entry.tag,
        subtitle: 'Trending in Indian food news today',
        sourceLabel: 'India News Trends',
      });
    }
  }

  for (const title of indiaRecipeTitles) {
    if (candidates.length >= 12) break;
    add({
      recipeName: title,
      tag: 'Trending Indian Dish',
      subtitle: 'Popular Indian recipe pick right now',
      sourceLabel: 'Indian Recipe Feed',
    });
  }

  // Fallback backfill ONLY if live RSS failed completely so minimum of 5 India recipes always render
  const fallbackIndiaDishes: RawTrendCandidate[] = [
    { recipeName: 'Hyderabadi Biryani', tag: 'Top India Search', subtitle: 'India’s #1 ordered & searched dish', sourceLabel: 'India Trends' },
    { recipeName: 'Masala Dosa', tag: 'India Favourite', subtitle: 'Crispy South Indian classic trending nationwide', sourceLabel: 'India Trends' },
    { recipeName: 'Pani Puri (Golgappa)', tag: 'Viral Street Food', subtitle: 'Street food sensation trending across India', sourceLabel: 'India Trends' },
    { recipeName: 'Samosa', tag: 'Trending Snack', subtitle: 'Iconic crispy evening snack across India', sourceLabel: 'India Trends' },
    { recipeName: 'Paneer Tikka', tag: 'Popular in India', subtitle: 'Charred tandoori favourite trending this week', sourceLabel: 'India Trends' },
    { recipeName: 'Chole Bhature', tag: 'North India Hit', subtitle: 'Classic indulgent platter loved nationwide', sourceLabel: 'India Trends' },
    { recipeName: 'Jhalmuri', tag: 'Trending in India', subtitle: 'Top searched Indian street snack this year', sourceLabel: 'India Trends' },
  ];

  for (const item of fallbackIndiaDishes) {
    if (candidates.length >= 10) break;
    add(item);
  }

  return candidates;
}

async function buildLiveIndiaTrends(): Promise<Omit<IndiaTrendingItem, 'inKnowledgeBase'>[]> {
  const { newsHeadlines, indiaRecipeTitles } = await fetchLiveIndiaFoodFeeds();

  const [geminiCandidates, deterministicCandidates] = await Promise.all([
    extractDishesFromFeedsWithGemini(newsHeadlines, indiaRecipeTitles),
    Promise.resolve(extractDishesDeterministically(newsHeadlines, indiaRecipeTitles)),
  ]);

  const merged: RawTrendCandidate[] = [];
  const seen = new Set<string>();
  for (const c of [...geminiCandidates, ...deterministicCandidates]) {
    const key = c.recipeName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(c);
  }

  // Resolve real food photos in bounded batches (concurrency = 3) so external image hosts stay healthy
  const candidates = merged.slice(0, 10);
  const resolved: Omit<IndiaTrendingItem, 'inKnowledgeBase'>[] = [];
  for (let i = 0; i < candidates.length; i += 3) {
    const batch = candidates.slice(i, i + 3);
    const batchResults = await Promise.all(
      batch.map(async (item, offset) => {
        const idx = i + offset;
        const cleanForImage = item.recipeName.replace(/\([^)]*\)/g, '').trim();
        const imageUrl = await fetchRecipeImageUrl(cleanForImage, 'Indian', '').catch(() => null);
        return {
          id: `india_trend_${idx}_${cleanForImage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          recipeName: item.recipeName,
          tag: item.tag,
          subtitle: item.subtitle,
          sourceLabel: item.sourceLabel,
          imageUrl,
        };
      })
    );
    resolved.push(...batchResults);
  }

  // Prefer items with real photographs so every banner slide looks rich, keeping minimum 5 slides
  const withPhotos = resolved.filter((r) => Boolean(r.imageUrl));
  const withoutPhotos = resolved.filter((r) => !r.imageUrl);
  const selected = [...withPhotos, ...withoutPhotos].slice(0, 8);

  return selected;
}

export async function getLiveIndiaTrendingRecipes(
  publishedRecipes: FirestoreRecipeRecord[] = []
): Promise<IndiaTrendingItem[]> {
  let baseItems: Omit<IndiaTrendingItem, 'inKnowledgeBase'>[];

  if (cachedTrends && cachedTrends.expiresAt > Date.now() && cachedTrends.items.length >= 5) {
    baseItems = cachedTrends.items;
  } else {
    if (!inFlightFetch) {
      inFlightFetch = buildLiveIndiaTrends().finally(() => {
        inFlightFetch = null;
      });
    }
    baseItems = await inFlightFetch;
    if (baseItems.length >= 5) {
      cachedTrends = {
        items: baseItems,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
    }
  }

  return baseItems.map((item) => {
    const qLower = item.recipeName.toLowerCase().replace(/\([^)]*\)/g, '').trim();
    const matchedRecipe = publishedRecipes.find((r) => {
      const name = r.recipeName.toLowerCase();
      const cat = r.category.toLowerCase();
      const varName = r.variety.toLowerCase();
      return (
        name === qLower ||
        name.includes(qLower) ||
        qLower.includes(name) ||
        (cat && qLower.includes(cat) && (!varName || qLower.includes(varName)))
      );
    });

    return {
      ...item,
      imageUrl: matchedRecipe?.imageUrl || item.imageUrl,
      inKnowledgeBase: Boolean(matchedRecipe),
    };
  });
}
