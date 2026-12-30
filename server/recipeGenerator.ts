import { GoogleGenAI } from '@google/genai';

export type RecipeDetailLevel = 'Basic' | 'Detailed' | 'Very Detailed';

export interface GeneratedRecipeDraftPayload {
  recipeName: string;
  category: string;
  variety: string;
  description: string;
  prepTime: string;
  cookTime: string;
  servings: string;
  ingredients: string[];
  instructions: string[];
  cookingTips: string[];
}

export interface GenerateBatchParams {
  ai: GoogleGenAI;
  category: string;
  batchCount: number;
  detailLevel: RecipeDetailLevel;
  customInstructions: string;
  excludeNames: string[];
  batchIndex: number;
  totalBatches: number;
}

const GENERATOR_MODEL = 'gemini-3.5-flash-lite';

const DETAIL_SPECS: Record<RecipeDetailLevel, string> = {
  Basic:
    'Basic detail: 1-2 sentence description, 5-8 essential ingredients with clear measurements, 4-6 clear step-by-step instructions, and 1-2 concise cooking tips.',
  Detailed:
    'Detailed: appetizing 2-3 sentence description, 8-14 complete ingredients with exact quantities and prep states (e.g. chopped, grated), 7-10 thorough numbered cooking steps with heat levels and visual doneness cues, and 3-4 practical cooking tips.',
  'Very Detailed':
    'Very Detailed chef-grade: rich 2-4 sentence description, 10-18 comprehensive ingredients including tempering/marinade/garnish quantities, 10-15 thorough step-by-step instructions covering exact heat settings, timing ranges, aroma/texture indicators, and plating, plus 4-6 expert cooking tips.',
};

const GENERATED_RECIPES_JSON_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      recipeName: {
        type: 'string',
        description: 'Distinct, authentic recipe title (max 110 characters).',
      },
      category: {
        type: 'string',
        description: 'Primary recipe category (max 55 characters).',
      },
      variety: {
        type: 'string',
        description: 'Regional style, sub-type, or flavor variety (max 75 characters).',
      },
      description: {
        type: 'string',
        description: 'Concise, appetizing overview of the dish (max 550 characters).',
      },
      prepTime: {
        type: 'string',
        description: 'Preparation time, e.g. "15 mins".',
      },
      cookTime: {
        type: 'string',
        description: 'Cooking time, e.g. "25 mins".',
      },
      servings: {
        type: 'string',
        description: 'Yield or servings, e.g. "4 servings".',
      },
      ingredients: {
        type: 'array',
        items: { type: 'string' },
        description: 'Complete list of ingredients with quantities and measurements.',
      },
      instructions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Sequential cooking steps in chronological order without step numbers prefixed.',
      },
      cookingTips: {
        type: 'array',
        items: { type: 'string' },
        description: 'Helpful culinary tips, storage notes, or serving advice.',
      },
    },
    required: [
      'recipeName',
      'category',
      'variety',
      'description',
      'prepTime',
      'cookTime',
      'servings',
      'ingredients',
      'instructions',
      'cookingTips',
    ],
  },
};

export function normalizeRecipeKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clampString(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, max);
}

function clampStringArray(val: unknown, maxItems: number, maxLen = 580): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((entry) =>
      typeof entry === 'string'
        ? entry
            .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxLen)
        : ''
    )
    .filter(Boolean)
    .slice(0, maxItems);
}

export function sanitizeGeneratedRecipe(
  raw: unknown,
  requestedCategory: string
): GeneratedRecipeDraftPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const recipeName = clampString(obj.recipeName, 120);
  if (!recipeName || recipeName.length < 2) return null;

  const isMixed = /^all\b|^mixed\b|^any\b/i.test(requestedCategory.trim());
  const rawCat = clampString(obj.category, 60);
  const category = (!isMixed && requestedCategory.trim() ? clampString(requestedCategory, 60) : rawCat) || 'General';

  const variety = clampString(obj.variety, 80);
  const description = clampString(obj.description, 600) || `Traditional ${recipeName} recipe.`;
  const prepTime = clampString(obj.prepTime, 40) || '10 mins';
  const cookTime = clampString(obj.cookTime, 40) || '20 mins';
  const servings = clampString(obj.servings, 40) || '2 servings';
  const ingredients = clampStringArray(obj.ingredients, 60, 580);
  const instructions = clampStringArray(obj.instructions, 50, 580);
  const cookingTips = clampStringArray(obj.cookingTips, 25, 580);

  if (ingredients.length === 0 || instructions.length === 0) {
    return null;
  }

  return {
    recipeName,
    category,
    variety,
    description,
    prepTime,
    cookTime,
    servings,
    ingredients,
    instructions,
    cookingTips,
  };
}

function parseJsonArrayFromText(rawText: string): unknown[] {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  if (!cleaned) return [];
  const parsed = JSON.parse(cleaned) as unknown;
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { recipes?: unknown[] }).recipes)) {
    return (parsed as { recipes: unknown[] }).recipes;
  }
  return [];
}

export async function generateRecipeBatch(
  params: GenerateBatchParams
): Promise<GeneratedRecipeDraftPayload[]> {
  const {
    ai,
    category,
    batchCount,
    detailLevel,
    customInstructions,
    excludeNames,
    batchIndex,
    totalBatches,
  } = params;

  const isMixed = /^all\b|^mixed\b|^any\b/i.test(category.trim());
  const categoryDirective = isMixed
    ? 'Generate a diverse mix of popular authentic recipes across varied categories (e.g., Indian Curries, Street Food, Noodles & Maggi, Pasta, Rice & Biryani, Snacks, Desserts, Breakfast).'
    : `Every recipe MUST belong to the "${category}" category, showcasing diverse authentic varieties, regional styles, spice profiles, and preparation methods within "${category}".`;

  const exclusionSnippet = excludeNames.length
    ? `\nDO NOT repeat or closely duplicate any of these existing or already-generated recipe names:\n${excludeNames
        .slice(-180)
        .map((n) => `- ${n}`)
        .join('\n')}`
    : '';

  const customBlock = customInstructions.trim()
    ? `\nAdditional administrator instructions: ${customInstructions.trim()}`
    : '';

  const systemInstruction = `You are a professional culinary recipe author preparing verified, well-tested recipes for a recipe knowledge base.
Return ONLY valid JSON matching the requested schema.
Field limits (strict):
- recipeName <= 115 chars
- category <= 55 chars
- variety <= 75 chars
- description <= 560 chars
- prepTime, cookTime, servings <= 35 chars each
- every ingredient, instruction, and cooking tip <= 560 chars each
- Do not prefix numbered steps like "1." inside the instructions strings.
- Every ingredient must include practical measurements or quantities.
- Create genuinely distinct dishes with no duplicate or near-identical variants.`;

  const prompt = `Generate exactly ${batchCount} unique, complete recipes (batch ${batchIndex + 1} of ${totalBatches}).
${categoryDirective}
Detail level: ${DETAIL_SPECS[detailLevel]}${customBlock}${exclusionSnippet}`;

  const interaction = await ai.interactions.create({
    model: GENERATOR_MODEL,
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    generation_config: {
      thinking_level: 'minimal',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: GENERATED_RECIPES_JSON_SCHEMA,
    },
  });

  const rawText = interaction.output_text || '[]';
  const rawItems = parseJsonArrayFromText(rawText);

  const sanitized: GeneratedRecipeDraftPayload[] = [];
  for (const item of rawItems) {
    const clean = sanitizeGeneratedRecipe(item, category);
    if (clean) sanitized.push(clean);
  }
  return sanitized;
}
