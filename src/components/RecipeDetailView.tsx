import { useState } from 'react';
import {
  Bookmark,
  Check,
  ChefHat,
  Clock,
  Info,
  MessageSquare,
  Users,
  AlertTriangle,
  UtensilsCrossed,
  Archive,
  RefreshCw,
} from 'lucide-react';
import type { StructuredRecipe } from '../types';
import { getCuisineAccentClass, useResolvedRecipeImage } from '../lib/images';

interface RecipeDetailViewProps {
  recipe: StructuredRecipe;
  showImage?: boolean;
  isSaved: boolean;
  onToggleSave: (recipe: StructuredRecipe) => void;
  onAskInChat?: (prompt: string) => void;
  compact?: boolean;
}

export function RecipeDetailView({
  recipe,
  showImage = true,
  isSaved,
  onToggleSave,
  onAskInChat,
  compact = false,
}: RecipeDetailViewProps) {
  const [checkedIngredients, setCheckedIngredients] = useState<Record<number, boolean>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const { src: imgSrc, loading: imageLoading, markError } = useResolvedRecipeImage(recipe, showImage);

  const toggleIngredient = (idx: number) => {
    setCheckedIngredients((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const toggleStep = (idx: number) => {
    setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const dietLabel =
    recipe.diet === 'non-vegetarian'
      ? 'Non-Vegetarian'
      : recipe.diet === 'eggetarian'
      ? 'Eggetarian'
      : recipe.diet === 'vegan'
      ? 'Vegan'
      : 'Vegetarian';

  return (
    <article className="bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden">
      {/* Header media or clean editorial cover */}
      {showImage && (
        <div className={`relative w-full ${compact ? 'h-48 sm:h-60' : 'h-56 sm:h-80'} overflow-hidden`}>
          {imgSrc ? (
            <>
              <img
                src={imgSrc}
                alt={recipe.recipeName}
                referrerPolicy="no-referrer"
                onError={markError}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-5 sm:p-6">
                <p className="text-xs font-medium text-white/90 mb-1.5 tracking-wide">
                  {recipe.category || recipe.cuisine}
                  {recipe.variety ? ` · ${recipe.variety}` : ''} <span aria-hidden="true">·</span> {dietLabel}{' '}
                  <span aria-hidden="true">·</span> {recipe.difficulty}
                </p>
                <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-white leading-tight text-balance">
                  {recipe.recipeName}
                </h3>
              </div>
            </>
          ) : imageLoading ? (
            <div className="w-full h-full animate-pulse bg-stone-200/80 dark:bg-stone-800/80 flex flex-col justify-end p-5 sm:p-6">
              <ChefHat className="w-8 h-8 text-stone-400 dark:text-stone-600 mb-auto" />
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">
                {recipe.category || recipe.cuisine}
                {recipe.variety ? ` · ${recipe.variety}` : ''} <span aria-hidden="true">·</span> {dietLabel}{' '}
                <span aria-hidden="true">·</span> {recipe.difficulty}
              </p>
              <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100 leading-tight text-balance">
                {recipe.recipeName}
              </h3>
            </div>
          ) : (
            <div
              className={`w-full h-full bg-gradient-to-br ${getCuisineAccentClass(
                recipe.category || recipe.cuisine
              )} flex flex-col justify-end p-5 sm:p-6`}
            >
              <ChefHat className="w-8 h-8 text-orange-600/70 dark:text-orange-400/70 mb-auto" />
              <p className="text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                {recipe.category || recipe.cuisine}
                {recipe.variety ? ` · ${recipe.variety}` : ''} <span aria-hidden="true">·</span> {dietLabel}{' '}
                <span aria-hidden="true">·</span> {recipe.difficulty}
              </p>
              <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100 leading-tight text-balance">
                {recipe.recipeName}
              </h3>
            </div>
          )}
        </div>
      )}

      <div className="p-5 sm:p-6 space-y-6">
        {/* Title fallback when images are disabled */}
        {!showImage && (
          <div>
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">
              {recipe.category || recipe.cuisine}
              {recipe.variety ? ` · ${recipe.variety}` : ''} <span aria-hidden="true">·</span> {dietLabel}{' '}
              <span aria-hidden="true">·</span> {recipe.difficulty}
            </p>
            <h3 className="font-editorial text-2xl font-semibold text-stone-900 dark:text-stone-100 leading-tight">
              {recipe.recipeName}
            </h3>
          </div>
        )}

        {/* Description + actions */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed max-w-2xl">
            {recipe.description}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleSave(recipe)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isSaved
                  ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300'
                  : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
              {isSaved ? 'Saved' : 'Save Recipe'}
            </button>
            {onAskInChat && (
              <button
                type="button"
                onClick={() =>
                  onAskInChat(
                    `Can you suggest easy ingredient substitutions or flavor variations for ${recipe.recipeName}?`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Ask Chef
              </button>
            )}
          </div>
        </div>

        {/* Recipe Information Row (Clean hairline metadata grid, no nested pill boxes) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4 py-4 border-y border-stone-200/80 dark:border-stone-800">
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-0.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> Prep Time
            </p>
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 tabular-nums">
              {recipe.prepTime || '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-0.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> Cook Time
            </p>
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 tabular-nums">
              {recipe.cookTime || '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-0.5">Total Time</p>
            <p className="text-sm font-semibold text-orange-600 dark:text-orange-400 tabular-nums">
              {recipe.totalTime || '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-0.5 flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> Servings
            </p>
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 tabular-nums">
              {recipe.servings || '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mb-0.5">Difficulty</p>
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              {recipe.difficulty}
            </p>
          </div>
        </div>

        {/* Allergy Notice */}
        {recipe.allergyWarning && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              <strong className="font-semibold">Allergy &amp; Safety Notice:</strong>{' '}
              {recipe.allergyWarning}
            </span>
          </div>
        )}

        {/* Ingredients + Instructions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5">
            <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 mb-3">
              Ingredients
            </h4>
            <ul className="space-y-2.5">
              {recipe.ingredients.map((item, idx) => {
                const done = Boolean(checkedIngredients[idx]);
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => toggleIngredient(idx)}
                      className="w-full text-left flex items-start gap-2.5 group cursor-pointer"
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          done
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-stone-300 dark:border-stone-600 group-hover:border-orange-500'
                        }`}
                      >
                        {done && <Check className="w-3 h-3" />}
                      </span>
                      <span
                        className={`text-sm leading-snug ${
                          done
                            ? 'line-through text-stone-400 dark:text-stone-500'
                            : 'text-stone-700 dark:text-stone-200'
                        }`}
                      >
                        {item}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="lg:col-span-7">
            <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 mb-3">
              Cooking Instructions
            </h4>
            <ol className="space-y-4">
              {recipe.instructions.map((step, idx) => {
                const done = Boolean(checkedSteps[idx]);
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => toggleStep(idx)}
                      className="w-full text-left flex items-start gap-3 group cursor-pointer"
                    >
                      <span
                        className={`mt-0.5 w-6 h-6 rounded-full text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 transition-colors ${
                          done
                            ? 'bg-emerald-600 text-white'
                            : 'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 group-hover:bg-orange-100 dark:group-hover:bg-orange-900/50'
                        }`}
                      >
                        {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                      </span>
                      <span
                        className={`text-sm leading-relaxed pt-0.5 ${
                          done
                            ? 'line-through text-stone-400 dark:text-stone-500'
                            : 'text-stone-700 dark:text-stone-200'
                        }`}
                      >
                        {step}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        {/* Supporting Details Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-5 border-t border-stone-200/80 dark:border-stone-800">
          {recipe.cookingTips?.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-stone-900 dark:text-stone-100 mb-2 flex items-center gap-1.5">
                <ChefHat className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                Cooking Tips
              </h4>
              <ul className="space-y-1.5 text-sm text-stone-600 dark:text-stone-300 leading-relaxed list-disc pl-4">
                {recipe.cookingTips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>
          )}

          {recipe.substitutions?.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-stone-900 dark:text-stone-100 mb-2 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Substitution Options
              </h4>
              <ul className="space-y-1.5 text-sm text-stone-600 dark:text-stone-300 leading-relaxed list-disc pl-4">
                {recipe.substitutions.map((sub, i) => (
                  <li key={i}>{sub}</li>
                ))}
              </ul>
            </div>
          )}

          {recipe.servingSuggestions && (
            <div>
              <h4 className="text-xs font-semibold text-stone-900 dark:text-stone-100 mb-1.5 flex items-center gap-1.5">
                <UtensilsCrossed className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                Serving Suggestions
              </h4>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                {recipe.servingSuggestions}
              </p>
            </div>
          )}

          {recipe.storageInstructions && (
            <div>
              <h4 className="text-xs font-semibold text-stone-900 dark:text-stone-100 mb-1.5 flex items-center gap-1.5">
                <Archive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Storage Instructions
              </h4>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                {recipe.storageInstructions}
              </p>
            </div>
          )}
        </div>

        {/* Nutritional Information Disclaimer */}
        {recipe.nutritionalInfo && (
          <div className="pt-4 border-t border-stone-200/80 dark:border-stone-800 flex items-start gap-2 text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              <strong className="font-medium text-stone-700 dark:text-stone-300">
                Nutritional Note:
              </strong>{' '}
              {recipe.nutritionalInfo} Values may vary depending on specific ingredients and serving sizes.
            </span>
          </div>
        )}
      </div>
    </article>
  );
}
