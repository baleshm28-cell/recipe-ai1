import { useState } from 'react';
import { Bookmark, Clock, Search, Trash2, ChefHat } from 'lucide-react';
import type { RecipeHistoryItem, SavedRecipe, StructuredRecipe } from '../types';
import { RecipeCard } from './RecipeCard';

interface SavedRecipesViewProps {
  recipes: SavedRecipe[];
  showImages: boolean;
  onViewRecipe: (recipe: StructuredRecipe) => void;
  onToggleSave: (recipe: StructuredRecipe) => void;
  onExplore: () => void;
}

export function SavedRecipesView({
  recipes,
  showImages,
  onViewRecipe,
  onToggleSave,
  onExplore,
}: SavedRecipesViewProps) {
  const [query, setQuery] = useState('');

  const filtered = recipes.filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.recipeName.toLowerCase().includes(q) ||
      r.cuisine.toLowerCase().includes(q)
    );
  });

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100">
            Saved Recipes
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1 tabular-nums">
            {recipes.length} {recipes.length === 1 ? 'favourite dish' : 'favourite dishes'} in your cookbook
          </p>
        </div>

        {recipes.length > 0 && (
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter saved..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1A1A18] text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-2xl">
          <Bookmark className="w-9 h-9 text-stone-400 mx-auto mb-3" />
          <p className="text-sm font-medium text-stone-800 dark:text-stone-200 mb-1">
            {recipes.length === 0 ? 'No saved recipes yet' : 'No saved recipes match your search'}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">
            Save recipes from chat or Discover to keep them handy anytime.
          </p>
          {recipes.length === 0 && (
            <button
              type="button"
              onClick={onExplore}
              className="px-4 py-2 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors cursor-pointer"
            >
              Explore Recipes
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
          {filtered.map((recipe) => (
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              showImage={showImages}
              isSaved={true}
              onView={onViewRecipe}
              onToggleSave={onToggleSave}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface RecipeHistoryViewProps {
  history: RecipeHistoryItem[];
  onRevisit: (item: RecipeHistoryItem) => void;
  onClearHistory: () => void;
}

export function RecipeHistoryView({
  history,
  onRevisit,
  onClearHistory,
}: RecipeHistoryViewProps) {
  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100">
            Recipe History
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
            Revisit dishes you have recently opened or asked Recipe AI to cook up.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/50 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear History
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-2xl">
          <Clock className="w-9 h-9 text-stone-400 mx-auto mb-3" />
          <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
            Your recipe viewing history is empty
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-800 rounded-2xl divide-y divide-stone-100 dark:divide-stone-800/80 overflow-hidden">
          {history.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onRevisit(item)}
              className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-stone-50 dark:hover:bg-stone-800/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <ChefHat className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                    {item.title}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                    {item.cuisine} <span aria-hidden="true">·</span> {item.totalTime}{' '}
                    <span aria-hidden="true">·</span> {item.difficulty}
                  </p>
                </div>
              </div>
              <span className="text-xs text-stone-400 whitespace-nowrap shrink-0 tabular-nums">
                {new Date(item.viewedAtMs).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
