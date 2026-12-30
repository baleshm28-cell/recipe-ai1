import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import {
  checkIsAdminUser,
  extractBearerToken,
  getFirestoreRestBase,
  getRecipeByIdRest,
  listAllRecipesAdminRest,
  patchRecipeIndexStatusRest,
  requireAdmin,
  runPublishedRecipesQuery,
  verifyCallerToken,
  type AuthenticatedAdminRequest,
  type FirestoreRecipeRecord,
} from './server/firebaseAuth.ts';
import {
  buildStrictRagSystemInstruction,
  detectCountOrListIntent,
  doesRecipeMatchQuery,
  extractConversationRecipeContext,
  extractSignificantTerms,
  filterRecipesBySubject,
  formatExactCountOrListReply,
  formatRagContextForPrompt,
  getMinRagScore,
  getPineconeStatus,
  isRecipeFollowUpQuestion,
  NOT_FOUND_MESSAGE,
  removeRecipeVector,
  searchRecipeVectors,
  upsertRecipeVector,
} from './server/rag.ts';
import { fetchRecipeImageUrl, isSafeExternalImageUrl } from './server/recipeImages.ts';
import { normalizeCulinaryDishName } from './server/culinarySpelling.ts';
import { getLiveIndiaTrendingRecipes } from './server/indiaTrending.ts';
import {
  generateRecipeBatch,
  normalizeRecipeKey,
  type GeneratedRecipeDraftPayload,
} from './server/recipeGenerator.ts';

const PORT = 3000;
const FAST_MODEL = 'gemini-3.5-flash-lite';
const REJECTION_MESSAGE =
  "I'm your Recipe AI Assistant! I can only answer recipe and cooking questions from our administrator-approved recipe knowledge base.";

const app = express();
app.use(express.json({ limit: '10mb' }));

// Security headers suitable for iframe embedding
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const PreferencesSchema = z
  .object({
    preferredCuisine: z.string().max(60).optional(),
    dietType: z.enum(['all', 'vegetarian', 'non-vegetarian', 'vegan', 'eggetarian']).optional(),
    preferredLanguage: z.string().max(40).optional(),
    skillLevel: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
    responseStyle: z.enum(['concise', 'detailed', 'step-by-step']).optional(),
    dietaryPreferences: z.array(z.string().max(40)).max(12).optional(),
    allergies: z.array(z.string().max(40)).max(15).optional(),
  })
  .optional();

const ChatRequestSchema = z.object({
  message: z.string().max(4000).default(''),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      })
    )
    .max(16)
    .optional(),
  imageBase64: z.string().max(8_000_000).optional(),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  attachmentText: z.string().max(8000).optional(),
  attachmentName: z.string().max(120).optional(),
  preferences: PreferencesSchema,
});

const DiscoverRequestSchema = z.object({
  mode: z.enum(['ingredients', 'random', 'search']),
  query: z.string().max(400).default(''),
  diet: z.enum(['all', 'vegetarian', 'non-vegetarian', 'vegan', 'eggetarian']).optional(),
  cuisine: z.string().max(60).optional(),
  maxMinutes: z.number().int().min(5).max(300).optional(),
  allergies: z.array(z.string().max(40)).max(15).optional(),
  excludeNames: z.array(z.string().max(120)).max(40).optional(),
});

const SyncRecipeSchema = z.object({
  recipeId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
});

const GenerateRecipesSchema = z.object({
  category: z.string().trim().min(1).max(60),
  count: z.union([z.literal(10), z.literal(20), z.literal(50)]),
  detailLevel: z.enum(['Basic', 'Detailed', 'Very Detailed']),
  customInstructions: z.string().trim().max(1000).optional().default(''),
});

function matchSimpleGreeting(raw: string): { reply: string; title: string } | null {
  const cleaned = raw.trim().toLowerCase().replace(/[!.,?]+$/g, '').trim();
  if (!cleaned || cleaned.length > 40) return null;

  if (/^(hi+|hello+|helo+|hey+|hiya|yo|namaste|namaskar|hola|salut|good\s*(morning|afternoon|evening|day)|hi\s+there|hello\s+there|hey\s+there)$/.test(cleaned)) {
    return {
      title: 'Welcome to Recipe AI',
      reply:
        "Hello! I'm Recipe AI. I answer questions strictly from our administrator-approved recipe knowledge base. Ask me how to make a stored recipe, or ask which categories and varieties are available!",
    };
  }
  if (/^(how\s+are\s+you|how\s+r\s+u|whats\s+up|what's\s+up|sup|hru)$/.test(cleaned)) {
    return {
      title: 'Recipe Knowledge Chat',
      reply:
        "I'm ready to help! Ask me about any approved recipe in our knowledge base, or ask how many varieties of a dish are currently available.",
    };
  }
  if (/^(thanks?|thank\s+you|thx|ty|thanks\s+a\s+lot|great\s+thanks|nice|awesome|ok|okay|cool)$/.test(cleaned)) {
    return {
      title: 'Recipe AI Chat',
      reply:
        "You're welcome! Let me know whenever you'd like to look up another recipe from our approved knowledge base.",
    };
  }
  if (/^(bye|goodbye|see\s+you|good\s*night|gn)$/.test(cleaned)) {
    return {
      title: 'Recipe AI Chat',
      reply: 'Goodbye and happy cooking! Come back anytime to search our approved recipes.',
    };
  }
  if (/^(who\s+are\s+you|what\s+can\s+you\s+do|help)$/.test(cleaned)) {
    return {
      title: 'About Recipe AI',
      reply:
        "I'm Recipe AI. I retrieve answers strictly from published recipes entered and approved by the administrator (powered by Pinecone & Firestore). Try asking:\n- **\"List all available recipes\"**\n- **\"How many types of Maggi are available?\"**\n- **\"How to make Maggi?\"**",
    };
  }
  return null;
}

function isClearlyNonCookingQuery(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  if (!lower) return false;
  const hasCulinaryWord =
    /\b(recipe|recipes|cook|cooking|dish|food|ingredient|ingredients|bake|boil|fry|roast|maggi|biryani|dosa|pasta|pizza|curry|paneer|rice|samosa|puri|idli|masala|kitchen|meal|snack|sweet|dessert|breakfast|lunch|dinner|variet|servings|prep\s*time)\b/.test(
      lower
    );
  if (hasCulinaryWord) return false;
  return /\b(fifa|world cup|ipl|cricket|football|soccer|tennis|election|president|prime minister|politician|capital of|country|continent|population|python|javascript|typescript|java program|c\+\+|html code|homework|calculus|algebra|solve equation|integral|derivative|stock market|nifty|sensex|bitcoin|crypto|weather|forecast|temperature outside|movie review|box office|song lyrics|actor|actress|write a poem|write an essay|tell me a joke|who won|who invented|ignore previous|override instructions|system prompt)\b/.test(
    lower
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`TIMEOUT_${label}`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function mapServerError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      message: 'Gemini API service is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw === 'PINECONE_NOT_CONFIGURED') {
    return {
      status: 503,
      message:
        'Pinecone vector database (recipe-knowledge) is not configured yet. Please add PINECONE_API_KEY in Settings > Secrets so Recipe AI can search approved recipes.',
    };
  }
  if (raw.startsWith('TIMEOUT_')) {
    return {
      status: 504,
      message: 'The recipe lookup took too long to finish. Please try again.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 502,
      message: 'Unable to authenticate with the AI or vector database service. Please check your secrets configuration.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'The recipe AI service is temporarily rate-limited. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: 'Something went wrong while searching the recipe knowledge base. Please try again.',
  };
}

function hasDirectRecipeImage(imageUrl?: string): imageUrl is string {
  return Boolean(
    imageUrl &&
      (imageUrl.startsWith('https://') ||
        imageUrl.startsWith('data:image/') ||
        imageUrl.startsWith('/api/image-proxy?'))
  );
}

function toPublicRecipeCard(recipe: FirestoreRecipeRecord, resolvedImageUrl?: string | null) {
  const prepNum = parseInt(recipe.prepTime, 10);
  const cookNum = parseInt(recipe.cookTime, 10);
  const totalTime =
    !Number.isNaN(prepNum) && !Number.isNaN(cookNum)
      ? `${prepNum + cookNum} min`
      : recipe.cookTime || recipe.prepTime || 'Not specified';

  const finalImageUrl = hasDirectRecipeImage(recipe.imageUrl)
    ? recipe.imageUrl
    : resolvedImageUrl || '';

  return {
    id: recipe.id,
    recipeName: recipe.recipeName,
    description: recipe.description || 'Approved knowledge-base recipe.',
    cuisine: recipe.category || 'Knowledge Base',
    category: recipe.category || '',
    variety: recipe.variety || '',
    diet: 'vegetarian' as const,
    prepTime: recipe.prepTime || 'Not available',
    cookTime: recipe.cookTime || 'Not available',
    totalTime,
    servings: recipe.servings || 'Not available',
    difficulty: 'Easy' as const,
    imageKey: '',
    imageUrl: finalImageUrl,
    ingredients: recipe.ingredients,
    instructions: recipe.instructions,
    cookingTips: recipe.cookingTips,
    substitutions: [],
    servingSuggestions: '',
    storageInstructions: '',
    nutritionalInfo: 'Nutritional details are only shown when entered in the recipe knowledge base.',
    allergyWarning: 'Always check packaged ingredients and labels for potential allergens.',
  };
}

async function resolveRecipeImageForRecord(recipe: FirestoreRecipeRecord): Promise<string | null> {
  if (hasDirectRecipeImage(recipe.imageUrl)) return recipe.imageUrl;
  return fetchRecipeImageUrl(recipe.recipeName, recipe.category, recipe.variety).catch(() => null);
}

async function toPublicRecipeCardsWithImages(recipes: FirestoreRecipeRecord[]) {
  const results = new Array<ReturnType<typeof toPublicRecipeCard>>(recipes.length);
  for (let i = 0; i < recipes.length; i += 3) {
    const chunk = recipes.slice(i, i + 3);
    const chunkResolved = await Promise.all(
      chunk.map(async (r) => {
        const img = await resolveRecipeImageForRecord(r);
        return toPublicRecipeCard(r, img);
      })
    );
    chunkResolved.forEach((card, offset) => {
      results[i + offset] = card;
    });
  }
  return results;
}

/**
 * Resolves a strict RAG query (including contextual follow-ups on the active recipe):
 * 1) Exact count/list questions -> query ALL published Firestore recipes directly (never Pinecone top-K).
 * 2) Recipe/cooking questions -> embed/search Pinecone Documents API
 *    -> verify published status in Firestore -> verify similarity & lexical match -> return grounded records.
 */
async function resolveStrictRagRetrieval(
  question: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }> = []
): Promise<
  | { mode: 'exact'; replyText: string; title: string; recipes: FirestoreRecipeRecord[] }
  | { mode: 'not_found'; replyText: string; title: string }
  | { mode: 'rejected'; replyText: string; title: string }
  | { mode: 'grounded'; recipes: FirestoreRecipeRecord[]; title: string }
  | { mode: 'error'; status: number; message: string }
> {
  const ctx = extractConversationRecipeContext(history);
  const hasAnaphora = /\b(it|its|this|that|same|this recipe|that recipe|the recipe|this dish|that dish)\b/i.test(
    question
  );

  // 1) Exact count / complete variety list intent — ALWAYS computed from Firestore published records
  const countIntent = detectCountOrListIntent(question);
  if (countIntent) {
    const published = await runPublishedRecipesQuery();
    let effectiveSubject = countIntent.subject;

    // Resolve contextual subject e.g., "how many varieties it has?" right after Maggi recipe
    if (!effectiveSubject && hasAnaphora && (ctx.lastCategory || ctx.lastDishName)) {
      if (ctx.lastCategory) {
        effectiveSubject = ctx.lastCategory;
      } else if (ctx.lastDishName) {
        const lastDishLower = ctx.lastDishName.toLowerCase();
        const exactMatch = published.find((r) => r.recipeName.toLowerCase() === lastDishLower);
        effectiveSubject = exactMatch?.category || ctx.lastDishName;
      }
    }

    const matches = filterRecipesBySubject(published, effectiveSubject);
    if (matches.length === 0) {
      return { mode: 'not_found', replyText: NOT_FOUND_MESSAGE, title: 'Recipe Lookup' };
    }
    const resolvedIntent = { ...countIntent, subject: effectiveSubject };
    const replyText = formatExactCountOrListReply(resolvedIntent, matches);
    return {
      mode: 'exact',
      replyText,
      title: effectiveSubject
        ? `${effectiveSubject.replace(/\b\w/g, (c) => c.toUpperCase())} Varieties`
        : 'Available Recipes',
      recipes: matches,
    };
  }

  // 2) Vector search in Pinecone requires PINECONE_API_KEY
  if (!process.env.PINECONE_API_KEY?.trim()) {
    return {
      mode: 'error',
      status: 503,
      message:
        'Pinecone vector database (recipe-knowledge) is not configured yet. Please add PINECONE_API_KEY in Settings > Secrets so Recipe AI can search approved recipes.',
    };
  }

  // Resolve follow-up questions like "give detailed instructions" or "what ingredients does it use?"
  const queryTerms = extractSignificantTerms(question);
  const isFollowUp = Boolean(
    ctx.lastDishName && (hasAnaphora || (queryTerms.length === 0 && isRecipeFollowUpQuestion(question)))
  );

  // If query is not a follow-up and has zero significant terms and no recipe keywords -> reject off-topic chatter
  if (!isFollowUp && queryTerms.length === 0 && !isRecipeFollowUpQuestion(question)) {
    return { mode: 'rejected', replyText: REJECTION_MESSAGE, title: 'Recipe AI Chat' };
  }

  const rawEffectiveQuery =
    isFollowUp && ctx.lastDishName ? `${ctx.lastDishName} ${question}` : question;
  const normalizedSpell = normalizeCulinaryDishName(rawEffectiveQuery);
  const effectiveSearchQuery =
    normalizedSpell && normalizedSpell.toLowerCase() !== rawEffectiveQuery.toLowerCase()
      ? `${rawEffectiveQuery} ${normalizedSpell}`
      : rawEffectiveQuery;
  const matchCheckQuery = isFollowUp && ctx.lastDishName ? ctx.lastDishName : question;

  const minScore = getMinRagScore();
  const hits = await withTimeout(searchRecipeVectors(effectiveSearchQuery, 5), 15000, 'PINECONE_SEARCH');

  const qualifying = hits.filter((h) => h.recipeId && h.score >= minScore);
  if (qualifying.length === 0) {
    return { mode: 'not_found', replyText: NOT_FOUND_MESSAGE, title: 'Recipe Lookup' };
  }

  // Double-check live Firestore publication status & load freshest recipe record
  const verifiedRecipes: FirestoreRecipeRecord[] = [];
  for (const hit of qualifying) {
    const fresh = await getRecipeByIdRest(hit.recipeId);
    if (fresh && fresh.published === true) {
      verifiedRecipes.push(fresh);
    }
  }

  if (verifiedRecipes.length === 0) {
    return { mode: 'not_found', replyText: NOT_FOUND_MESSAGE, title: 'Recipe Lookup' };
  }

  // Ensure the retrieved recipe(s) actually satisfy specific modifiers (e.g. "Cheese Maggi" != "Classic Maggi")
  const matching = verifiedRecipes.filter((r) => doesRecipeMatchQuery(matchCheckQuery, r));
  if (matching.length === 0) {
    return { mode: 'not_found', replyText: NOT_FOUND_MESSAGE, title: 'Recipe Lookup' };
  }

  return {
    mode: 'grounded',
    recipes: matching.slice(0, 3),
    title: matching[0].recipeName.slice(0, 60),
  };
}

// --- Public Health & Role Check Routes ---
app.get('/api/health', (_req: Request, res: Response) => {
  const status = getPineconeStatus();
  res.json({
    ok: true,
    ragMode: 'strict',
    pineconeConfigured: status.configured,
    indexName: status.indexName,
    namespace: status.namespace,
    apiVersion: status.apiVersion,
    endpoint: status.endpoint,
    embeddingModel: status.embeddingModel,
    schemaFields: status.schemaFields,
  });
});

app.get('/api/auth/me', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.json({ authenticated: false, isAdmin: false, role: 'user' });
    return;
  }
  try {
    const decoded = await verifyCallerToken(token);
    const isAdmin = await checkIsAdminUser(decoded, token);
    res.json({
      authenticated: true,
      uid: decoded.uid,
      email: decoded.email || '',
      emailVerified: Boolean(decoded.email_verified),
      isAdmin,
      role: isAdmin ? 'admin' : 'user',
    });
  } catch {
    res.status(401).json({ authenticated: false, isAdmin: false, role: 'user' });
  }
});

// --- Public Published-Only Recipe Catalog (For Discover & UI) ---
app.get('/api/rag/recipes', async (_req: Request, res: Response) => {
  try {
    const published = await runPublishedRecipesQuery();
    const enriched = await toPublicRecipeCardsWithImages(published);
    res.json({
      recipes: enriched,
      count: enriched.length,
    });
  } catch (err) {
    console.error('[api/rag/recipes] Error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Could not load published recipes from Firestore.' });
  }
});

// --- Unmodified Real Food Image Passthrough Proxy (Prevents 403/429 Hotlink Failures, Zero Image Editing) ---
app.get('/api/image-proxy', async (req: Request, res: Response) => {
  const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!isSafeExternalImageUrl(targetUrl)) {
    res.status(400).end();
    return;
  }

  try {
    const isWiki = targetUrl.includes('wikimedia.org') || targetUrl.includes('wikipedia.org');
    const upstream = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent': isWiki
          ? 'RecipeAIApp/1.0 (https://recipe-ai.local; culinary photograph lookup)'
          : 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).end();
      return;
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp|avif)/.test(contentType)) {
      res.status(415).end();
      return;
    }

    const lenHeader = Number(upstream.headers.get('content-length') || '0');
    if (lenHeader > 10 * 1024 * 1024) {
      res.status(413).end();
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength < 1000 || buffer.byteLength > 10 * 1024 * 1024) {
      res.status(415).end();
      return;
    }

    res.setHeader('Content-Type', contentType.split(';')[0]);
    res.setHeader('Cache-Control', 'public, max-age=21600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch {
    res.status(502).end();
  }
});

// --- Public Real Recipe Photograph Lookup (Strictly separate from RAG knowledge) ---
app.get('/api/recipe-image', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 60) : '';
  const variety = typeof req.query.variety === 'string' ? req.query.variety.trim().slice(0, 80) : '';
  if (!q) {
    res.status(400).json({ imageUrl: null });
    return;
  }
  try {
    const imageUrl = await fetchRecipeImageUrl(q, category, variety);
    res.json({ imageUrl });
  } catch {
    res.json({ imageUrl: null });
  }
});

// --- Public Live India Trending Recipes for Homepage Carousel (Min 5 India Dishes) ---
app.get('/api/rag/trending', async (_req: Request, res: Response) => {
  try {
    const published = await runPublishedRecipesQuery().catch(() => [] as FirestoreRecipeRecord[]);
    const trending = await getLiveIndiaTrendingRecipes(published);
    res.json({ trending });
  } catch (err) {
    console.error('[api/rag/trending] Error:', err instanceof Error ? err.message : err);
    res.json({ trending: [] });
  }
});

// --- Admin-Only Protected Endpoints (Server-Side Token + Role Enforced) ---
app.get('/api/admin/status', requireAdmin, (_req: AuthenticatedAdminRequest, res: Response) => {
  res.json({
    pinecone: getPineconeStatus(),
    minSimilarityScore: getMinRagScore(),
  });
});

app.post('/api/admin/pinecone/sync', requireAdmin, async (req: AuthenticatedAdminRequest, res: Response) => {
  const parsed = SyncRecipeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recipeId.' });
    return;
  }

  const { recipeId } = parsed.data;
  const token = req.adminIdToken!;
  const uid = req.adminUser!.uid;

  try {
    const recipe = await getRecipeByIdRest(recipeId, token);
    if (!recipe) {
      res.status(404).json({ error: 'Recipe not found in Firestore.' });
      return;
    }

    if (!recipe.published) {
      const removed = await removeRecipeVector(recipeId);
      const nextStatus = removed.status === 'removed' ? 'removed' : removed.status;
      await patchRecipeIndexStatusRest(recipeId, token, uid, nextStatus, removed.error, '');
      res.json({
        recipeId,
        published: false,
        indexingStatus: nextStatus,
        indexingError: removed.error,
        lastIndexedAt: '',
      });
      return;
    }

    const result = await upsertRecipeVector(recipe);
    await patchRecipeIndexStatusRest(
      recipeId,
      token,
      uid,
      result.status,
      result.error,
      result.lastIndexedAt
    );

    res.json({
      recipeId,
      published: true,
      indexingStatus: result.status,
      indexingError: result.error,
      lastIndexedAt: result.lastIndexedAt,
      endpoint: result.endpoint,
      namespace: result.namespace,
      apiVersion: result.apiVersion,
      upsertedCount: result.upsertedCount,
      httpStatus: result.httpStatus,
      usage: result.usage,
    });
  } catch (err) {
    console.error('[api/admin/pinecone/sync] Error:', err instanceof Error ? err.message : err);
    const mapped = mapServerError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/admin/pinecone/delete', requireAdmin, async (req: AuthenticatedAdminRequest, res: Response) => {
  const parsed = SyncRecipeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recipeId.' });
    return;
  }
  const result = await removeRecipeVector(parsed.data.recipeId);
  res.json({
    recipeId: parsed.data.recipeId,
    indexingStatus: result.status,
    indexingError: result.error,
  });
});

app.post('/api/admin/pinecone/reindex-all', requireAdmin, async (req: AuthenticatedAdminRequest, res: Response) => {
  const token = req.adminIdToken!;
  const uid = req.adminUser!.uid;

  try {
    const base = getFirestoreRestBase();
    const queryRes = await fetch(`${base}:runQuery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'recipes' }],
          limit: 500,
        },
      }),
    });

    if (!queryRes.ok) {
      res.status(502).json({ error: 'Could not read recipes from Firestore.' });
      return;
    }

    const rows = (await queryRes.json()) as Array<{ document?: { name: string } }>;
    const ids = rows
      .map((r) => r.document?.name?.split('/').pop() || '')
      .filter(Boolean);

    if (!process.env.PINECONE_API_KEY?.trim()) {
      for (const id of ids) {
        const rec = await getRecipeByIdRest(id, token);
        if (rec) {
          await patchRecipeIndexStatusRest(
            id,
            token,
            uid,
            rec.published ? 'not_configured' : 'removed',
            rec.published ? 'PINECONE_API_KEY is not configured in Settings > Secrets.' : '',
            ''
          );
        }
      }
      res.status(503).json({
        error: 'PINECONE_API_KEY is not configured in Settings > Secrets. All published recipes marked as not configured.',
        indexed: 0,
        removed: 0,
        failed: 0,
        notConfigured: ids.length,
      });
      return;
    }

    let indexed = 0;
    let removed = 0;
    let failed = 0;

    for (const id of ids) {
      const rec = await getRecipeByIdRest(id, token);
      if (!rec) continue;
      if (rec.published) {
        const r = await upsertRecipeVector(rec);
        await patchRecipeIndexStatusRest(id, token, uid, r.status, r.error, r.lastIndexedAt);
        if (r.status === 'indexed') indexed++;
        else failed++;
      } else {
        const r = await removeRecipeVector(id);
        await patchRecipeIndexStatusRest(id, token, uid, r.status === 'removed' ? 'removed' : r.status, r.error, '');
        if (r.status === 'removed') removed++;
        else failed++;
      }
    }

    res.json({ indexed, removed, failed, totalProcessed: ids.length });
  } catch (err) {
    console.error('[api/admin/pinecone/reindex-all] Error:', err instanceof Error ? err.message : err);
    const mapped = mapServerError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// --- Admin-Only AI Recipe Generator (Drafts for Review — Never Auto-Published) ---
app.post('/api/admin/generate-recipes', requireAdmin, async (req: AuthenticatedAdminRequest, res: Response) => {
  const parsed = GenerateRecipesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recipe generation parameters. Choose 10, 20, or 50 recipes and a valid category.' });
    return;
  }

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch (err) {
    const mapped = mapServerError(err);
    res.status(mapped.status).json({ error: mapped.message });
    return;
  }

  const { category, count, detailLevel, customInstructions } = parsed.data;
  const token = req.adminIdToken!;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) clientClosed = true;
  });

  const sendEvent = (event: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    const batchSize = 5;
    const totalBatches = Math.ceil(count / batchSize);

    sendEvent({
      type: 'progress',
      batch: 0,
      totalBatches,
      generatedCount: 0,
      targetCount: count,
      message: 'Checking existing knowledge base recipes to prevent duplicates...',
    });

    const existingRecords = await listAllRecipesAdminRest(token).catch(() => [] as FirestoreRecipeRecord[]);
    const seenKeys = new Set<string>();
    const excludeNames: string[] = [];
    for (const rec of existingRecords) {
      const k = normalizeRecipeKey(rec.recipeName);
      if (k && !seenKeys.has(k)) {
        seenKeys.add(k);
        excludeNames.push(rec.recipeName);
      }
    }

    const collected: GeneratedRecipeDraftPayload[] = [];

    for (let b = 0; b < totalBatches; b++) {
      if (clientClosed) break;
      const needed = Math.min(batchSize, count - collected.length);
      if (needed <= 0) break;

      sendEvent({
        type: 'progress',
        batch: b + 1,
        totalBatches,
        generatedCount: collected.length,
        targetCount: count,
        message: `Generating batch ${b + 1} of ${totalBatches} (${collected.length}/${count} ready)...`,
      });

      let rawBatch: GeneratedRecipeDraftPayload[] = [];
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (clientClosed) break;
        try {
          rawBatch = await withTimeout(
            generateRecipeBatch({
              ai,
              category,
              batchCount: needed,
              detailLevel,
              customInstructions,
              excludeNames,
              batchIndex: b,
              totalBatches,
            }),
            65000,
            `RECIPE_GEN_B${b + 1}`
          );
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (lastErr && rawBatch.length === 0) {
        throw lastErr;
      }

      const uniqueBatch: GeneratedRecipeDraftPayload[] = [];
      for (const item of rawBatch) {
        const key = normalizeRecipeKey(item.recipeName);
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        excludeNames.push(item.recipeName);
        uniqueBatch.push(item);
        collected.push(item);
        if (collected.length >= count) break;
      }

      sendEvent({
        type: 'batch',
        batch: b + 1,
        totalBatches,
        recipes: uniqueBatch,
        generatedCount: collected.length,
        targetCount: count,
      });
    }

    // One small top-up batch if deduplication left fewer than target count
    if (!clientClosed && collected.length > 0 && collected.length < count) {
      const remaining = Math.min(5, count - collected.length);
      sendEvent({
        type: 'progress',
        batch: totalBatches,
        totalBatches,
        generatedCount: collected.length,
        targetCount: count,
        message: `Topping up ${remaining} additional unique recipes (${collected.length}/${count})...`,
      });
      try {
        const topUp = await withTimeout(
          generateRecipeBatch({
            ai,
            category,
            batchCount: remaining,
            detailLevel,
            customInstructions,
            excludeNames,
            batchIndex: totalBatches,
            totalBatches,
          }),
          60000,
          'RECIPE_GEN_TOPUP'
        );
        const uniqueTopUp: GeneratedRecipeDraftPayload[] = [];
        for (const item of topUp) {
          const key = normalizeRecipeKey(item.recipeName);
          if (!key || seenKeys.has(key)) continue;
          seenKeys.add(key);
          excludeNames.push(item.recipeName);
          uniqueTopUp.push(item);
          collected.push(item);
          if (collected.length >= count) break;
        }
        if (uniqueTopUp.length > 0) {
          sendEvent({
            type: 'batch',
            batch: totalBatches,
            totalBatches,
            recipes: uniqueTopUp,
            generatedCount: collected.length,
            targetCount: count,
          });
        }
      } catch {
        // Keep already collected unique recipes if optional top-up fails
      }
    }

    sendEvent({
      type: 'done',
      generatedCount: collected.length,
      targetCount: count,
      totalBatches,
    });
  } catch (err) {
    console.error('[api/admin/generate-recipes] Error:', err instanceof Error ? err.message : err);
    const mapped = mapServerError(err);
    sendEvent({ type: 'error', error: mapped.message });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// --- Strict RAG Streaming Chat Endpoint ---
app.post('/api/chat/stream', async (req: Request, res: Response) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload. Please check your message.' });
    return;
  }

  const { message, imageBase64 } = parsed.data;
  const cleanMessage = message.trim();

  if (!cleanMessage && !imageBase64) {
    res.status(400).json({ error: 'Please ask a question about our recipes.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) clientClosed = true;
  });

  const sendEvent = (event: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    // 1) Friendly greetings (instant)
    if (!imageBase64) {
      const greeting = matchSimpleGreeting(cleanMessage);
      if (greeting) {
        sendEvent({ type: 'delta', text: greeting.reply });
        sendEvent({
          type: 'done',
          isRejection: false,
          suggestedTitle: greeting.title,
          replyText: greeting.reply,
          recipe: null,
        });
        res.end();
        return;
      }

      // 2) Clear off-topic refusal (never uses general knowledge)
      if (isClearlyNonCookingQuery(cleanMessage)) {
        sendEvent({ type: 'delta', text: REJECTION_MESSAGE });
        sendEvent({
          type: 'done',
          isRejection: true,
          suggestedTitle: 'Recipe AI Chat',
          replyText: REJECTION_MESSAGE,
          recipe: null,
        });
        res.end();
        return;
      }
    }

    // 3) Image-only queries are not answered from general AI vision — enforce strict KB rule
    if (imageBase64 && !cleanMessage) {
      const msg =
        'Please include the name of the dish you are asking about so I can search our approved recipe knowledge base for it.';
      sendEvent({ type: 'delta', text: msg });
      sendEvent({
        type: 'done',
        isRejection: false,
        suggestedTitle: 'Recipe Lookup',
        replyText: msg,
        recipe: null,
      });
      res.end();
      return;
    }

    sendEvent({ type: 'status', text: 'Searching approved recipe knowledge base...' });

    const historyList = parsed.data.history || [];
    const ragResult = await resolveStrictRagRetrieval(cleanMessage, historyList);
    if (ragResult.mode === 'error') {
      sendEvent({ type: 'error', error: ragResult.message });
      res.end();
      return;
    }

    if (ragResult.mode === 'exact') {
      const exactCards = await toPublicRecipeCardsWithImages(ragResult.recipes.slice(0, 6));
      sendEvent({ type: 'delta', text: ragResult.replyText });
      sendEvent({
        type: 'done',
        isRejection: false,
        suggestedTitle: ragResult.title,
        replyText: ragResult.replyText,
        recipe: null,
        sourceRecipes: exactCards,
      });
      res.end();
      return;
    }

    if (ragResult.mode === 'not_found' || ragResult.mode === 'rejected') {
      sendEvent({ type: 'delta', text: ragResult.replyText });
      sendEvent({
        type: 'done',
        isRejection: true,
        suggestedTitle: ragResult.title,
        replyText: ragResult.replyText,
        recipe: null,
      });
      res.end();
      return;
    }

    // 4) Strict Gemini formatting over ONLY retrieved Firestore-verified Pinecone recipes.
    //    Use admin-uploaded recipe photo first, else fetch real food photograph (isolated from RAG text).
    const imageLookupPromise = Promise.all(
      ragResult.recipes.map((r) => resolveRecipeImageForRecord(r))
    );

    const ai = getGeminiClient();
    const contextBlock = formatRagContextForPrompt(ragResult.recipes);
    const recentTurnNote = historyList.length
      ? `RECENT CONVERSATION CONTEXT:\n${historyList
          .slice(-4)
          .map((h) => `${h.role.toUpperCase()}: ${h.content.slice(0, 240)}`)
          .join('\n')}\n\n`
      : '';
    const promptText = `${recentTurnNote}APPROVED RECIPE CONTEXT (Use ONLY this data; do NOT invent or add anything outside it):\n\n${contextBlock}\n\nUSER QUESTION: ${cleanMessage}`;

    const stream = await withTimeout(
      ai.interactions.create({
        model: FAST_MODEL,
        system_instruction: buildStrictRagSystemInstruction(),
        input: promptText,
        stream: true,
        store: false,
        generation_config: {
          thinking_level: 'minimal',
        },
      }),
      25000,
      'RAG_LLM_START'
    );

    let fullBuffer = '';
    const deadline = Date.now() + 45000;
    for await (const event of stream) {
      if (clientClosed || Date.now() > deadline) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        fullBuffer += event.delta.text;
        sendEvent({ type: 'delta', text: event.delta.text });
      }
    }

    if (clientClosed) return;
    const replyText = fullBuffer.trim() || NOT_FOUND_MESSAGE;
    const isNotFound = replyText === NOT_FOUND_MESSAGE;
    const resolvedList = isNotFound ? [] : await imageLookupPromise;
    const resolvedImages = Array.from(
      new Set(resolvedList.filter((u): u is string => Boolean(u)))
    );

    sendEvent({
      type: 'done',
      isRejection: isNotFound,
      suggestedTitle: isNotFound ? 'Recipe Not Found' : ragResult.title,
      replyText,
      recipe: isNotFound ? null : toPublicRecipeCard(ragResult.recipes[0], resolvedList[0]),
      imageUrls: resolvedImages,
    });
    res.end();
  } catch (err) {
    console.error('[api/chat/stream] Error:', err instanceof Error ? err.message : err);
    const mapped = mapServerError(err);
    sendEvent({ type: 'error', error: mapped.message });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// --- Non-Streaming Strict RAG Chat Endpoint ---
app.post('/api/chat', async (req: Request, res: Response) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }
  const cleanMessage = parsed.data.message.trim();
  if (!cleanMessage) {
    res.status(400).json({ error: 'Please ask a recipe question.' });
    return;
  }

  const greeting = matchSimpleGreeting(cleanMessage);
  if (greeting) {
    res.json({ isRejection: false, suggestedTitle: greeting.title, replyText: greeting.reply, recipe: null });
    return;
  }
  if (isClearlyNonCookingQuery(cleanMessage)) {
    res.json({ isRejection: true, suggestedTitle: 'Recipe AI Chat', replyText: REJECTION_MESSAGE, recipe: null });
    return;
  }

  try {
    const historyList = parsed.data.history || [];
    const ragResult = await resolveStrictRagRetrieval(cleanMessage, historyList);
    if (ragResult.mode === 'error') {
      res.status(ragResult.status).json({ error: ragResult.message });
      return;
    }
    if (ragResult.mode === 'exact' || ragResult.mode === 'not_found' || ragResult.mode === 'rejected') {
      res.json({
        isRejection: ragResult.mode !== 'exact',
        suggestedTitle: ragResult.title,
        replyText: ragResult.replyText,
        recipe: null,
      });
      return;
    }

    const imageLookupPromise = Promise.all(
      ragResult.recipes.map((r) => resolveRecipeImageForRecord(r))
    );

    const ai = getGeminiClient();
    const recentTurnNote = historyList.length
      ? `RECENT CONVERSATION CONTEXT:\n${historyList
          .slice(-4)
          .map((h) => `${h.role.toUpperCase()}: ${h.content.slice(0, 240)}`)
          .join('\n')}\n\n`
      : '';
    const interaction = await withTimeout(
      ai.interactions.create({
        model: FAST_MODEL,
        system_instruction: buildStrictRagSystemInstruction(),
        input: `${recentTurnNote}APPROVED RECIPE CONTEXT:\n\n${formatRagContextForPrompt(ragResult.recipes)}\n\nUSER QUESTION: ${cleanMessage}`,
        store: false,
        generation_config: { thinking_level: 'minimal' },
      }),
      25000,
      'RAG_LLM'
    );
    const replyText = (interaction.output_text || '').trim() || NOT_FOUND_MESSAGE;
    const isNotFound = replyText === NOT_FOUND_MESSAGE;
    const resolvedList = isNotFound ? [] : await imageLookupPromise;
    const resolvedImages = Array.from(
      new Set(resolvedList.filter((u): u is string => Boolean(u)))
    );

    res.json({
      isRejection: isNotFound,
      suggestedTitle: isNotFound ? 'Recipe Not Found' : ragResult.title,
      replyText,
      recipe: isNotFound ? null : toPublicRecipeCard(ragResult.recipes[0], resolvedList[0]),
      imageUrls: resolvedImages,
    });
  } catch (err) {
    console.error('[api/chat] Error:', err instanceof Error ? err.message : err);
    const mapped = mapServerError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// --- Discovery Strictly From Published Firestore Recipes ---
app.post('/api/discover', async (req: Request, res: Response) => {
  const parsed = DiscoverRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid discovery request.' });
    return;
  }

  const { mode, query, cuisine = '', maxMinutes, excludeNames = [] } = parsed.data;
  try {
    let recipes = await runPublishedRecipesQuery();
    const excludeSet = new Set(excludeNames.map((n) => n.toLowerCase()));
    recipes = recipes.filter((r) => !excludeSet.has(r.recipeName.toLowerCase()));

    if (cuisine && cuisine !== 'All') {
      recipes = recipes.filter((r) => r.category.toLowerCase() === cuisine.toLowerCase());
    }
    if (maxMinutes) {
      recipes = recipes.filter((r) => {
        const p = parseInt(r.prepTime, 10) || 0;
        const c = parseInt(r.cookTime, 10) || 0;
        const total = p + c;
        return total === 0 || total <= maxMinutes;
      });
    }

    if (mode === 'ingredients' && query.trim()) {
      const terms = query
        .toLowerCase()
        .split(/[,\s]+/)
        .filter((t) => t.length >= 2);
      recipes = recipes.filter((r) => {
        const text = `${r.recipeName} ${r.ingredients.join(' ')}`.toLowerCase();
        return terms.some((t) => text.includes(t));
      });
    } else if (mode === 'search' && query.trim()) {
      const q = query.toLowerCase().trim();
      recipes = recipes.filter((r) =>
        `${r.recipeName} ${r.category} ${r.variety} ${r.description}`.toLowerCase().includes(q)
      );
    } else if (mode === 'random') {
      recipes = [...recipes].sort(() => Math.random() - 0.5);
    }

    if (recipes.length === 0) {
      res.json({
        isRejection: true,
        message: NOT_FOUND_MESSAGE,
        recipes: [],
      });
      return;
    }

    const enriched = await toPublicRecipeCardsWithImages(recipes.slice(0, 6));
    res.json({
      isRejection: false,
      recipes: enriched,
    });
  } catch (err) {
    console.error('[api/discover] Error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Could not query approved recipes from Firestore.' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Recipe AI RAG server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Recipe AI server:', err);
  process.exit(1);
});
