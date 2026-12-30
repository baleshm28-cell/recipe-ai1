import { useEffect, useRef, useState, type TouchEvent } from 'react';
import { ArrowRight, ChefHat, ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import type { TrendingRecipeItem } from '../types';

interface TrendingBannerProps {
  items: TrendingRecipeItem[];
  onAskRecipe: (recipeName: string) => void;
}

const AUTO_ADVANCE_MS = 4500;

export function TrendingBanner({ items, onAskRecipe }: TrendingBannerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  useEffect(() => {
    if (activeIndex >= items.length) {
      setActiveIndex(0);
    }
  }, [items.length, activeIndex]);

  useEffect(() => {
    if (items.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [items.length, paused]);

  if (items.length === 0) return null;

  const safeIndex = activeIndex % items.length;
  const hasMultiple = items.length > 1;

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  };

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % items.length);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    setPaused(true);
    touchStartX.current = e.targetTouches[0]?.clientX ?? null;
    touchEndX.current = null;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    touchEndX.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current !== null && touchEndX.current !== null && hasMultiple) {
      const diff = touchStartX.current - touchEndX.current;
      if (diff > 40) goNext();
      else if (diff < -40) goPrev();
    }
    touchStartX.current = null;
    touchEndX.current = null;
    setPaused(false);
  };

  return (
    <div
      className="w-full mb-6 sm:mb-8 select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      role="region"
      aria-roledescription="carousel"
      aria-label="Trending Indian recipes right now"
    >
      <div className="relative group rounded-2xl overflow-hidden border border-stone-200/90 dark:border-stone-800 shadow-sm bg-stone-900">
        {/* Sliding Carousel Track */}
        <div
          className="flex transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(-${safeIndex * 100}%)` }}
        >
          {items.map((item, idx) => {
            const showPhoto = Boolean(item.imageUrl && !failedImages[item.id]);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={idx === safeIndex ? 0 : -1}
                onClick={() => onAskRecipe(item.recipeName)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onAskRecipe(item.recipeName);
                  }
                }}
                aria-label={`Ask Recipe AI how to make ${item.recipeName}`}
                className="relative w-full shrink-0 h-40 sm:h-48 lg:h-52 cursor-pointer overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                {showPhoto ? (
                  <img
                    src={item.imageUrl!}
                    alt={item.recipeName}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                    className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-stone-900 via-orange-950/90 to-stone-800 flex items-center justify-end pr-8">
                    <ChefHat className="w-20 h-20 text-orange-400/20" />
                  </div>
                )}

                {/* Measured directional scrim for crisp white typography readability */}
                <div className="absolute inset-0 bg-gradient-to-r from-black/88 via-black/62 to-black/15" />

                <div className="relative h-full px-4 sm:px-7 lg:px-9 py-4 sm:py-5 flex flex-col justify-between max-w-[88%] sm:max-w-[70%] lg:max-w-[58%]">
                  <div className="flex items-center gap-2 text-[11px] sm:text-xs font-medium text-orange-300">
                    <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    <span className="truncate">{item.tag || 'Trending in India'}</span>
                    <span aria-hidden="true" className="text-white/40">
                      ·
                    </span>
                    <span className="tabular-nums text-white/80 shrink-0">
                      #{idx + 1} Live India
                    </span>
                  </div>

                  <div className="space-y-1 min-w-0">
                    <h3 className="text-lg sm:text-2xl font-bold text-white tracking-tight truncate">
                      {item.recipeName}
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-200/90 truncate">
                      {item.subtitle || 'Trending recipe across India right now'}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 pt-0.5">
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-stone-950 text-xs font-semibold shadow-xs hover:bg-orange-50 transition-colors whitespace-nowrap">
                      Ask Recipe AI
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                    <span className="hidden sm:inline text-xs text-white/80 truncate">
                      {item.inKnowledgeBase ? 'Available in Knowledge Base' : 'Tap to check Knowledge Base'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive Prev/Next Overlay Controls */}
        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Previous trending recipe"
              className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white backdrop-blur-xs absolute left-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Next trending recipe"
              className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white backdrop-blur-xs absolute right-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* Flipkart-style Pill + Dot Indicator Row */}
      {hasMultiple && (
        <div className="flex items-center justify-center gap-1.5 mt-2.5">
          {items.map((item, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Show trending Indian recipe ${idx + 1}: ${item.recipeName}`}
                className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                  active
                    ? 'w-6 bg-stone-900 dark:bg-stone-100'
                    : 'w-1.5 bg-stone-300 dark:bg-stone-700 hover:bg-stone-400 dark:hover:bg-stone-500'
                }`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
