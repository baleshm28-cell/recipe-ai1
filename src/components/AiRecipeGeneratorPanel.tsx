import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Loader2,
  Pencil,
  RefreshCw,
  Square,
  SquareCheckBig,
  Trash2,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import {
  createRecipeDoc,
  generateAiRecipesStream,
  listAllRecipesAdmin,
  syncRecipeToPinecone,
} from '../lib/adminStorage';
import type {
  BulkImportSummary,
  GeneratedRecipeDraft,
  KnowledgeRecipe,
  RecipeDetailLevel,
  RecipeFormInput,
} from '../types';

interface AiRecipeGeneratorPanelProps {
  existingRecipes: KnowledgeRecipe[];
  categories: string[];
  pineconeConfigured: boolean;
  onImportComplete: () => Promise<void>;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
}

const PRESET_CATEGORIES = [
  'All / Diverse Categories',
  'Maggi & Noodles',
  'Indian Curries',
  'Biryani & Rice',
  'Street Food & Snacks',
  'South Indian',
  'Pasta & Italian',
  'Breads & Parathas',
  'Desserts & Sweets',
  'Healthy & Salads',
];

const COUNT_OPTIONS: Array<10 | 20 | 50> = [10, 20, 50];
const DETAIL_LEVELS: RecipeDetailLevel[] = ['Basic', 'Detailed', 'Very Detailed'];

function normalizeNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function linesToArray(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

function parseErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message);
      if (parsed && typeof parsed.error === 'string') return parsed.error;
    } catch {
      return err.message;
    }
  }
  return fallback;
}

export function AiRecipeGeneratorPanel({
  existingRecipes,
  categories,
  pineconeConfigured,
  onImportComplete,
  onNotify,
}: AiRecipeGeneratorPanelProps) {
  const categoryOptions = useMemo(() => {
    const merged = new Set<string>(['All / Diverse Categories']);
    categories.forEach((c) => {
      if (c.trim()) merged.add(c.trim());
    });
    PRESET_CATEGORIES.forEach((c) => merged.add(c));
    return Array.from(merged);
  }, [categories]);

  const [selectedCategory, setSelectedCategory] = useState<string>('All / Diverse Categories');
  const [customCategory, setCustomCategory] = useState('');
  const [recipeCount, setRecipeCount] = useState<10 | 20 | 50>(10);
  const [detailLevel, setDetailLevel] = useState<RecipeDetailLevel>('Detailed');
  const [customInstructions, setCustomInstructions] = useState('');

  const [generating, setGenerating] = useState(false);
  const [progressInfo, setProgressInfo] = useState({
    generatedCount: 0,
    targetCount: 10,
    message: '',
  });
  const [genError, setGenError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const [drafts, setDrafts] = useState<GeneratedRecipeDraft[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Edit Modal state
  const [editingDraft, setEditingDraft] = useState<GeneratedRecipeDraft | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editVariety, setEditVariety] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPrep, setEditPrep] = useState('');
  const [editCook, setEditCook] = useState('');
  const [editServings, setEditServings] = useState('');
  const [editIngredients, setEditIngredients] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editTips, setEditTips] = useState('');
  const [editApproved, setEditApproved] = useState(false);
  const [editError, setEditError] = useState('');

  // Import state
  const [importing, setImporting] = useState(false);
  const [importProgressText, setImportProgressText] = useState('');
  const [importSummary, setImportSummary] = useState<BulkImportSummary | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingAllFailed, setRetryingAllFailed] = useState(false);

  const existingNameKeys = useMemo(() => {
    const set = new Set<string>();
    existingRecipes.forEach((r) => {
      const k = normalizeNameKey(r.recipeName);
      if (k) set.add(k);
    });
    return set;
  }, [existingRecipes]);

  const effectiveCategory =
    selectedCategory === '__custom__'
      ? customCategory.trim() || 'General'
      : selectedCategory;

  const selectedDrafts = useMemo(() => drafts.filter((d) => d.selected), [drafts]);
  const approvedSelectedCount = useMemo(
    () => selectedDrafts.filter((d) => d.approved).length,
    [selectedDrafts]
  );

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedCategory === '__custom__' && !customCategory.trim()) {
      setGenError('Enter a custom category name or select an existing category.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setGenerating(true);
    setGenError('');
    setImportSummary(null);
    setDrafts([]);
    setExpandedIds({});
    setProgressInfo({
      generatedCount: 0,
      targetCount: recipeCount,
      message: 'Starting AI recipe generation...',
    });

    let seq = 0;
    try {
      const summary = await generateAiRecipesStream(
        {
          category: effectiveCategory,
          count: recipeCount,
          detailLevel,
          customInstructions: customInstructions.trim(),
        },
        {
          onProgress: (info) => {
            setProgressInfo({
              generatedCount: info.generatedCount,
              targetCount: info.targetCount,
              message: info.message,
            });
          },
          onBatch: ({ recipes, generatedCount, targetCount }) => {
            const incomingDrafts: GeneratedRecipeDraft[] = recipes.map((r) => {
              seq += 1;
              return {
                tempId: `gen_${Date.now().toString(36)}_${seq}`,
                recipeName: r.recipeName,
                category: r.category,
                variety: r.variety,
                description: r.description,
                prepTime: r.prepTime,
                cookTime: r.cookTime,
                servings: r.servings,
                ingredients: r.ingredients,
                instructions: r.instructions,
                cookingTips: r.cookingTips,
                selected: true,
                approved: false,
                importState: 'idle',
              };
            });
            setDrafts((prev) => [...prev, ...incomingDrafts]);
            setProgressInfo((prev) => ({
              ...prev,
              generatedCount,
              targetCount,
            }));
          },
        },
        controller.signal
      );

      if (summary.generatedCount === 0) {
        setGenError('No unique recipes could be generated. Try adjusting the category or custom instructions.');
      } else {
        onNotify(
          `Generated ${summary.generatedCount} draft recipes for review. Approve the ones you want to publish.`,
          'success'
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onNotify('Recipe generation stopped. Any recipes already streamed remain in preview.', 'info');
      } else {
        const msg = parseErrorMessage(err, 'Failed to generate recipes.');
        setGenError(msg);
        onNotify(msg, 'error');
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
  };

  const toggleSelect = (tempId: string) => {
    setDrafts((prev) =>
      prev.map((d) => (d.tempId === tempId ? { ...d, selected: !d.selected } : d))
    );
  };

  const toggleApproved = (tempId: string) => {
    setDrafts((prev) =>
      prev.map((d) => (d.tempId === tempId ? { ...d, approved: !d.approved } : d))
    );
  };

  const selectAll = () => {
    setDrafts((prev) => prev.map((d) => ({ ...d, selected: true })));
  };

  const deselectAll = () => {
    setDrafts((prev) => prev.map((d) => ({ ...d, selected: false })));
  };

  const approveSelected = (approvedValue: boolean) => {
    setDrafts((prev) =>
      prev.map((d) => (d.selected ? { ...d, approved: approvedValue } : d))
    );
  };

  const removeDraft = (tempId: string) => {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
  };

  const openEditModal = (draft: GeneratedRecipeDraft) => {
    setEditingDraft(draft);
    setEditName(draft.recipeName);
    setEditCategory(draft.category);
    setEditVariety(draft.variety);
    setEditDesc(draft.description);
    setEditPrep(draft.prepTime);
    setEditCook(draft.cookTime);
    setEditServings(draft.servings);
    setEditIngredients(draft.ingredients.join('\n'));
    setEditInstructions(draft.instructions.join('\n'));
    setEditTips(draft.cookingTips.join('\n'));
    setEditApproved(draft.approved);
    setEditError('');
  };

  const saveEditDraft = (e: FormEvent) => {
    e.preventDefault();
    if (!editingDraft) return;
    const cleanName = editName.trim();
    const cleanCat = editCategory.trim();
    const ingredients = linesToArray(editIngredients);
    const instructions = linesToArray(editInstructions);

    if (!cleanName) {
      setEditError('Recipe name is required.');
      return;
    }
    if (!cleanCat) {
      setEditError('Category is required.');
      return;
    }
    if (ingredients.length === 0) {
      setEditError('At least one ingredient is required.');
      return;
    }
    if (instructions.length === 0) {
      setEditError('At least one instruction step is required.');
      return;
    }

    setDrafts((prev) =>
      prev.map((d) =>
        d.tempId === editingDraft.tempId
          ? {
              ...d,
              recipeName: cleanName.slice(0, 120),
              category: cleanCat.slice(0, 60),
              variety: editVariety.trim().slice(0, 80),
              description: editDesc.trim().slice(0, 600),
              prepTime: editPrep.trim().slice(0, 40),
              cookTime: editCook.trim().slice(0, 40),
              servings: editServings.trim().slice(0, 40),
              ingredients,
              instructions,
              cookingTips: linesToArray(editTips),
              approved: editApproved,
            }
          : d
      )
    );
    setEditingDraft(null);
    onNotify(`Updated draft "${cleanName}".`, 'info');
  };

  const handleImportSelected = async () => {
    const targets = drafts.filter((d) => d.selected);
    if (targets.length === 0) {
      onNotify('Select at least one recipe from the preview to import.', 'info');
      return;
    }

    setImporting(true);
    setImportProgressText('Checking existing Firestore recipes to prevent duplicates...');

    let latestRecipes: KnowledgeRecipe[] = existingRecipes;
    try {
      latestRecipes = await listAllRecipesAdmin();
    } catch {
      // Fallback to already-loaded list if refresh hits transient failure
    }

    const dbNameKeys = new Set<string>();
    const dbIds = new Set<string>();
    latestRecipes.forEach((r) => {
      dbIds.add(r.id);
      const k = normalizeNameKey(r.recipeName);
      if (k) dbNameKeys.add(k);
    });

    const summary: BulkImportSummary = {
      totalGenerated: drafts.length,
      totalSelected: targets.length,
      savedFirebase: 0,
      indexedPinecone: 0,
      failedImports: 0,
      pendingIndexing: 0,
      duplicateSkipped: 0,
      results: [],
    };

    for (let idx = 0; idx < targets.length; idx++) {
      const item = targets[idx];
      const nameKey = normalizeNameKey(item.recipeName);
      setImportProgressText(
        `Processing ${idx + 1} of ${targets.length}: "${item.recipeName}"...`
      );

      if (!nameKey || dbNameKeys.has(nameKey)) {
        summary.duplicateSkipped += 1;
        summary.failedImports += 1;
        const msg = 'Duplicate recipe name already exists in Firestore (skipped to avoid overwriting).';
        summary.results.push({
          tempId: item.tempId,
          recipeName: item.recipeName,
          status: 'duplicate_skipped',
          detail: msg,
        });
        setDrafts((prev) =>
          prev.map((d) =>
            d.tempId === item.tempId
              ? { ...d, importState: 'duplicate_skipped', importMessage: msg }
              : d
          )
        );
        continue;
      }

      setDrafts((prev) =>
        prev.map((d) =>
          d.tempId === item.tempId
            ? { ...d, importState: 'importing', importMessage: 'Saving to Firestore...' }
            : d
        )
      );

      const payload: RecipeFormInput = {
        recipeName: item.recipeName,
        category: item.category || 'General',
        variety: item.variety,
        description: item.description,
        ingredients: item.ingredients,
        prepTime: item.prepTime,
        cookTime: item.cookTime,
        servings: item.servings,
        instructions: item.instructions,
        cookingTips: item.cookingTips,
        published: item.approved,
        imageUrl: '',
        isTrending: false,
        trendingOrder: 0,
      };

      let createdId = '';
      try {
        const created = await createRecipeDoc(payload, dbIds);
        createdId = created.id;
        dbIds.add(createdId);
        dbNameKeys.add(nameKey);
        summary.savedFirebase += 1;
      } catch (dbErr) {
        const msg = parseErrorMessage(dbErr, 'Firestore save failed.');
        summary.failedImports += 1;
        summary.results.push({
          tempId: item.tempId,
          recipeName: item.recipeName,
          status: 'failed_db',
          detail: msg,
        });
        setDrafts((prev) =>
          prev.map((d) =>
            d.tempId === item.tempId
              ? { ...d, importState: 'failed_db', importMessage: msg }
              : d
          )
        );
        continue;
      }

      // Drafts (not approved for publish yet) stay saved in Firestore without Pinecone indexing
      if (!item.approved) {
        const msg = 'Saved in Firestore as unpublished draft (not indexed in Pinecone).';
        summary.pendingIndexing += 1;
        summary.results.push({
          tempId: item.tempId,
          recipeName: item.recipeName,
          recipeId: createdId,
          status: 'saved_draft',
          detail: msg,
        });
        setDrafts((prev) =>
          prev.map((d) =>
            d.tempId === item.tempId
              ? {
                  ...d,
                  importState: 'saved_draft',
                  savedRecipeId: createdId,
                  importMessage: msg,
                  selected: false,
                }
              : d
          )
        );
        continue;
      }

      // Approved recipe: index in Pinecone via Documents API
      try {
        const syncRes = await syncRecipeToPinecone(createdId);
        if (syncRes.indexingStatus === 'indexed') {
          summary.indexedPinecone += 1;
          const msg = 'Published in Firestore and indexed in Pinecone.';
          summary.results.push({
            tempId: item.tempId,
            recipeName: item.recipeName,
            recipeId: createdId,
            status: 'indexed',
            detail: msg,
          });
          setDrafts((prev) =>
            prev.map((d) =>
              d.tempId === item.tempId
                ? {
                    ...d,
                    importState: 'indexed',
                    savedRecipeId: createdId,
                    importMessage: msg,
                    selected: false,
                  }
                : d
            )
          );
        } else {
          summary.pendingIndexing += 1;
          const msg =
            syncRes.indexingError ||
            `Saved & published in Firestore, but Pinecone indexing status is "${syncRes.indexingStatus}".`;
          summary.results.push({
            tempId: item.tempId,
            recipeName: item.recipeName,
            recipeId: createdId,
            status: 'pending_index',
            detail: msg,
          });
          setDrafts((prev) =>
            prev.map((d) =>
              d.tempId === item.tempId
                ? {
                    ...d,
                    importState: 'pending_index',
                    savedRecipeId: createdId,
                    importMessage: msg,
                  }
                : d
            )
          );
        }
      } catch (syncErr) {
        summary.pendingIndexing += 1;
        const msg = parseErrorMessage(
          syncErr,
          'Saved in Firestore, but Pinecone indexing failed. Retry below.'
        );
        summary.results.push({
          tempId: item.tempId,
          recipeName: item.recipeName,
          recipeId: createdId,
          status: 'pending_index',
          detail: msg,
        });
        setDrafts((prev) =>
          prev.map((d) =>
            d.tempId === item.tempId
              ? {
                  ...d,
                  importState: 'pending_index',
                  savedRecipeId: createdId,
                  importMessage: msg,
                }
              : d
          )
        );
      }
    }

    setImportSummary(summary);
    setImportProgressText('');
    setImporting(false);
    await onImportComplete();

    if (summary.savedFirebase > 0 && summary.failedImports === 0 && summary.pendingIndexing === 0) {
      onNotify(
        `Imported ${summary.savedFirebase} recipes to Firestore and indexed ${summary.indexedPinecone} in Pinecone.`,
        'success'
      );
    } else {
      onNotify(
        `Import finished: ${summary.savedFirebase} saved in Firebase, ${summary.indexedPinecone} indexed in Pinecone, ${summary.pendingIndexing} pending indexing, ${summary.failedImports} failed/skipped.`,
        summary.failedImports > 0 ? 'info' : 'success'
      );
    }
  };

  const handleRetrySingleIndex = async (recipeId: string, tempId: string) => {
    setRetryingId(recipeId);
    try {
      const syncRes = await syncRecipeToPinecone(recipeId);
      const ok = syncRes.indexingStatus === 'indexed';
      const detail = ok
        ? 'Indexed in Pinecone successfully.'
        : syncRes.indexingError || `Pinecone status: ${syncRes.indexingStatus}`;

      setDrafts((prev) =>
        prev.map((d) =>
          d.tempId === tempId
            ? {
                ...d,
                importState: ok ? 'indexed' : 'pending_index',
                importMessage: detail,
                selected: ok ? false : d.selected,
              }
            : d
        )
      );

      setImportSummary((prev) => {
        if (!prev) return prev;
        const nextResults = prev.results.map((r) =>
          r.recipeId === recipeId
            ? {
                ...r,
                status: ok ? ('indexed' as const) : ('pending_index' as const),
                detail,
              }
            : r
        );
        return {
          ...prev,
          indexedPinecone: nextResults.filter((r) => r.status === 'indexed').length,
          pendingIndexing: nextResults.filter(
            (r) => r.status === 'pending_index' || r.status === 'saved_draft'
          ).length,
          results: nextResults,
        };
      });

      onNotify(ok ? 'Pinecone indexing succeeded.' : detail, ok ? 'success' : 'error');
      await onImportComplete();
    } catch (err) {
      onNotify(parseErrorMessage(err, 'Retry failed.'), 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryAllFailedIndexing = async () => {
    if (!importSummary) return;
    const retryTargets = importSummary.results.filter(
      (r) => r.status === 'pending_index' && r.recipeId
    );
    if (retryTargets.length === 0) return;

    setRetryingAllFailed(true);
    let newlyIndexed = 0;

    for (const item of retryTargets) {
      try {
        const syncRes = await syncRecipeToPinecone(item.recipeId!);
        const ok = syncRes.indexingStatus === 'indexed';
        if (ok) newlyIndexed += 1;
        const detail = ok
          ? 'Indexed in Pinecone successfully.'
          : syncRes.indexingError || `Pinecone status: ${syncRes.indexingStatus}`;

        setDrafts((prev) =>
          prev.map((d) =>
            d.tempId === item.tempId
              ? {
                  ...d,
                  importState: ok ? 'indexed' : 'pending_index',
                  importMessage: detail,
                  selected: ok ? false : d.selected,
                }
              : d
          )
        );
        setImportSummary((prev) => {
          if (!prev) return prev;
          const nextResults = prev.results.map((r) =>
            r.recipeId === item.recipeId
              ? {
                  ...r,
                  status: ok ? ('indexed' as const) : ('pending_index' as const),
                  detail,
                }
              : r
          );
          return {
            ...prev,
            indexedPinecone: nextResults.filter((r) => r.status === 'indexed').length,
            pendingIndexing: nextResults.filter(
              (r) => r.status === 'pending_index' || r.status === 'saved_draft'
            ).length,
            results: nextResults,
          };
        });
      } catch {
        // Keep item in pending_index for further retry
      }
    }

    setRetryingAllFailed(false);
    await onImportComplete();
    onNotify(
      `Retried ${retryTargets.length} job(s): ${newlyIndexed} newly indexed in Pinecone.`,
      newlyIndexed > 0 ? 'success' : 'info'
    );
  };

  const progressPct =
    progressInfo.targetCount > 0
      ? Math.min(100, Math.round((progressInfo.generatedCount / progressInfo.targetCount) * 100))
      : 0;

  const failedIndexResults =
    importSummary?.results.filter((r) => r.status === 'pending_index' && r.recipeId) || [];

  return (
    <div className="space-y-6">
      {/* Generator Configuration Form */}
      <form
        onSubmit={handleGenerate}
        className="p-5 sm:p-6 rounded-2xl border border-stone-200 dark:border-stone-800 bg-[#F7F7F5] dark:bg-[#1A1A18] space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-xl font-semibold text-stone-900 dark:text-stone-100">
              AI Recipe Generator
            </h2>
            <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5 leading-relaxed">
              Draft structured recipes using Gemini for admin review. Generated recipes stay in preview until you approve and import them into Firestore and Pinecone.
            </p>
          </div>
          {!pineconeConfigured && (
            <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 px-3 py-1.5 rounded-xl shrink-0">
              Pinecone key unset — recipes can save to Firestore and sync once configured.
            </div>
          )}
        </div>

        {genError && (
          <div className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{genError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Category Selector */}
          <div className="md:col-span-5 space-y-2">
            <label
              htmlFor="gen-category-select"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300"
            >
              Recipe Category
            </label>
            <select
              id="gen-category-select"
              value={selectedCategory}
              disabled={generating || importing}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            >
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              <option value="__custom__">Custom Category...</option>
            </select>
            {selectedCategory === '__custom__' && (
              <input
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                maxLength={60}
                disabled={generating || importing}
                placeholder="Enter custom category (e.g., Monsoon Snacks)"
                className="w-full min-h-[40px] px-3.5 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            )}
          </div>

          {/* Number of Recipes Selector: 10, 20, 50 */}
          <div className="md:col-span-3 space-y-2">
            <span className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Number of Recipes
            </span>
            <div
              role="group"
              aria-label="Number of recipes"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-900 border border-stone-200 dark:border-stone-800"
            >
              {COUNT_OPTIONS.map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={generating || importing}
                  onClick={() => setRecipeCount(num)}
                  className={`min-h-[34px] text-xs font-semibold rounded-lg transition-colors tabular-nums cursor-pointer disabled:opacity-50 ${
                    recipeCount === num
                      ? 'bg-white dark:bg-stone-800 text-orange-600 dark:text-orange-400 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          {/* Detail Level Selector: Basic, Detailed, Very Detailed */}
          <div className="md:col-span-4 space-y-2">
            <span className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Recipe Detail Level
            </span>
            <div
              role="group"
              aria-label="Recipe detail level"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-900 border border-stone-200 dark:border-stone-800"
            >
              {DETAIL_LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  disabled={generating || importing}
                  onClick={() => setDetailLevel(lvl)}
                  className={`min-h-[34px] px-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer disabled:opacity-50 ${
                    detailLevel === lvl
                      ? 'bg-white dark:bg-stone-800 text-orange-600 dark:text-orange-400 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Optional Custom Instructions */}
        <div>
          <label
            htmlFor="gen-custom-instructions"
            className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
          >
            Optional Custom Instructions{' '}
            <span className="font-normal text-stone-400">(diet, regional focus, spice style, prep constraints)</span>
          </label>
          <textarea
            id="gen-custom-instructions"
            rows={2}
            maxLength={1000}
            disabled={generating || importing}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder="e.g., Focus on vegetarian quick home-style recipes under 30 minutes with clear metric and cup measurements..."
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
            Checks against <strong className="font-semibold text-stone-700 dark:text-stone-200">{existingRecipes.length}</strong> existing Firestore recipes to prevent duplicates.
          </p>
          <div className="flex items-center gap-2">
            {generating && (
              <button
                type="button"
                onClick={handleStopGeneration}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Stop
              </button>
            )}
            <button
              type="submit"
              disabled={generating || importing}
              className="inline-flex items-center gap-2 min-h-[40px] px-5 py-2 text-sm font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4" />
              )}
              {generating ? 'Generating Recipes...' : 'Generate Recipes'}
            </button>
          </div>
        </div>

        {/* Generation Progress Indicator */}
        {generating && (
          <div className="pt-2 space-y-2 border-t border-stone-200/80 dark:border-stone-800/80">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-stone-700 dark:text-stone-300">
                {progressInfo.message || 'Drafting recipes with Gemini...'}
              </span>
              <span className="font-mono tabular-nums text-stone-600 dark:text-stone-400">
                {progressInfo.generatedCount} / {progressInfo.targetCount} ({progressPct}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
              <div
                className="h-full bg-orange-600 transition-all duration-300"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
          </div>
        )}
      </form>

      {/* Import Status Summary */}
      {importSummary && (
        <section className="p-5 sm:p-6 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-editorial text-lg font-semibold text-stone-900 dark:text-stone-100">
                Import Status Summary
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Live database and Pinecone indexing results for this import batch.
              </p>
            </div>
            {failedIndexResults.length > 0 && (
              <button
                type="button"
                disabled={retryingAllFailed || importing}
                onClick={() => void handleRetryAllFailedIndexing()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-xl border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/50 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {retryingAllFailed ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Retry Failed Indexing ({failedIndexResults.length})
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Generated', value: importSummary.totalGenerated, cls: 'text-stone-900 dark:text-stone-100' },
              { label: 'Total Selected', value: importSummary.totalSelected, cls: 'text-stone-900 dark:text-stone-100' },
              { label: 'Saved in Firebase', value: importSummary.savedFirebase, cls: 'text-emerald-700 dark:text-emerald-400' },
              { label: 'Indexed in Pinecone', value: importSummary.indexedPinecone, cls: 'text-emerald-700 dark:text-emerald-400' },
              { label: 'Pending Indexing', value: importSummary.pendingIndexing, cls: importSummary.pendingIndexing > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-stone-500 dark:text-stone-400' },
              { label: 'Failed Imports', value: importSummary.failedImports, cls: importSummary.failedImports > 0 ? 'text-red-600 dark:text-red-400' : 'text-stone-500 dark:text-stone-400' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800"
              >
                <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">{kpi.label}</p>
                <p className={`text-xl font-semibold tabular-nums mt-1 ${kpi.cls}`}>{kpi.value}</p>
              </div>
            ))}
          </div>

          {importSummary.results.length > 0 && (
            <div className="divide-y divide-stone-200/70 dark:divide-stone-800/70 border border-stone-200/80 dark:border-stone-800 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
              {importSummary.results.map((row) => (
                <div
                  key={`${row.tempId}-${row.recipeId || 'none'}`}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-white dark:bg-[#1A1A18]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-stone-900 dark:text-stone-100">
                      {row.recipeName}
                    </span>
                    <span className="mx-2 text-stone-300 dark:text-stone-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-stone-600 dark:text-stone-400">{row.detail}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {row.status === 'indexed' && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Indexed
                      </span>
                    )}
                    {row.status === 'saved_draft' && (
                      <span className="inline-flex items-center gap-1 text-stone-600 dark:text-stone-400 font-medium">
                        <Database className="w-3.5 h-3.5" />
                        Saved as Draft
                      </span>
                    )}
                    {row.status === 'pending_index' && (
                      <>
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          Index Pending
                        </span>
                        {row.recipeId && (
                          <button
                            type="button"
                            disabled={retryingId === row.recipeId}
                            onClick={() => void handleRetrySingleIndex(row.recipeId!, row.tempId)}
                            className="px-2 py-1 text-[11px] font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:border-orange-500 text-stone-700 dark:text-stone-200 cursor-pointer disabled:opacity-50"
                          >
                            {retryingId === row.recipeId ? 'Retrying...' : 'Retry'}
                          </button>
                        )}
                      </>
                    )}
                    {(row.status === 'failed_db' || row.status === 'duplicate_skipped') && (
                      <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                        <AlertCircle className="w-3.5 h-3.5" />
                        {row.status === 'duplicate_skipped' ? 'Duplicate Skipped' : 'DB Failed'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Generated Recipe Preview & Review Toolbar */}
      {drafts.length > 0 ? (
        <section className="space-y-4">
          <div className="p-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  Generated Recipe Preview
                </h3>
                <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                  {drafts.length} generated · {selectedDrafts.length} selected · {approvedSelectedCount} approved for publish
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Review, edit, or delete drafts below. Only recipes marked <strong className="font-semibold text-stone-700 dark:text-stone-200">Approved</strong> will be published and indexed in Pinecone; unapproved selected recipes save as drafts.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={generating || importing}
                onClick={selectAll}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Select All
              </button>
              <button
                type="button"
                disabled={generating || importing}
                onClick={deselectAll}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                Deselect All
              </button>
              <button
                type="button"
                disabled={generating || importing || selectedDrafts.length === 0}
                onClick={() => approveSelected(true)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <SquareCheckBig className="w-3.5 h-3.5" />
                Approve Selected
              </button>
              <button
                type="button"
                disabled={generating || importing || selectedDrafts.length === 0}
                onClick={() => approveSelected(false)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                Mark as Draft
              </button>
              <button
                type="button"
                disabled={generating || importing || selectedDrafts.length === 0}
                onClick={() => void handleImportSelected()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-xl bg-orange-600 hover:bg-orange-700 text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="w-3.5 h-3.5" />
                )}
                {importing
                  ? 'Importing...'
                  : `Import Selected Recipes (${selectedDrafts.length})`}
              </button>
            </div>
          </div>

          {importing && importProgressText && (
            <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-xs font-medium text-orange-900 dark:text-orange-200">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{importProgressText}</span>
            </div>
          )}

          {/* Preview Cards List */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {drafts.map((draft) => {
              const isExpanded = Boolean(expandedIds[draft.tempId]);
              const isDup = existingNameKeys.has(normalizeNameKey(draft.recipeName));

              return (
                <article
                  key={draft.tempId}
                  className={`p-4 sm:p-5 rounded-2xl border transition-colors bg-white dark:bg-[#1A1A18] space-y-3 ${
                    draft.selected
                      ? 'border-orange-300 dark:border-orange-800/80'
                      : 'border-stone-200 dark:border-stone-800'
                  }`}
                >
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-3">
                    <label className="flex items-start gap-3 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        disabled={importing}
                        onChange={() => toggleSelect(draft.tempId)}
                        aria-label={`Select ${draft.recipeName}`}
                        className="mt-1 w-4 h-4 accent-orange-600 rounded shrink-0 cursor-pointer"
                      />
                      <div className="min-w-0">
                        <h4 className="font-editorial text-base font-semibold text-stone-900 dark:text-stone-100 leading-snug">
                          {draft.recipeName}
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400 mt-1 tabular-nums">
                          <span className="font-medium text-stone-700 dark:text-stone-300">
                            {draft.category}
                          </span>
                          {draft.variety && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{draft.variety}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>Prep: {draft.prepTime || '—'}</span>
                          <span aria-hidden="true">·</span>
                          <span>Cook: {draft.cookTime || '—'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{draft.servings || '—'}</span>
                        </div>
                      </div>
                    </label>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => openEditModal(draft)}
                        aria-label={`Edit ${draft.recipeName}`}
                        title="Edit generated recipe"
                        className="p-2 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => removeDraft(draft.tempId)}
                        aria-label={`Delete ${draft.recipeName}`}
                        title="Remove from preview"
                        className="p-2 text-stone-500 hover:text-red-600 dark:text-stone-400 dark:hover:text-red-400 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Description */}
                  <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                    {draft.description}
                  </p>

                  {/* Duplicate or Live Import Status Line */}
                  {isDup && !draft.importState?.match(/indexed|saved_draft/) && (
                    <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                      Notice: A recipe with this name already exists in Firestore and will be skipped to prevent overwriting.
                    </p>
                  )}

                  {draft.importState && draft.importState !== 'idle' && (
                    <p
                      className={`text-xs font-medium ${
                        draft.importState === 'indexed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : draft.importState === 'failed_db' || draft.importState === 'duplicate_skipped'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {draft.importMessage || draft.importState}
                    </p>
                  )}

                  {/* Approval & Expand Footer */}
                  <div className="pt-2.5 border-t border-stone-200/70 dark:border-stone-800/70 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => toggleApproved(draft.tempId)}
                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                        draft.approved
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-600 dark:text-stone-400 hover:border-stone-400'
                      }`}
                    >
                      {draft.approved ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Approved · Publish &amp; Index
                        </>
                      ) : (
                        <>
                          <Clock className="w-3.5 h-3.5" />
                          Pending Approval · Saves as Draft
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [draft.tempId]: !prev[draft.tempId],
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 dark:text-stone-300 hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer tabular-nums"
                    >
                      {draft.ingredients.length} ing · {draft.instructions.length} steps ·{' '}
                      {draft.cookingTips.length} tips
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Expanded Details */}
                  {isExpanded && (
                    <div className="pt-3 border-t border-stone-200/70 dark:border-stone-800/70 space-y-3 text-xs">
                      <div>
                        <p className="font-semibold text-stone-800 dark:text-stone-200 mb-1">
                          Ingredients
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5 text-stone-600 dark:text-stone-400">
                          {draft.ingredients.map((ing, i) => (
                            <li key={i}>{ing}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="font-semibold text-stone-800 dark:text-stone-200 mb-1">
                          Step-by-Step Instructions
                        </p>
                        <ol className="list-decimal pl-4 space-y-1 text-stone-600 dark:text-stone-400">
                          {draft.instructions.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>
                      {draft.cookingTips.length > 0 && (
                        <div>
                          <p className="font-semibold text-stone-800 dark:text-stone-200 mb-1">
                            Additional Cooking Tips
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5 text-stone-600 dark:text-stone-400">
                            {draft.cookingTips.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        !generating && (
          <div className="py-14 px-6 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-2xl">
            <Wand2 className="w-8 h-8 text-stone-400 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
              No generated recipes in preview yet
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-md mx-auto leading-relaxed">
              Choose a category, count (10, 20, or 50), and detail level above, then click <strong className="font-semibold text-stone-700 dark:text-stone-300">Generate Recipes</strong> to review drafts before saving to Firestore and indexing in Pinecone.
            </p>
          </div>
        )
      )}

      {/* Edit Generated Draft Modal */}
      {editingDraft && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[2px]"
          onClick={() => setEditingDraft(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-draft-title"
        >
          <div
            className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 px-6 py-4 border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] flex items-center justify-between">
              <h2
                id="edit-draft-title"
                className="font-editorial text-xl font-semibold text-stone-900 dark:text-stone-100"
              >
                Edit Generated Recipe Draft
              </h2>
              <button
                type="button"
                onClick={() => setEditingDraft(null)}
                aria-label="Close draft editor"
                className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={saveEditDraft} className="p-6 space-y-4">
              {editError && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Recipe Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Category *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Variety
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={editVariety}
                    onChange={(e) => setEditVariety(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Prep Time
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={editPrep}
                    onChange={(e) => setEditPrep(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Cook Time
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={editCook}
                    onChange={(e) => setEditCook(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Servings
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={editServings}
                    onChange={(e) => setEditServings(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Ingredients * <span className="font-normal text-stone-400">(one per line)</span>
                </label>
                <textarea
                  rows={4}
                  required
                  value={editIngredients}
                  onChange={(e) => setEditIngredients(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Step-by-Step Cooking Instructions *{' '}
                  <span className="font-normal text-stone-400">(one step per line)</span>
                </label>
                <textarea
                  rows={5}
                  required
                  value={editInstructions}
                  onChange={(e) => setEditInstructions(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Additional Cooking Tips{' '}
                  <span className="font-normal text-stone-400">(one per line)</span>
                </label>
                <textarea
                  rows={3}
                  value={editTips}
                  onChange={(e) => setEditTips(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-stone-900 border border-stone-200 dark:border-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editApproved}
                  onChange={(e) => setEditApproved(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-orange-600 rounded"
                />
                <span className="text-xs leading-relaxed">
                  <strong className="font-semibold text-stone-900 dark:text-stone-100 block">
                    Approve to publish &amp; index in Pinecone on import
                  </strong>
                  <span className="text-stone-500 dark:text-stone-400">
                    Leave unchecked to import as an unpublished draft in Firestore.
                  </span>
                </span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setEditingDraft(null)}
                  className="px-4 py-2 text-sm font-medium rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white cursor-pointer"
                >
                  Save Draft Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
