import type { DifficultyLevel, RecipeDiet, StructuredRecipe } from '../types';

function cleanMarkdownText(input: string): string {
  return input
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-*•]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .trim();
}

function guessImageKey(title: string): string {
  const t = title.toLowerCase();
  if (t.includes('butter chicken')) return 'butter_chicken';
  if (t.includes('tagliatelle') || t.includes('burrata')) return 'pasta';
  if (t.includes('bibimbap')) return 'bibimbap';
  if (t.includes('chocolate tart')) return 'chocolate_tart';
  if (t.includes('taco')) return 'tacos';
  return '';
}

function extractField(content: string, label: string): string {
  const regex = new RegExp(`(?:\\*\\*)?${label}(?:\\*\\*)?\\s*[:\\-]\\s*([^\\n|·•]+)`, 'i');
  const match = content.match(regex);
  return match ? cleanMarkdownText(match[1]).slice(0, 40) : '';
}

function extractDiet(content: string): RecipeDiet {
  const lower = content.toLowerCase();
  const dietMatch = lower.match(/\bdiet\s*[:\-]\s*([^\n|·•]+)/i);
  const raw = dietMatch ? dietMatch[1] : lower.slice(0, 350);
  if (raw.includes('non-veg') || raw.includes('chicken') || raw.includes('mutton') || raw.includes('fish') || raw.includes('beef') || raw.includes('pork') || raw.includes('shrimp') || raw.includes('prawn')) {
    return 'non-vegetarian';
  }
  if (raw.includes('vegan')) return 'vegan';
  if (raw.includes('eggetarian') || (raw.includes('egg') && !raw.includes('eggless'))) return 'eggetarian';
  return 'vegetarian';
}

function extractDifficulty(content: string): DifficultyLevel {
  const raw = extractField(content, 'Difficulty').toLowerCase();
  if (raw.includes('hard') || raw.includes('advanced')) return 'Hard';
  if (raw.includes('medium') || raw.includes('intermediate')) return 'Medium';
  return 'Easy';
}

/**
 * Parses a streamed Markdown recipe response into a StructuredRecipe
 * so users can always open the recipe card or save any chat recipe to their Cookbook.
 * Returns null for greetings, rejections, or short cooking tips without ingredients/steps.
 */
export function extractRecipeFromMarkdown(content: string): StructuredRecipe | null {
  if (!content || content.length < 180) return null;
  if (content.startsWith("I'm your AI Recipe Assistant!")) return null;

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let title = '';
  let description = '';

  type Section =
    | 'none'
    | 'ingredients'
    | 'instructions'
    | 'tips'
    | 'substitutions'
    | 'serving'
    | 'storage'
    | 'nutrition'
    | 'allergy';

  let current: Section = 'none';
  const ingredients: string[] = [];
  const instructions: string[] = [];
  const cookingTips: string[] = [];
  const substitutions: string[] = [];
  const servingParts: string[] = [];
  const storageParts: string[] = [];
  const nutritionParts: string[] = [];
  const allergyParts: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Detect main heading
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const heading = cleanMarkdownText(hMatch[2]);
      const hLower = heading.toLowerCase();
      const level = hMatch[1].length;

      if (hLower.includes('ingredient')) {
        current = 'ingredients';
        continue;
      }
      if (
        hLower.includes('instruction') ||
        hLower.includes('method') ||
        hLower.includes('direction') ||
        hLower.includes('preparation') ||
        hLower.includes('how to make') ||
        hLower.includes('steps')
      ) {
        current = 'instructions';
        continue;
      }
      if (hLower.includes('substitution') || hLower.includes('swap') || hLower.includes('variation')) {
        current = 'substitutions';
        continue;
      }
      if (hLower.includes('tip')) {
        current = 'tips';
        continue;
      }
      if (hLower.includes('serving')) {
        current = 'serving';
        continue;
      }
      if (hLower.includes('storage') || hLower.includes('safety')) {
        current = 'storage';
        continue;
      }
      if (hLower.includes('allerg')) {
        current = 'allergy';
        continue;
      }
      if (hLower.includes('nutrition')) {
        current = 'nutrition';
        continue;
      }

      if (!title && level <= 3) {
        title = heading.slice(0, 120);
        current = 'none';
        continue;
      }
      // Sub-heading inside ingredients/instructions (e.g., "For the Batter")
      if (current === 'ingredients' && heading.length < 60) {
        continue;
      }
      continue;
    }

    // Also handle bold standalone labels like "**Ingredients:**"
    const boldLabelMatch = trimmed.match(/^\*\*([A-Za-z &\-]+):?\*\*$/);
    if (boldLabelMatch) {
      const l = boldLabelMatch[1].toLowerCase();
      if (l.includes('ingredient')) {
        current = 'ingredients';
        continue;
      }
      if (l.includes('instruction') || l.includes('step') || l.includes('method')) {
        current = 'instructions';
        continue;
      }
      if (l.includes('tip')) {
        current = 'tips';
        continue;
      }
      if (l.includes('substitution')) {
        current = 'substitutions';
        continue;
      }
      if (l.includes('serving')) {
        current = 'serving';
        continue;
      }
      if (l.includes('storage')) {
        current = 'storage';
        continue;
      }
      if (l.includes('nutrition') || l.includes('allerg')) {
        current = 'nutrition';
        continue;
      }
    }

    if (current === 'none' && !description && !trimmed.startsWith('**Prep') && !trimmed.startsWith('Cuisine:') && !trimmed.startsWith('---')) {
      description = cleanMarkdownText(trimmed).slice(0, 380);
      continue;
    }

    const isListItem = /^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed);
    const cleaned = cleanMarkdownText(trimmed);
    if (!cleaned) continue;

    switch (current) {
      case 'ingredients':
        if (isListItem && ingredients.length < 40) ingredients.push(cleaned.slice(0, 200));
        break;
      case 'instructions':
        if ((isListItem || cleaned.length > 20) && instructions.length < 30) {
          instructions.push(cleaned.slice(0, 500));
        }
        break;
      case 'tips':
        if (cookingTips.length < 10) cookingTips.push(cleaned.slice(0, 300));
        break;
      case 'substitutions':
        if (substitutions.length < 12) substitutions.push(cleaned.slice(0, 300));
        break;
      case 'serving':
        servingParts.push(cleaned);
        break;
      case 'storage':
        storageParts.push(cleaned);
        break;
      case 'nutrition':
        if (cleaned.toLowerCase().includes('allerg')) {
          allergyParts.push(cleaned);
        } else {
          nutritionParts.push(cleaned);
        }
        break;
      case 'allergy':
        allergyParts.push(cleaned);
        break;
      default:
        break;
    }
  }

  // Must actually have a title, at least 2 ingredients, and at least 2 steps
  if (!title || ingredients.length < 2 || instructions.length < 2) {
    return null;
  }

  return {
    recipeName: title,
    description: description || `Delicious homemade ${title}.`,
    cuisine: extractField(content, 'Cuisine') || 'Home Kitchen',
    diet: extractDiet(content),
    prepTime: extractField(content, 'Prep(?:\\s*Time)?') || '15 min',
    cookTime: extractField(content, 'Cook(?:\\s*Time)?') || '25 min',
    totalTime: extractField(content, 'Total(?:\\s*Time)?') || '40 min',
    servings: extractField(content, 'Servings?') || '4 servings',
    difficulty: extractDifficulty(content),
    imageKey: guessImageKey(title),
    ingredients,
    instructions,
    cookingTips,
    substitutions,
    servingSuggestions: servingParts.join(' ').slice(0, 400),
    storageInstructions: storageParts.join(' ').slice(0, 400),
    nutritionalInfo:
      nutritionParts.join(' ').slice(0, 400) ||
      'Estimated nutritional values vary depending on ingredients and serving sizes.',
    allergyWarning:
      allergyParts.join(' ').slice(0, 400) ||
      'Always check packaged ingredients and spice blends for potential allergens or cross-contact.',
  };
}
