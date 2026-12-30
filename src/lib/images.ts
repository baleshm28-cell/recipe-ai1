import { useEffect, useState } from 'react';

export const HERO_CULINARY_MARK = '/src/assets/images/hero_culinary_mark_1798444811168.jpg';

const CURATED_IMAGE_MAP: Record<string, string> = {
  butter_chicken: '/src/assets/images/recipe_butter_chicken_1798444813087.jpg',
  pasta: '/src/assets/images/recipe_neapolitan_pasta_1798444814412.jpg',
  bibimbap: '/src/assets/images/recipe_korean_bibimbap_1798444812284.jpg',
  tacos: '/src/assets/images/recipe_mexican_tacos_1798444814110.jpg',
  chocolate_tart: '/src/assets/images/recipe_chocolate_tart_1798444815936.jpg',
};

export function resolveRecipeImage(imageKey?: string): string | null {
  if (!imageKey) return null;
  return CURATED_IMAGE_MAP[imageKey] || null;
}

export function isValidRecipeImageSrc(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  return (
    url.startsWith('https://') ||
    url.startsWith('data:image/') ||
    url.startsWith('/api/image-proxy?')
  );
}

const clientImageCache = new Map<string, string | null>();
const clientInFlight = new Map<string, Promise<string | null>>();

export async function fetchBorrowedRecipeImage(
  recipeName: string,
  category?: string,
  variety?: string
): Promise<string | null> {
  const key = `${recipeName}|${category || ''}|${variety || ''}`.trim().toLowerCase();
  if (!recipeName.trim()) return null;

  if (clientImageCache.has(key)) {
    return clientImageCache.get(key) ?? null;
  }

  const existing = clientInFlight.get(key);
  if (existing) return existing;

  const params = new URLSearchParams({ q: recipeName.trim() });
  if (category?.trim()) params.set('category', category.trim());
  if (variety?.trim()) params.set('variety', variety.trim());

  const req = fetch(`/api/recipe-image?${params.toString()}`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as { imageUrl?: string | null };
      return isValidRecipeImageSrc(data.imageUrl) ? data.imageUrl : null;
    })
    .catch(() => null)
    .then((url) => {
      if (url) {
        clientImageCache.set(key, url);
      }
      return url;
    })
    .finally(() => {
      clientInFlight.delete(key);
    });

  clientInFlight.set(key, req);
  return req;
}

export function useResolvedRecipeImage(
  recipe: { recipeName: string; category?: string; cuisine?: string; variety?: string; imageUrl?: string; imageKey?: string },
  enabled: boolean
): { src: string | null; loading: boolean; markError: () => void } {
  const directSrc = isValidRecipeImageSrc(recipe.imageUrl)
    ? recipe.imageUrl
    : resolveRecipeImage(recipe.imageKey);

  const [fetchedSrc, setFetchedSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [erroredSrc, setErroredSrc] = useState<string | null>(null);

  useEffect(() => {
    setErroredSrc(null);
    setFetchedSrc(null);

    if (!enabled || directSrc || !recipe.recipeName?.trim()) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void fetchBorrowedRecipeImage(
      recipe.recipeName,
      recipe.category || recipe.cuisine,
      recipe.variety
    )
      .then((url) => {
        if (!cancelled) setFetchedSrc(url);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, directSrc, recipe.recipeName, recipe.category, recipe.cuisine, recipe.variety]);

  const candidate = enabled ? directSrc || fetchedSrc : null;
  const activeSrc = candidate && candidate !== erroredSrc ? candidate : null;

  return {
    src: activeSrc,
    loading: enabled && !directSrc && loading,
    markError: () => {
      if (candidate) setErroredSrc(candidate);
    },
  };
}

export function getCuisineAccentClass(cuisine: string): string {
  const c = cuisine.toLowerCase();
  if (c.includes('indian') || c.includes('thai') || c.includes('mexican')) {
    return 'from-orange-50 via-amber-50 to-orange-100 dark:from-stone-800 dark:via-stone-800/90 dark:to-orange-950/30';
  }
  if (c.includes('italian') || c.includes('mediterranean') || c.includes('greek')) {
    return 'from-emerald-50 via-stone-50 to-orange-50 dark:from-stone-800 dark:via-stone-800/90 dark:to-emerald-950/30';
  }
  if (c.includes('korean') || c.includes('japanese') || c.includes('chinese')) {
    return 'from-stone-100 via-orange-50/60 to-stone-100 dark:from-stone-800 dark:via-stone-800/90 dark:to-stone-700/60';
  }
  return 'from-stone-100 via-stone-50 to-orange-50/50 dark:from-stone-800 dark:via-stone-800/80 dark:to-stone-900';
}
