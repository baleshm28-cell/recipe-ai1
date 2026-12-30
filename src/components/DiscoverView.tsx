import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Search, Shuffle, ChefHat, AlertCircle, Loader2, Shield } from 'lucide-react';
import type { StructuredRecipe, UserPreferences } from '../types';
import { RecipeCard } from './RecipeCard';

interface DiscoverViewProps {
  preferences: UserPreferences;
  savedRecipeNames: Set<string>;
  onViewRecipe: (recipe: StructuredRecipe) => void;
  onToggleSave: (recipe: StructuredRecipe) => void;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
  onOpenAdmin?: () => void;
}

type DiscoveryMode = 'browse' | 'ingredients' | 'ai-search';

export function DiscoverView({
  preferences,
  savedRecipeNames,
  onViewRecipe,
  onToggleSave,
  onNotify,
  onOpenAdmin,
}: DiscoverViewProps) {
  const [mode, setMode] = useState<DiscoveryMode>('browse');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [quickOnly, setQuickOnly] = useState(false);

  const [publishedRecipes, setPublishedRecipes] = useState<StructuredRecipe[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  const [ingredientInput, setIngredientInput] = useState('');
  const [aiResults, setAiResults] = useState<StructuredRecipe[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiLoadingMore, setAiLoadingMore] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiRejection, setAiRejection] = useState('');
  const [lastQuery, setLastQuery] = useState<{ apiMode: 'ingredients' | 'random' | 'search'; queryText: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingCatalog(true);
    setCatalogError('');
    fetch('/api/rag/recipes')
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load approved recipes.');
        return (data.recipes || []) as StructuredRecipe[];
      })
      .then((list) => {
        if (!cancelled) setPublishedRecipes(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(err instanceof Error ? err.message : 'Could not load approved recipes.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    publishedRecipes.forEach((r) => {
      const cat = (r.category || r.cuisine || '').trim();
      if (cat) set.add(cat);
    });
    return Array.from(set);
  }, [publishedRecipes]);

  const filteredPublished = useMemo(() => {
    return publishedRecipes.filter((r) => {
      const cat = (r.category || r.cuisine || '').toLowerCase();
      if (selectedCategory !== 'All' && cat !== selectedCategory.toLowerCase()) {
        return false;
      }
      if (quickOnly) {
        const mins = parseInt(r.totalTime, 10);
        if (!Number.isNaN(mins) && mins > 30) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        return (
          r.recipeName.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          cat.includes(q) ||
          (r.variety || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [publishedRecipes, selectedCategory, quickOnly, searchTerm]);

  const runDiscoverApi = async (
    apiMode: 'ingredients' | 'random' | 'search',
    queryText: string,
    append = false
  ) => {
    if (append) {
      setAiLoadingMore(true);
    } else {
      setAiLoading(true);
      setLastQuery({ apiMode, queryText });
    }
    setAiError('');
    setAiRejection('');
    try {
      const excludeNames = append ? aiResults.map((r) => r.recipeName) : [];
      const res = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: apiMode,
          query: queryText,
          cuisine: selectedCategory === 'All' ? '' : selectedCategory,
          maxMinutes: quickOnly ? 30 : undefined,
          excludeNames,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not search approved recipes right now.');
      }
      if (data.isRejection) {
        setAiRejection(data.message);
        if (!append) setAiResults([]);
        return;
      }
      const list: StructuredRecipe[] = (data.recipes || []) as StructuredRecipe[];
      if (append) {
        const existing = new Set(aiResults.map((r) => r.recipeName.toLowerCase()));
        const unique = list.filter((r) => !existing.has(r.recipeName.toLowerCase()));
        setAiResults((prev) => [...prev, ...unique]);
        onNotify(unique.length ? `Loaded ${unique.length} more approved recipes.` : 'All matching recipes are already shown.', 'info');
      } else {
        setAiResults(list);
        if (apiMode === 'random') {
          setMode('ai-search');
          onNotify('Picked from our approved recipe knowledge base.', 'success');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to query approved recipes.';
      setAiError(msg);
      onNotify(msg, 'error');
    } finally {
      setAiLoading(false);
      setAiLoadingMore(false);
    }
  };

  const handleIngredientSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ingredientInput.trim()) return;
    void runDiscoverApi('ingredients', ingredientInput.trim());
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;
    setMode('ai-search');
    void runDiscoverApi('search', searchTerm.trim());
  };

  const displayRecipes = mode === 'browse' ? filteredPublished : aiResults;
  const isBusy = mode === 'browse' ? loadingCatalog : aiLoading;

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100 leading-tight">
            Approved Recipe Library
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
            Browse published recipes verified and stored in our Firestore knowledge base.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runDiscoverApi('random', '')}
          disabled={aiLoading || publishedRecipes.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shuffle className="w-4 h-4" />}
          Pick Random Approved
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 dark:border-stone-800 pb-4">
        <div className="inline-flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-900 rounded-xl">
          {[
            { id: 'browse' as const, label: 'All Published' },
            { id: 'ingredients' as const, label: 'By Ingredients' },
            { id: 'ai-search' as const, label: 'Search Library' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setAiRejection('');
                setAiError('');
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === tab.id
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={() => setQuickOnly((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              quickOnly
                ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                : 'border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-50 dark:hover:bg-stone-800'
            }`}
          >
            Quick (≤30 min)
          </button>
        </div>
      </div>

      {/* Mode-specific Search Bars */}
      {mode === 'ingredients' ? (
        <form onSubmit={handleIngredientSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={ingredientInput}
            onChange={(e) => setIngredientInput(e.target.value)}
            maxLength={300}
            placeholder="Match ingredients in approved recipes (e.g., cheese, noodles, garlic)..."
            className="flex-1 px-4 py-3 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1A1A18] text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          />
          <button
            type="submit"
            disabled={aiLoading || !ingredientInput.trim()}
            className="px-5 py-3 text-sm font-medium rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            Filter Recipes
          </button>
        </form>
      ) : (
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              maxLength={200}
              placeholder="Search approved recipes by name, category, or variety..."
              className="w-full pl-10 pr-4 py-3 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1A1A18] text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
          <button
            type="submit"
            disabled={aiLoading || !searchTerm.trim()}
            className="px-5 py-3 text-sm font-medium rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            Search Knowledge Base
          </button>
        </form>
      )}

      {/* Categories Filter */}
      {categories.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setSelectedCategory(c)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === c
                  ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                  : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      {/* Feedback messages */}
      {catalogError && (
        <div className="flex items-center gap-2 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{catalogError}</span>
        </div>
      )}
      {aiRejection && (
        <div className="p-4 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-sm text-orange-900 dark:text-orange-200">
          {aiRejection}
        </div>
      )}
      {aiError && (
        <div className="flex items-center gap-2 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{aiError}</span>
        </div>
      )}

      {/* Grid / Loading / Empty states */}
      {isBusy ? (
        <div className="py-16 text-center space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-orange-600 mx-auto" />
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Loading approved recipes from Firestore...
          </p>
        </div>
      ) : displayRecipes.length === 0 ? (
        <div className="py-16 px-6 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-2xl">
          <ChefHat className="w-9 h-9 text-stone-400 mx-auto mb-3" />
          <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
            {publishedRecipes.length === 0
              ? 'No approved recipes have been published yet.'
              : mode === 'ingredients'
              ? 'Enter ingredients above to match published recipes.'
              : mode === 'ai-search'
              ? 'No matching published recipes found in the knowledge base.'
              : 'No published recipes match your current filters.'}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5 max-w-md mx-auto">
            {publishedRecipes.length === 0
              ? 'Recipe AI only displays recipes entered and published by an administrator in the Admin Dashboard.'
              : 'Try adjusting your search query or category filter.'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-3">
            {mode === 'browse' && publishedRecipes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setQuickOnly(false);
                  setSearchTerm('');
                }}
                className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
            {publishedRecipes.length === 0 && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                Open Admin Dashboard
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
            Showing {displayRecipes.length} published {displayRecipes.length === 1 ? 'recipe' : 'recipes'} from our approved knowledge base
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
            {displayRecipes.map((r, idx) => (
              <RecipeCard
                key={r.id || `${r.recipeName}-${idx}`}
                recipe={r}
                showImage={preferences.showFoodImages}
                isSaved={savedRecipeNames.has(r.recipeName.toLowerCase())}
                onView={onViewRecipe}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>

          {mode !== 'browse' && lastQuery && displayRecipes.length >= 6 && (
            <div className="flex flex-col items-center gap-2 pt-2">
              <button
                type="button"
                disabled={aiLoadingMore}
                onClick={() => void runDiscoverApi(lastQuery.apiMode, lastQuery.queryText, true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#1A1A18] text-stone-800 dark:text-stone-100 hover:border-orange-500 transition-colors cursor-pointer disabled:opacity-60"
              >
                {aiLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                {aiLoadingMore ? 'Loading more...' : 'Load More Published Recipes'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
