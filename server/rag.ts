import type { FirestoreRecipeRecord } from './firebaseAuth.ts';
import { normalizeCulinaryDishName, normalizeCulinaryWord } from './culinarySpelling.ts';

export const EMBEDDING_MODEL = 'llama-text-embed-v2';
export const DEFAULT_PINECONE_INDEX = 'recipe-knowledge';
export const DEFAULT_PINECONE_NAMESPACE = '__default__';
export const PINECONE_API_VERSION = '2026-10';
export const PINECONE_TITLE_FIELD = 'title';
export const PINECONE_TEXT_FIELD = 'chunk_text';

export const NOT_FOUND_MESSAGE =
  'Sorry, this recipe is not available in our administrator-approved recipe knowledge base yet. I can only answer recipes and cooking instructions approved by the administrator.';

export function getPineconeIndexName(): string {
  return (process.env.PINECONE_INDEX || DEFAULT_PINECONE_INDEX).trim() || DEFAULT_PINECONE_INDEX;
}

export function getPineconeNamespace(): string {
  return (process.env.PINECONE_NAMESPACE || DEFAULT_PINECONE_NAMESPACE).trim() || DEFAULT_PINECONE_NAMESPACE;
}

function normalizeHost(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

function getPineconeHeaders(apiKey: string): Record<string, string> {
  return {
    'Api-Key': apiKey,
    'Content-Type': 'application/json',
    'X-Pinecone-Api-Version': PINECONE_API_VERSION,
  };
}

export function getPineconeStatus(): {
  configured: boolean;
  indexName: string;
  namespace: string;
  apiVersion: string;
  embeddingModel: string;
  endpoint: string;
  schemaFields: string[];
  hasHostOverride: boolean;
  missingEnv: string[];
} {
  const hasKey = Boolean(process.env.PINECONE_API_KEY?.trim());
  const missingEnv: string[] = [];
  if (!hasKey) missingEnv.push('PINECONE_API_KEY');
  if (!process.env.GEMINI_API_KEY?.trim()) missingEnv.push('GEMINI_API_KEY');
  const namespace = getPineconeNamespace();
  return {
    configured: hasKey,
    indexName: getPineconeIndexName(),
    namespace,
    apiVersion: PINECONE_API_VERSION,
    embeddingModel: EMBEDDING_MODEL,
    endpoint: `/namespaces/${namespace}/documents/upsert`,
    schemaFields: [PINECONE_TITLE_FIELD, PINECONE_TEXT_FIELD],
    hasHostOverride: Boolean(process.env.PINECONE_HOST?.trim()),
    missingEnv,
  };
}

let cachedHost = '';
let cachedHostKey = '';

export async function resolvePineconeHost(): Promise<string> {
  const apiKey = (process.env.PINECONE_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('PINECONE_NOT_CONFIGURED');
  }

  const hostOverride = (process.env.PINECONE_HOST || '').trim();
  if (hostOverride) {
    return normalizeHost(hostOverride);
  }

  const indexName = getPineconeIndexName();
  const cacheTag = `${indexName}:${apiKey.slice(-6)}`;
  if (cachedHost && cachedHostKey === cacheTag) {
    return cachedHost;
  }

  const res = await fetch(`https://api.pinecone.io/indexes/${encodeURIComponent(indexName)}`, {
    method: 'GET',
    headers: getPineconeHeaders(apiKey),
  });
  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`PINECONE_DESCRIBE_FAILED_${res.status}:${bodyText.slice(0, 300)}`);
  }

  let parsed: { host?: string } = {};
  try {
    parsed = JSON.parse(bodyText) as { host?: string };
  } catch {
    throw new Error('PINECONE_DESCRIBE_INVALID_JSON');
  }

  if (!parsed.host) {
    throw new Error(`PINECONE_HOST_MISSING:${indexName}`);
  }

  cachedHost = normalizeHost(parsed.host);
  cachedHostKey = cacheTag;
  return cachedHost;
}

export function recipeToSearchableText(recipe: FirestoreRecipeRecord): string {
  const lines: string[] = [
    `Recipe ID: ${recipe.id}`,
    `Recipe Name: ${recipe.recipeName}`,
    recipe.category ? `Category: ${recipe.category}` : '',
    recipe.variety ? `Variety / Type: ${recipe.variety}` : '',
    recipe.description ? `Description: ${recipe.description}` : '',
    recipe.prepTime ? `Preparation Time: ${recipe.prepTime}` : '',
    recipe.cookTime ? `Cooking Time: ${recipe.cookTime}` : '',
    recipe.servings ? `Servings: ${recipe.servings}` : '',
    recipe.ingredients.length
      ? `Ingredients:\n${recipe.ingredients.map((i) => `- ${i}`).join('\n')}`
      : '',
    recipe.instructions.length
      ? `Cooking Instructions:\n${recipe.instructions.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`
      : '',
    recipe.cookingTips.length
      ? `Additional Cooking Tips:\n${recipe.cookingTips.map((t) => `- ${t}`).join('\n')}`
      : '',
  ].filter(Boolean);
  return lines.join('\n');
}

export function recipeToPineconeDocument(recipe: FirestoreRecipeRecord): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const searchableText = recipeToSearchableText(recipe);

  return {
    _id: recipe.id,
    // Schema-declared fields on index "recipe-knowledge":
    // - title: string (full_text_search: en, store_text: true)
    // - chunk_text: string (full_text_search: en, embed: llama-text-embed-v2, store_text: true)
    [PINECONE_TITLE_FIELD]: recipe.recipeName,
    [PINECONE_TEXT_FIELD]: searchableText,
    // Metadata fields stored with the document for filtering & inspection
    recipe_id: recipe.id,
    recipe_name: recipe.recipeName,
    category: recipe.category || '',
    variety: recipe.variety || '',
    description: recipe.description || '',
    prep_time: recipe.prepTime || '',
    cook_time: recipe.cookTime || '',
    servings: recipe.servings || '',
    ingredients: recipe.ingredients,
    instructions: recipe.instructions,
    cooking_tips: recipe.cookingTips,
    published: true,
    updated_at: recipe.updatedAt || nowIso,
  };
}

export interface VectorSyncResult {
  status: 'indexed' | 'removed' | 'error' | 'not_configured';
  error: string;
  lastIndexedAt: string;
  endpoint?: string;
  namespace?: string;
  apiVersion?: string;
  upsertedCount?: number;
  matchedRecords?: number;
  httpStatus?: number;
  usage?: unknown;
}

/**
 * Upserts a recipe document using Pinecone's Documents API:
 *   POST https://{host}/namespaces/{namespace}/documents/upsert
 *   Header: X-Pinecone-Api-Version: 2026-10
 * Re-upserting with the same `_id` overwrites/updates the existing document.
 */
export async function upsertRecipeVector(
  recipe: FirestoreRecipeRecord
): Promise<VectorSyncResult> {
  const apiKey = (process.env.PINECONE_API_KEY || '').trim();
  const namespace = getPineconeNamespace();
  const endpoint = `/namespaces/${encodeURIComponent(namespace)}/documents/upsert`;

  if (!apiKey) {
    return {
      status: 'not_configured',
      error: 'PINECONE_API_KEY is not configured in Settings > Secrets.',
      lastIndexedAt: '',
      endpoint,
      namespace,
      apiVersion: PINECONE_API_VERSION,
    };
  }

  try {
    const host = await resolvePineconeHost();
    const document = recipeToPineconeDocument(recipe);
    const url = `https://${host}${endpoint}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: getPineconeHeaders(apiKey),
      body: JSON.stringify({
        documents: [document],
      }),
    });

    const bodyText = await res.text();
    let parsed: { upserted_count?: number; usage?: unknown; message?: string; error?: { message?: string } } = {};
    try {
      parsed = JSON.parse(bodyText) as typeof parsed;
    } catch {
      // Non-JSON error body handled below
    }

    if (!res.ok) {
      const detail =
        parsed.message || parsed.error?.message || bodyText || `HTTP ${res.status}`;
      return {
        status: 'error',
        error: `Pinecone HTTP ${res.status}: ${detail}`.slice(0, 380),
        lastIndexedAt: '',
        endpoint,
        namespace,
        apiVersion: PINECONE_API_VERSION,
        httpStatus: res.status,
      };
    }

    const upsertedCount =
      typeof parsed.upserted_count === 'number' ? parsed.upserted_count : 1;

    return {
      status: 'indexed',
      error: '',
      lastIndexedAt: new Date().toISOString(),
      endpoint,
      namespace,
      apiVersion: PINECONE_API_VERSION,
      upsertedCount,
      httpStatus: res.status,
      usage: parsed.usage,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: 'error',
      error: msg.slice(0, 380),
      lastIndexedAt: '',
      endpoint,
      namespace,
      apiVersion: PINECONE_API_VERSION,
    };
  }
}

/**
 * Deletes a recipe document using Pinecone's Documents API:
 *   POST https://{host}/namespaces/{namespace}/documents/delete
 *   Header: X-Pinecone-Api-Version: 2026-10
 */
export async function removeRecipeVector(recipeId: string): Promise<VectorSyncResult> {
  const apiKey = (process.env.PINECONE_API_KEY || '').trim();
  const namespace = getPineconeNamespace();
  const endpoint = `/namespaces/${encodeURIComponent(namespace)}/documents/delete`;

  if (!apiKey) {
    return {
      status: 'not_configured',
      error: 'PINECONE_API_KEY is not configured in Settings > Secrets.',
      lastIndexedAt: '',
      endpoint,
      namespace,
      apiVersion: PINECONE_API_VERSION,
    };
  }

  try {
    const host = await resolvePineconeHost();
    const url = `https://${host}${endpoint}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: getPineconeHeaders(apiKey),
      body: JSON.stringify({
        ids: [recipeId],
      }),
    });

    const bodyText = await res.text();
    let parsed: { matched_records?: number; message?: string; error?: { message?: string } } = {};
    try {
      parsed = JSON.parse(bodyText) as typeof parsed;
    } catch {
      // Non-JSON error body handled below
    }

    if (!res.ok) {
      const detail =
        parsed.message || parsed.error?.message || bodyText || `HTTP ${res.status}`;
      return {
        status: 'error',
        error: `Pinecone HTTP ${res.status}: ${detail}`.slice(0, 380),
        lastIndexedAt: '',
        endpoint,
        namespace,
        apiVersion: PINECONE_API_VERSION,
        httpStatus: res.status,
      };
    }

    return {
      status: 'removed',
      error: '',
      lastIndexedAt: '',
      endpoint,
      namespace,
      apiVersion: PINECONE_API_VERSION,
      matchedRecords: parsed.matched_records,
      httpStatus: res.status,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: 'error',
      error: msg.slice(0, 380),
      lastIndexedAt: '',
      endpoint,
      namespace,
      apiVersion: PINECONE_API_VERSION,
    };
  }
}

export interface VectorSearchHit {
  recipeId: string;
  score: number;
  recipeName: string;
  category: string;
  variety: string;
  chunkText?: string;
}

/**
 * Searches recipe documents using Pinecone's Documents API semantic embed scoring
 * on the index's configured embedded field (`chunk_text` using `llama-text-embed-v2`):
 *   POST https://{host}/namespaces/{namespace}/documents/search
 *   Header: X-Pinecone-Api-Version: 2026-10
 */
export async function searchRecipeVectors(
  question: string,
  topK = 5
): Promise<VectorSearchHit[]> {
  const apiKey = (process.env.PINECONE_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('PINECONE_NOT_CONFIGURED');
  }

  const host = await resolvePineconeHost();
  const namespace = getPineconeNamespace();
  const url = `https://${host}/namespaces/${encodeURIComponent(namespace)}/documents/search`;

  const res = await fetch(url, {
    method: 'POST',
    headers: getPineconeHeaders(apiKey),
    body: JSON.stringify({
      score_by: [
        {
          type: 'embed',
          field: PINECONE_TEXT_FIELD,
          query: question.trim(),
        },
      ],
      top_k: topK,
      include_fields: ['*'],
      filter: {
        published: { $eq: true },
      },
    }),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`PINECONE_SEARCH_FAILED_${res.status}:${bodyText.slice(0, 300)}`);
  }

  const parsed = JSON.parse(bodyText) as {
    matches?: Array<Record<string, unknown>>;
  };

  return (parsed.matches || []).map((m) => ({
    recipeId: String(m.recipe_id || m._id || ''),
    score: Number(m._score ?? 0),
    recipeName: String(m.recipe_name || m[PINECONE_TITLE_FIELD] || ''),
    category: String(m.category || ''),
    variety: String(m.variety || ''),
    chunkText: typeof m[PINECONE_TEXT_FIELD] === 'string' ? (m[PINECONE_TEXT_FIELD] as string) : undefined,
  }));
}

export function getMinRagScore(): number {
  const raw = Number(process.env.RAG_MIN_SCORE);
  if (!Number.isNaN(raw) && raw > 0 && raw < 1) return raw;
  // llama-text-embed-v2 cosine similarity threshold for semantic matches
  return 0.3;
}

// --- Deterministic Stopword & Specific-Recipe Qualification Guard ---
const QUESTION_STOPWORDS = new Set([
  'how', 'to', 'make', 'cook', 'prepare', 'recipe', 'recipes', 'for', 'the', 'a', 'an',
  'of', 'in', 'with', 'and', 'or', 'can', 'you', 'give', 'me', 'tell', 'show', 'what',
  'is', 'are', 'way', 'please', 'step', 'steps', 'by', 'instruction', 'instructions',
  'detail', 'details', 'detailed', 'explain', 'ingredients', 'ingredient', 'tips', 'tip',
  'about', 'do', 'does', 'did', 'has', 'have', 'had', 'i', 'want', 'need', 'best', 'easy',
  'quick', 'simple', 'home', 'style', 'homemade', 'at', 'from', 'available', 'stored',
  'list', 'all', 'types', 'type', 'kind', 'kinds', 'many', 'varieties', 'variety', 'there',
  'which', 'my', 'your', 'our', 'this', 'that', 'these', 'those', 'it', 'its', 'same',
  'dish', 'food', 'item', 'one', 'time', 'prep', 'preparation', 'cooktime', 'cooking',
  'serving', 'servings', 'much', 'long', 'take', 'takes', 'more', 'full', 'complete',
]);

export function extractSignificantTerms(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .flatMap((raw) => {
      const normalized = normalizeCulinaryWord(raw) || raw;
      return normalized.split(/\s+/);
    })
    .filter((w) => w.length >= 2 && !QUESTION_STOPWORDS.has(w));
  return Array.from(new Set(words));
}

export interface ConversationRecipeContext {
  lastDishName: string;
  lastCategory: string;
}

export function extractConversationRecipeContext(
  history: Array<{ role: 'user' | 'assistant'; content: string }> = []
): ConversationRecipeContext {
  let lastDishName = '';
  let lastCategory = '';

  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    if (!msg?.content) continue;
    const text = msg.content;

    if (msg.role === 'assistant') {
      // Check category metadata line formatted by our prompt: **Category:** Maggi
      if (!lastCategory) {
        const catMatch = text.match(/\*\*Category:\*\*\s*([^·\n*]+)/i);
        if (catMatch?.[1]) {
          const val = catMatch[1].trim();
          if (val && !/not available/i.test(val)) {
            lastCategory = val;
          }
        }
      }
      // Check markdown H2 dish heading: ## Classic Masala Maggi
      if (!lastDishName) {
        const h2Match = text.match(/^##\s+([^\n#]+)/m);
        if (h2Match?.[1]) {
          lastDishName = h2Match[1].trim();
        }
      }
      // Check count/list bold item: 1. **Classic Masala Maggi** *(Maggi · ...)*
      if (!lastDishName) {
        const listMatch = text.match(/^\d+\.\s+\*\*([^*]+)\*\*/m);
        if (listMatch?.[1]) {
          lastDishName = listMatch[1].trim();
        }
      }
      if (!lastCategory && text.match(/\*\(([^·)]+)/)) {
        const m = text.match(/\*\(([^·)]+)/);
        if (m?.[1] && !/not available/i.test(m[1])) {
          lastCategory = m[1].trim();
        }
      }
    } else if (msg.role === 'user' && !lastDishName) {
      const m = text.match(/(?:how\s+to\s+make|recipe\s+for|cook|prepare)\s+([a-z0-9\s\-()]+)/i);
      if (m?.[1]) {
        const cleaned = m[1].replace(/[?.!,]+$/, '').trim();
        if (cleaned && !/^(it|this|that|this recipe|that recipe)$/i.test(cleaned)) {
          lastDishName = cleaned;
        }
      }
    }

    if (lastDishName && lastCategory) break;
  }

  return { lastDishName, lastCategory };
}

export function isRecipeFollowUpQuestion(question: string): boolean {
  const lower = question.trim().toLowerCase();
  if (!lower) return false;
  const hasAnaphora = /\b(it|its|this|that|same|the recipe|this recipe|that recipe|this dish|that dish)\b/.test(lower);
  const hasCookingDetailWord =
    /\b(varieties|variety|types|kinds|how many|ingredients|ingredient|instructions|instruction|steps|step|method|tips|tip|prep|preparation|cook|cooking|time|servings|serving|describe|description|details|detailed|explain|make|prepare|next|summary|nutrit|allerg)\b/.test(
      lower
    );
  return hasAnaphora || hasCookingDetailWord;
}

/**
 * Checks whether a retrieved recipe genuinely satisfies a specific dish query
 * (e.g., prevents "Classic Maggi" from falsely answering "How to make Cheese Maggi?"
 * when no Cheese Maggi recipe exists in the database).
 */
export function doesRecipeMatchQuery(question: string, recipe: FirestoreRecipeRecord): boolean {
  const terms = extractSignificantTerms(question);
  if (terms.length === 0) return true;

  const rawHaystack = `${recipe.recipeName} ${recipe.category} ${recipe.variety} ${recipe.description} ${recipe.ingredients.join(' ')}`.toLowerCase();
  const rawTitle = `${recipe.recipeName} ${recipe.category} ${recipe.variety}`.toLowerCase();
  const normHaystack = normalizeCulinaryDishName(rawHaystack);
  const normTitle = normalizeCulinaryDishName(rawTitle);

  const titleMatched = terms.filter((t) => rawTitle.includes(t) || normTitle.includes(t));
  const anyMatched = terms.filter((t) => rawHaystack.includes(t) || normHaystack.includes(t));

  if (terms.length === 1) {
    return anyMatched.length === 1;
  }
  if (titleMatched.length === terms.length) return true;
  if (anyMatched.length === terms.length) return true;
  return false;
}

// --- Exact Count / List / Variety Intent Detection (Queries Firestore, NEVER Pinecone top-K) ---
export interface CountOrListIntent {
  kind: 'count' | 'list' | 'both';
  subject: string; // e.g., "maggi", "pasta", "pizza", or "" for all recipes
}

export function detectCountOrListIntent(question: string): CountOrListIntent | null {
  const clean = question.trim().toLowerCase().replace(/[?.!,]+$/g, '');
  const isCount =
    /\b(how\s+many|number\s+of|count\s+of|total\s+(number|count)?)\b/.test(clean);
  const isList =
    /\b(list\s+all|show\s+all|what\s+(all\s+)?(types|kinds|varieties|recipes)|which\s+(types|kinds|varieties|recipes)|available\s+(types|kinds|varieties|recipes)|all\s+available|varieties\s+(of|does|are|it)|types\s+(of|does|are|it))\b/.test(clean);

  if (!isCount && !isList) return null;

  const kind: CountOrListIntent['kind'] =
    isCount && isList ? 'both' : isCount ? 'count' : 'list';

  const subjectRaw = clean
    .replace(/\b(how|many|number|of|count|total|types|type|kinds|kind|varieties|variety|recipes|recipe|are|is|there|available|stored|in|the|our|database|knowledge|base|list|all|show|me|what|which|please|can|you|do|does|did|has|have|we|tell|give|it|its|this|that|same|does)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { kind, subject: subjectRaw };
}

export function filterRecipesBySubject(
  recipes: FirestoreRecipeRecord[],
  subject: string
): FirestoreRecipeRecord[] {
  const clean = subject.trim().toLowerCase();
  if (!clean) return recipes;
  const terms = extractSignificantTerms(clean);
  if (terms.length === 0) return recipes;

  return recipes.filter((r) => {
    const rawTarget = `${r.recipeName} ${r.category} ${r.variety}`.toLowerCase();
    const normTarget = normalizeCulinaryDishName(rawTarget);
    return terms.every((t) => rawTarget.includes(t) || normTarget.includes(t));
  });
}

export function formatExactCountOrListReply(
  intent: CountOrListIntent,
  matches: FirestoreRecipeRecord[]
): string {
  const label = intent.subject
    ? intent.subject.replace(/\b\w/g, (c) => c.toUpperCase())
    : 'recipe';

  if (matches.length === 0) {
    return NOT_FOUND_MESSAGE;
  }

  const lines: string[] = [];
  if (matches.length === 1) {
    lines.push(
      intent.subject
        ? `There is **1** published **${label}** recipe currently available in our recipe knowledge base:`
        : `There is **1** published recipe currently available in our recipe knowledge base:`
    );
  } else {
    lines.push(
      intent.subject
        ? `There are **${matches.length}** published **${label}** recipes currently available in our recipe knowledge base:`
        : `There are **${matches.length}** published recipes currently available in our recipe knowledge base:`
    );
  }
  lines.push('');

  if (!intent.subject && matches.length > 1) {
    const byCat = new Map<string, FirestoreRecipeRecord[]>();
    for (const r of matches) {
      const cat = r.category || 'Uncategorized';
      const arr = byCat.get(cat) || [];
      arr.push(r);
      byCat.set(cat, arr);
    }
    for (const [cat, list] of byCat.entries()) {
      lines.push(`### ${cat} (${list.length})`);
      list.forEach((r) => {
        const varText = r.variety ? ` — *${r.variety}*` : '';
        lines.push(`- **${r.recipeName}**${varText}`);
      });
      lines.push('');
    }
  } else {
    matches.forEach((r, idx) => {
      const details: string[] = [];
      if (r.category) details.push(r.category);
      if (r.variety) details.push(`Variety: ${r.variety}`);
      if (r.prepTime) details.push(`Prep: ${r.prepTime}`);
      if (r.cookTime) details.push(`Cook: ${r.cookTime}`);
      const meta = details.length ? ` *(${details.join(' · ')})*` : '';
      lines.push(`${idx + 1}. **${r.recipeName}**${meta}`);
    });
    lines.push('');
    lines.push('Ask me **"How to make [recipe name]?"** to view its complete ingredients and step-by-step instructions.');
  }

  return lines.join('\n').trim();
}

export function formatRagContextForPrompt(recipes: FirestoreRecipeRecord[]): string {
  return recipes
    .map((r, idx) => {
      const parts = [
        `--- APPROVED RECIPE #${idx + 1} (ID: ${r.id}) ---`,
        `Recipe Name: ${r.recipeName}`,
        `Category: ${r.category || 'Not available in knowledge base'}`,
        `Variety: ${r.variety || 'Not available in knowledge base'}`,
        `Description: ${r.description || 'Not available in knowledge base'}`,
        `Preparation Time: ${r.prepTime || 'Not available in knowledge base'}`,
        `Cooking Time: ${r.cookTime || 'Not available in knowledge base'}`,
        `Servings: ${r.servings || 'Not available in knowledge base'}`,
        r.ingredients.length
          ? `Ingredients:\n${r.ingredients.map((i) => `- ${i}`).join('\n')}`
          : 'Ingredients: Not available in knowledge base',
        r.instructions.length
          ? `Step-by-Step Instructions:\n${r.instructions.map((s, n) => `${n + 1}. ${s}`).join('\n')}`
          : 'Step-by-Step Instructions: Not available in knowledge base',
        r.cookingTips.length
          ? `Additional Cooking Tips:\n${r.cookingTips.map((t) => `- ${t}`).join('\n')}`
          : 'Additional Cooking Tips: Not available in knowledge base',
      ];
      return parts.join('\n');
    })
    .join('\n\n');
}

export function buildStrictRagSystemInstruction(): string {
  return `You are Recipe AI, a STRICT Retrieval-Augmented Generation (RAG) cooking assistant.

ABSOLUTE RULES (ZERO EXCEPTIONS):
1. Answer EXCLUSIVELY recipe and cooking questions using ONLY the APPROVED RECIPE CONTEXT provided in the user prompt.
2. NEVER answer non-recipe questions (politics, sports, weather, coding, trivia, general chat outside greetings). If the question is not about food/recipes or the provided recipes, output: "I'm your Recipe AI Assistant! I can only answer recipe and cooking questions from our administrator-approved recipe knowledge base."
3. NEVER use internet search, web browsing, external APIs, or your general knowledge.
4. NEVER invent, guess, or add ingredients, quantities, timings, temperatures, tips, substitutions, or steps that are NOT explicitly stated in the provided context.
5. If the provided context does NOT actually contain the recipe the user asked for, output ONLY this exact sentence and nothing else:
${NOT_FOUND_MESSAGE}
6. If the user asks a SPECIFIC follow-up question about a recipe in the context (for example: "give detailed instructions", "what ingredients do I need?", "any cooking tips?", "how long does it take?"), answer that specific question thoroughly using ONLY the details in APPROVED RECIPE CONTEXT (still keeping exact headings/bullets clearly structured).
7. When presenting a full recipe from the context, organize it cleanly in Markdown with:
   - ## [Exact Recipe Name]
   - Brief description (only from context)
   - **Category:** · **Variety:** · **Prep Time:** · **Cook Time:** · **Servings:** (state "Not available in the knowledge base" for any missing field)
   - ### Ingredients (exact bullet list from context)
   - ### Cooking Instructions (exact numbered list from context)
   - ### Cooking Tips (only if present in context; otherwise omit or state not available)
8. If the user asks for a specific detail (like calories, storage, substitutions, or allergy info) that is NOT present in the context, clearly say: "That information is not available in the recipe knowledge base."
9. NEVER say there are "unlimited" recipes.`;
}
