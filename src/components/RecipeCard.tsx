import { Bookmark, ChefHat } from 'lucide-react';
import type { StructuredRecipe } from '../types';
import { getCuisineAccentClass, useResolvedRecipeImage } from '../lib/images';

interface RecipeCardProps {
  recipe: StructuredRecipe;
  isSaved: boolean;
  showImage?: boolean;
  onView: (recipe: StructuredRecipe) => void;
  onToggleSave: (recipe: StructuredRecipe) => void;
}

export function RecipeCard({
  recipe,
  isSaved,
  showImage = true,
  onView,
  onToggleSave,
}: RecipeCardProps) {
  const { src, loading, markError } = useResolvedRecipeImage(recipe, showImage);

  return (
    <div className="group bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden flex flex-col transition-colors hover:border-stone-300 dark:hover:border-stone-700">
      <button
        type="button"
        onClick={() => onView(recipe)}
        className="relative w-full aspect-[4/3] overflow-hidden text-left cursor-pointer bg-stone-100 dark:bg-stone-900"
        aria-label={`View ${recipe.recipeName}`}
      >
        {src ? (
          <img
            src={src}
            alt={recipe.recipeName}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={markError}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : loading ? (
          <div className="w-full h-full animate-pulse bg-stone-200/70 dark:bg-stone-800/70 flex flex-col items-center justify-center p-4 text-center">
            <ChefHat className="w-7 h-7 text-stone-400 dark:text-stone-600 mb-1.5" />
          </div>
        ) : (
          <div
            className={`w-full h-full bg-gradient-to-br ${getCuisineAccentClass(
              recipe.cuisine
            )} flex flex-col items-center justify-center p-4 text-center`}
          >
            <ChefHat className="w-8 h-8 text-orange-600/75 dark:text-orange-400/75 mb-2" />
            <span className="font-editorial text-base font-medium text-stone-800 dark:text-stone-200 line-clamp-2">
              {recipe.recipeName}
            </span>
          </div>
        )}
      </button>

      <div className="p-4 flex flex-col flex-1">
        <div className="text-xs text-stone-500 dark:text-stone-400 mb-1.5 flex items-center gap-1.5 flex-wrap tabular-nums">
          <span>
            {recipe.category || recipe.cuisine || 'Approved'}
            {recipe.variety ? ` · ${recipe.variety}` : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>{recipe.totalTime}</span>
          <span aria-hidden="true">·</span>
          <span>{recipe.difficulty}</span>
        </div>

        <button
          type="button"
          onClick={() => onView(recipe)}
          className="text-left cursor-pointer mb-1.5"
        >
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 leading-snug group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors line-clamp-2">
            {recipe.recipeName}
          </h3>
        </button>

        <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed line-clamp-2 mb-4 flex-1">
          {recipe.description}
        </p>

        <div className="flex items-center gap-2 pt-3 border-t border-stone-100 dark:border-stone-800/80">
          <button
            type="button"
            onClick={() => onView(recipe)}
            className="flex-1 min-h-[40px] px-3 py-2 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Recipe
          </button>
          <button
            type="button"
            onClick={() => onToggleSave(recipe)}
            aria-label={isSaved ? 'Remove from saved recipes' : 'Save recipe'}
            className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isSaved
                ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300'
                : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800'
            }`}
          >
            <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
            {isSaved ? 'Saved' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
