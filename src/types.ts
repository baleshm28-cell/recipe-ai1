export type DietType = 'all' | 'vegetarian' | 'non-vegetarian' | 'vegan' | 'eggetarian';
export type RecipeDiet = 'vegetarian' | 'non-vegetarian' | 'vegan' | 'eggetarian';
export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';
export type SkillLevel = 'beginner' | 'intermediate' | 'advanced';
export type ResponseStyle = 'concise' | 'detailed' | 'step-by-step';
export type ThemeMode = 'light' | 'dark';
export type AppView = 'home' | 'chat' | 'discover' | 'saved' | 'history' | 'admin' | 'admin-generator';

export interface StructuredRecipe {
  id?: string;
  recipeName: string;
  description: string;
  cuisine: string;
  category?: string;
  variety?: string;
  diet: RecipeDiet;
  prepTime: string;
  cookTime: string;
  totalTime: string;
  servings: string;
  difficulty: DifficultyLevel;
  imageKey: string;
  imageUrl?: string;
  ingredients: string[];
  instructions: string[];
  cookingTips: string[];
  substitutions: string[];
  servingSuggestions: string;
  storageInstructions: string;
  nutritionalInfo: string;
  allergyWarning: string;
}

export type IndexingStatus = 'pending' | 'indexed' | 'removed' | 'error' | 'not_configured';

export interface KnowledgeRecipe {
  id: string;
  recipeName: string;
  category: string;
  variety: string;
  description: string;
  imageUrl?: string;
  ingredients: string[];
  prepTime: string;
  cookTime: string;
  servings: string;
  instructions: string[];
  cookingTips: string[];
  published: boolean;
  isTrending?: boolean;
  trendingOrder?: number;
  indexingStatus: IndexingStatus;
  indexingError: string;
  lastIndexedAt: string;
  createdBy: string;
  updatedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface RecipeFormInput {
  recipeName: string;
  category: string;
  variety: string;
  description: string;
  imageUrl?: string;
  ingredients: string[];
  prepTime: string;
  cookTime: string;
  servings: string;
  instructions: string[];
  cookingTips: string[];
  published: boolean;
  isTrending?: boolean;
  trendingOrder?: number;
}

export interface TrendingRecipeItem {
  id: string;
  recipeName: string;
  category?: string;
  variety?: string;
  tag?: string;
  subtitle?: string;
  sourceLabel?: string;
  imageUrl: string | null;
  inKnowledgeBase?: boolean;
}

export interface RecipeCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  varieties: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin';
  createdAtMs: number;
}

export interface PineconeSystemStatus {
  configured: boolean;
  indexName: string;
  embeddingModel: string;
  hasHostOverride: boolean;
  missingEnv: string[];
}

export interface AuthMeResponse {
  authenticated: boolean;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  isAdmin: boolean;
  role: 'admin' | 'user';
}

export type RecipeDetailLevel = 'Basic' | 'Detailed' | 'Very Detailed';

export type GeneratedRecipeImportState =
  | 'idle'
  | 'importing'
  | 'saved_draft'
  | 'indexed'
  | 'pending_index'
  | 'failed_db'
  | 'duplicate_skipped';

export interface GeneratedRecipeDraft {
  tempId: string;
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
  selected: boolean;
  approved: boolean;
  importState?: GeneratedRecipeImportState;
  savedRecipeId?: string;
  importMessage?: string;
}

export interface BulkImportSummary {
  totalGenerated: number;
  totalSelected: number;
  savedFirebase: number;
  indexedPinecone: number;
  failedImports: number;
  pendingIndexing: number;
  duplicateSkipped: number;
  results: Array<{
    tempId: string;
    recipeName: string;
    recipeId?: string;
    status: Exclude<GeneratedRecipeImportState, 'idle' | 'importing'>;
    detail: string;
  }>;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  bio: string;
}

export interface UserPreferences {
  preferredCuisine: string;
  dietType: DietType;
  preferredLanguage: string;
  skillLevel: SkillLevel;
  responseStyle: ResponseStyle;
  dietaryPreferences: string[];
  allergies: string[];
  voiceInputEnabled: boolean;
  spokenResponsesEnabled: boolean;
  showFoodImages: boolean;
  theme: ThemeMode;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  preferredCuisine: '',
  dietType: 'all',
  preferredLanguage: 'English',
  skillLevel: 'intermediate',
  responseStyle: 'detailed',
  dietaryPreferences: [],
  allergies: [],
  voiceInputEnabled: true,
  spokenResponsesEnabled: false,
  showFoodImages: true,
  theme: 'light',
};

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  hasAttachment?: boolean;
  attachmentLabel?: string;
  isRejection?: boolean;
  recipeData?: StructuredRecipe | null;
  imageUrls?: string[];
  createdAtMs: number;
}

export interface ChatConversation {
  id: string;
  title: string;
  lastMessagePreview: string;
  messageCount: number;
  updatedAtMs: number;
  createdAtMs: number;
}

export interface SavedRecipe extends StructuredRecipe {
  id: string;
  createdAtMs: number;
}

export interface RecipeHistoryItem {
  id: string;
  recipeId: string;
  title: string;
  cuisine: string;
  totalTime: string;
  difficulty: string;
  imageKey: string;
  viewedAtMs: number;
}

export const REJECTION_TEXT =
  "I'm your AI Recipe Assistant! 🍳 I can help you with recipes, ingredients, cooking methods, meal ideas, and kitchen tips. Please ask me something related to food or cooking.";
