import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChefHat,
  Clock,
  Database,
  Eye,
  EyeOff,
  FolderKanban,
  ImagePlus,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  addAdminDoc,
  createCategoryDoc,
  createRecipeDoc,
  deleteCategoryDoc,
  deleteRecipeDoc,
  deleteRecipeFromPinecone,
  fetchAdminStatus,
  listAdminsDoc,
  listAllRecipesAdmin,
  listCategoriesPublic,
  reindexAllRecipesInPinecone,
  removeAdminDoc,
  syncRecipeToPinecone,
  toggleRecipePublishedDoc,
  updateCategoryDoc,
  updateRecipeDoc,
} from '../lib/adminStorage';
import type {
  AdminUser,
  IndexingStatus,
  KnowledgeRecipe,
  PineconeSystemStatus,
  RecipeCategory,
  RecipeFormInput,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { AiRecipeGeneratorPanel } from './AiRecipeGeneratorPanel';

interface AdminDashboardProps {
  isSignedIn: boolean;
  emailVerified: boolean;
  userEmail: string;
  userUid: string;
  isAdmin: boolean;
  roleChecking: boolean;
  initialTab?: 'recipes' | 'generator' | 'categories' | 'admins';
  onTabChange?: (tab: 'recipes' | 'generator' | 'categories' | 'admins') => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
}

type AdminTab = 'recipes' | 'generator' | 'categories' | 'admins';

const BOOTSTRAPPED_ADMIN_EMAILS = [
  'baleshmelavanki49@gmail.com',
  'baleshm28@gmail.com',
];

const EMPTY_RECIPE_FORM: RecipeFormInput = {
  recipeName: '',
  category: '',
  variety: '',
  description: '',
  ingredients: [],
  prepTime: '',
  cookTime: '',
  servings: '',
  instructions: [],
  cookingTips: [],
  published: true,
  imageUrl: '',
  isTrending: false,
  trendingOrder: 0,
};

function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxDim = 720;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas image compression is unavailable in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        if (dataUrl.length > 145000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.56);
        }
        if (dataUrl.length > 155000) {
          reject(new Error('Image is still too large after compression. Choose a smaller photo or use an HTTPS URL.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function formatDateTime(ms: number): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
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

function IndexingStatusBadge({ status, error }: { status: IndexingStatus; error?: string }) {
  const config: Record<IndexingStatus, { label: string; className: string; icon: typeof CheckCircle2 }> = {
    indexed: {
      label: 'Indexed',
      className: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60',
      icon: CheckCircle2,
    },
    pending: {
      label: 'Pending',
      className: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/60',
      icon: Clock,
    },
    removed: {
      label: 'Not Indexed',
      className: 'bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-stone-700',
      icon: EyeOff,
    },
    error: {
      label: 'Sync Error',
      className: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900/60',
      icon: AlertCircle,
    },
    not_configured: {
      label: 'Pinecone Unset',
      className: 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-900/60',
      icon: Database,
    },
  };

  const info = config[status] || config.pending;
  const Icon = info.icon;

  return (
    <span
      title={error || info.label}
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border whitespace-nowrap ${info.className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      {info.label}
    </span>
  );
}

export function AdminDashboard({
  isSignedIn,
  emailVerified,
  userEmail,
  userUid,
  isAdmin,
  roleChecking,
  initialTab = 'recipes',
  onTabChange,
  onOpenAuth,
  onSignOut,
  onNotify,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleSelectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };
  const [reindexingAll, setReindexingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [recipes, setRecipes] = useState<KnowledgeRecipe[]>([]);
  const [categories, setCategories] = useState<RecipeCategory[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [pineconeStatus, setPineconeStatus] = useState<PineconeSystemStatus | null>(null);
  const [loadError, setLoadError] = useState('');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'unpublished'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [indexFilter, setIndexFilter] = useState<'all' | IndexingStatus>('all');

  // Recipe Modal Form
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [savingRecipe, setSavingRecipe] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [variety, setVariety] = useState('');
  const [description, setDescription] = useState('');
  const [ingredientsText, setIngredientsText] = useState('');
  const [prepTime, setPrepTime] = useState('');
  const [cookTime, setCookTime] = useState('');
  const [servings, setServings] = useState('');
  const [instructionsText, setInstructionsText] = useState('');
  const [tipsText, setTipsText] = useState('');
  const [published, setPublished] = useState(true);
  const [imageUrl, setImageUrl] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [preservedTrending, setPreservedTrending] = useState<{ isTrending: boolean; trendingOrder: number }>({
    isTrending: false,
    trendingOrder: 0,
  });
  const [formError, setFormError] = useState('');

  // Category Form
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catVarietiesText, setCatVarietiesText] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);

  // Admin Form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [savingAdmin, setSavingAdmin] = useState(false);

  // Confirm Dialog
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    action: () => void;
  }>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Delete',
    action: () => {},
  });

  const loadDashboardData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setLoadError('');
    try {
      const [recList, catList, admList, sysStatus] = await Promise.all([
        listAllRecipesAdmin(),
        listCategoriesPublic(),
        listAdminsDoc(),
        fetchAdminStatus(),
      ]);
      setRecipes(recList);
      setCategories(catList);
      setAdmins(admList);
      setPineconeStatus(sysStatus.pinecone);
    } catch (err) {
      const msg = parseErrorMessage(err, 'Could not load admin dashboard data.');
      setLoadError(msg);
      onNotify(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, onNotify]);

  useEffect(() => {
    if (isAdmin && !roleChecking) {
      void loadDashboardData();
    }
  }, [isAdmin, roleChecking, loadDashboardData]);

  // Derived KPI stats
  const stats = useMemo(() => {
    const total = recipes.length;
    const publishedCount = recipes.filter((r) => r.published).length;
    const unpublishedCount = total - publishedCount;
    const indexedCount = recipes.filter((r) => r.published && r.indexingStatus === 'indexed').length;
    const attentionCount = recipes.filter(
      (r) =>
        r.published &&
        (r.indexingStatus === 'error' ||
          r.indexingStatus === 'pending' ||
          r.indexingStatus === 'not_configured')
    ).length;
    return {
      total,
      publishedCount,
      unpublishedCount,
      categoriesCount: categories.length,
      indexedCount,
      attentionCount,
    };
  }, [recipes, categories]);

  const availableCategoryNames = useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => set.add(c.name));
    recipes.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [categories, recipes]);

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recipes.filter((r) => {
      if (statusFilter === 'published' && !r.published) return false;
      if (statusFilter === 'unpublished' && r.published) return false;
      if (categoryFilter !== 'all' && r.category.toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      if (indexFilter !== 'all' && r.indexingStatus !== indexFilter) return false;
      if (q) {
        const hay = `${r.recipeName} ${r.category} ${r.variety} ${r.description} ${r.ingredients.join(' ')}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [recipes, searchQuery, statusFilter, categoryFilter, indexFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    indexFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setCategoryFilter('all');
    setIndexFilter('all');
  };

  const openAddRecipeModal = () => {
    setEditingRecipeId(null);
    setRecipeName(EMPTY_RECIPE_FORM.recipeName);
    setCategoryInput(categories[0]?.name || '');
    setVariety('');
    setDescription('');
    setIngredientsText('');
    setPrepTime('');
    setCookTime('');
    setServings('');
    setInstructionsText('');
    setTipsText('');
    setPublished(true);
    setImageUrl('');
    setPreservedTrending({ isTrending: false, trendingOrder: 0 });
    setFormError('');
    setRecipeModalOpen(true);
  };

  const openEditRecipeModal = (r: KnowledgeRecipe) => {
    setEditingRecipeId(r.id);
    setRecipeName(r.recipeName);
    setCategoryInput(r.category);
    setVariety(r.variety);
    setDescription(r.description);
    setIngredientsText(r.ingredients.join('\n'));
    setPrepTime(r.prepTime);
    setCookTime(r.cookTime);
    setServings(r.servings);
    setInstructionsText(r.instructions.join('\n'));
    setTipsText(r.cookingTips.join('\n'));
    setPublished(r.published);
    setImageUrl(r.imageUrl || '');
    setPreservedTrending({
      isTrending: Boolean(r.isTrending),
      trendingOrder: r.trendingOrder ?? 0,
    });
    setFormError('');
    setRecipeModalOpen(true);
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('Please select a valid JPEG, PNG, or WebP image file.');
      return;
    }
    setPhotoBusy(true);
    setFormError('');
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setImageUrl(compressed);
    } catch (err) {
      setFormError(parseErrorMessage(err, 'Could not process the selected photo.'));
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSaveRecipe = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = recipeName.trim();
    const cleanCat = categoryInput.trim();
    const cleanPhoto = imageUrl.trim();
    const ingredients = linesToArray(ingredientsText);
    const instructions = linesToArray(instructionsText);

    if (!cleanName) {
      setFormError('Recipe name is required.');
      return;
    }
    if (!cleanCat) {
      setFormError('Recipe category is required.');
      return;
    }
    if (ingredients.length === 0) {
      setFormError('Add at least one ingredient (one per line).');
      return;
    }
    if (instructions.length === 0) {
      setFormError('Add at least one cooking instruction step (one per line).');
      return;
    }
    if (
      cleanPhoto &&
      !cleanPhoto.startsWith('https://') &&
      !cleanPhoto.startsWith('data:image/')
    ) {
      setFormError('Recipe photo must be an uploaded image or a valid https:// image URL.');
      return;
    }
    if (cleanPhoto.length > 160000) {
      setFormError('Recipe photo is too large. Upload a smaller image or use an https:// URL.');
      return;
    }

    const payload: RecipeFormInput = {
      recipeName: cleanName,
      category: cleanCat,
      variety: variety.trim(),
      description: description.trim(),
      ingredients,
      prepTime: prepTime.trim(),
      cookTime: cookTime.trim(),
      servings: servings.trim(),
      instructions,
      cookingTips: linesToArray(tipsText),
      published,
      imageUrl: cleanPhoto,
      isTrending: preservedTrending.isTrending,
      trendingOrder: preservedTrending.trendingOrder,
    };

    setSavingRecipe(true);
    setFormError('');
    try {
      let targetId = editingRecipeId;
      if (editingRecipeId) {
        await updateRecipeDoc(editingRecipeId, payload);
      } else {
        const created = await createRecipeDoc(payload);
        targetId = created.id;
      }

      setRecipeModalOpen(false);
      onNotify(
        editingRecipeId ? `Updated "${cleanName}" in Firestore.` : `Added "${cleanName}" to Firestore.`,
        'success'
      );

      if (targetId) {
        setSyncingId(targetId);
        try {
          const syncRes = await syncRecipeToPinecone(targetId);
          if (syncRes.indexingStatus === 'indexed') {
            onNotify(`"${cleanName}" indexed in Pinecone.`, 'success');
          } else if (syncRes.indexingStatus === 'removed') {
            onNotify(`"${cleanName}" saved as draft (not indexed in Pinecone).`, 'info');
          } else if (syncRes.indexingStatus === 'not_configured') {
            onNotify(
              'Saved to Firestore. Configure PINECONE_API_KEY in Secrets to enable vector indexing.',
              'info'
            );
          } else if (syncRes.indexingError) {
            onNotify(`Pinecone sync issue: ${syncRes.indexingError}`, 'error');
          }
        } catch (syncErr) {
          onNotify(parseErrorMessage(syncErr, 'Saved in Firestore, but Pinecone sync failed.'), 'error');
        } finally {
          setSyncingId(null);
        }
      }

      await loadDashboardData();
    } catch (err) {
      setFormError(parseErrorMessage(err, 'Failed to save recipe.'));
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleTogglePublished = async (recipe: KnowledgeRecipe) => {
    const nextPublished = !recipe.published;
    setTogglingId(recipe.id);
    try {
      await toggleRecipePublishedDoc(recipe.id, nextPublished);
      const syncRes = await syncRecipeToPinecone(recipe.id);
      if (nextPublished) {
        if (syncRes.indexingStatus === 'indexed') {
          onNotify(`Published "${recipe.recipeName}" and indexed in Pinecone.`, 'success');
        } else if (syncRes.indexingStatus === 'not_configured') {
          onNotify(`Published "${recipe.recipeName}". Add PINECONE_API_KEY to index vectors.`, 'info');
        } else {
          onNotify(`Published "${recipe.recipeName}" (sync status: ${syncRes.indexingStatus}).`, 'info');
        }
      } else {
        onNotify(`Unpublished "${recipe.recipeName}" and removed from active index.`, 'info');
      }
      await loadDashboardData();
    } catch (err) {
      onNotify(parseErrorMessage(err, 'Could not update publish status.'), 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleRetrySync = async (recipe: KnowledgeRecipe) => {
    setSyncingId(recipe.id);
    try {
      const res = await syncRecipeToPinecone(recipe.id);
      if (res.indexingStatus === 'indexed') {
        onNotify(`"${recipe.recipeName}" synced to Pinecone.`, 'success');
      } else if (res.indexingStatus === 'not_configured') {
        onNotify('PINECONE_API_KEY is not configured in Settings > Secrets.', 'info');
      } else if (res.indexingStatus === 'removed') {
        onNotify(`"${recipe.recipeName}" confirmed removed from Pinecone.`, 'info');
      } else {
        onNotify(res.indexingError || 'Pinecone sync reported an error.', 'error');
      }
      await loadDashboardData();
    } catch (err) {
      onNotify(parseErrorMessage(err, 'Pinecone retry failed.'), 'error');
    } finally {
      setSyncingId(null);
    }
  };

  const handleReindexAll = async () => {
    setReindexingAll(true);
    try {
      const res = await reindexAllRecipesInPinecone();
      if (res.error) {
        onNotify(res.error, 'info');
      } else {
        onNotify(
          `Reindex complete: ${res.indexed} indexed, ${res.removed} removed, ${res.failed} failed.`,
          res.failed > 0 ? 'info' : 'success'
        );
      }
      await loadDashboardData();
    } catch (err) {
      onNotify(parseErrorMessage(err, 'Reindex all failed.'), 'error');
    } finally {
      setReindexingAll(false);
    }
  };

  const requestDeleteRecipe = (recipe: KnowledgeRecipe) => {
    setConfirmState({
      open: true,
      title: `Delete "${recipe.recipeName}"?`,
      description:
        'This permanently deletes the recipe from Firestore and removes its vector from Pinecone. Recipe AI will no longer answer questions about it.',
      confirmLabel: 'Delete Recipe',
      action: () => {
        setConfirmState((s) => ({ ...s, open: false }));
        void (async () => {
          try {
            await deleteRecipeDoc(recipe.id);
            await deleteRecipeFromPinecone(recipe.id).catch(() => {});
            onNotify(`Deleted "${recipe.recipeName}".`, 'success');
            await loadDashboardData();
          } catch (err) {
            onNotify(parseErrorMessage(err, 'Could not delete recipe.'), 'error');
          }
        })();
      },
    });
  };

  const handleSaveCategory = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = catName.trim();
    if (!cleanName) {
      onNotify('Category name is required.', 'error');
      return;
    }
    const varieties = catVarietiesText
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);

    setSavingCategory(true);
    try {
      if (editingCategoryId) {
        await updateCategoryDoc(editingCategoryId, {
          name: cleanName,
          description: catDesc.trim(),
          varieties,
        });
        onNotify(`Updated category "${cleanName}".`, 'success');
      } else {
        await createCategoryDoc({
          name: cleanName,
          description: catDesc.trim(),
          varieties,
        });
        onNotify(`Added category "${cleanName}".`, 'success');
      }
      setEditingCategoryId(null);
      setCatName('');
      setCatDesc('');
      setCatVarietiesText('');
      await loadDashboardData();
    } catch (err) {
      onNotify(parseErrorMessage(err, 'Failed to save category.'), 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  const requestDeleteCategory = (cat: RecipeCategory) => {
    setConfirmState({
      open: true,
      title: `Delete category "${cat.name}"?`,
      description: 'Recipes using this category will keep their text label, but the category entry will be removed.',
      confirmLabel: 'Delete Category',
      action: () => {
        setConfirmState((s) => ({ ...s, open: false }));
        void (async () => {
          try {
            await deleteCategoryDoc(cat.id);
            onNotify(`Deleted category "${cat.name}".`, 'success');
            await loadDashboardData();
          } catch (err) {
            onNotify(parseErrorMessage(err, 'Failed to delete category.'), 'error');
          }
        })();
      },
    });
  };

  const handleAddAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!newAdminUid.trim() || !newAdminEmail.trim() || !newAdminName.trim()) {
      onNotify('UID, email, and display name are all required.', 'error');
      return;
    }
    setSavingAdmin(true);
    try {
      await addAdminDoc({
        uid: newAdminUid.trim(),
        email: newAdminEmail.trim(),
        displayName: newAdminName.trim(),
      });
      setNewAdminUid('');
      setNewAdminEmail('');
      setNewAdminName('');
      onNotify('Admin role granted successfully.', 'success');
      await loadDashboardData();
    } catch (err) {
      onNotify(parseErrorMessage(err, 'Failed to add admin user.'), 'error');
    } finally {
      setSavingAdmin(false);
    }
  };

  const requestRemoveAdmin = (admin: AdminUser) => {
    setConfirmState({
      open: true,
      title: `Remove admin "${admin.displayName}"?`,
      description: `${admin.email} will immediately revert to standard USER permissions.`,
      confirmLabel: 'Remove Admin',
      action: () => {
        setConfirmState((s) => ({ ...s, open: false }));
        void (async () => {
          try {
            await removeAdminDoc(admin.uid);
            onNotify(`Removed admin access for ${admin.email}.`, 'success');
            await loadDashboardData();
          } catch (err) {
            onNotify(parseErrorMessage(err, 'Failed to remove admin.'), 'error');
          }
        })();
      },
    });
  };

  // --- Gate 1: Role check loading ---
  if (roleChecking) {
    return (
      <div className="max-w-xl mx-auto px-6 py-24 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-orange-600 mx-auto mb-3" />
        <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
          Verifying administrator permissions...
        </p>
      </div>
    );
  }

  // --- Gate 2: Not signed in ---
  if (!isSignedIn) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="w-12 h-12 rounded-2xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 flex items-center justify-center mx-auto mb-4 border border-orange-200/80 dark:border-orange-900/50">
          <Shield className="w-6 h-6" />
        </div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100 mb-2">
          Admin Dashboard
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed mb-6">
          Sign in with an authorized administrator account to manage approved recipes, categories, and Pinecone RAG indexing.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          Admin Sign In
        </button>
      </div>
    );
  }

  // --- Gate 3: Signed in but NOT Admin ---
  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-4 border border-red-200 dark:border-red-900/50">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100 mb-2">
          Access Restricted
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed mb-3">
          Your account <span className="font-medium text-stone-900 dark:text-stone-200">{userEmail}</span> currently has standard <strong className="font-semibold">USER</strong> permissions and cannot manage the recipe knowledge base.
        </p>
        {!emailVerified && (
          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-4 py-2.5 mb-5">
            Your email address is not yet verified. Admin access requires a verified email.
          </p>
        )}
        <p className="text-xs font-mono text-stone-500 dark:text-stone-400 mb-6 break-all">
          UID: {userUid}
        </p>
        <div className="flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm font-medium text-stone-800 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-6 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 mb-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Administrator · {userEmail}</span>
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-100 leading-tight">
            Knowledge Base Dashboard
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
            Control every recipe, category, and variety that Recipe AI is allowed to answer from.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleReindexAll()}
            disabled={reindexingAll || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#1A1A18] text-stone-800 dark:text-stone-100 hover:border-orange-500 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {reindexingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Reindex All
          </button>
          <button
            type="button"
            onClick={openAddRecipeModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Recipe
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </div>

      {/* Pinecone Vector Database Status Banner */}
      {pineconeStatus && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border text-xs leading-relaxed ${
            pineconeStatus.configured
              ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200'
              : 'bg-orange-50/80 dark:bg-orange-950/25 border-orange-200 dark:border-orange-900/60 text-orange-950 dark:text-orange-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Database className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {pineconeStatus.configured
                  ? `Pinecone Connected · Index "${pineconeStatus.indexName}"`
                  : `Pinecone Index "${pineconeStatus.indexName}" Not Configured`}
              </p>
              <p className="opacity-90 mt-0.5">
                {pineconeStatus.configured
                  ? `Embeddings: ${pineconeStatus.embeddingModel} (1024 dims, cosine). Published recipes sync automatically.`
                  : `Create a Pinecone index named "${pineconeStatus.indexName}" (dimension 1024, metric cosine) and add PINECONE_API_KEY in Settings > Secrets.`}
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] shrink-0 opacity-80">
            {pineconeStatus.embeddingModel}
          </span>
        </div>
      )}

      {loadError && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* KPI Overview Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Recipes', value: stats.total, accent: 'text-stone-900 dark:text-stone-100' },
          { label: 'Published', value: stats.publishedCount, accent: 'text-emerald-700 dark:text-emerald-400' },
          { label: 'Unpublished', value: stats.unpublishedCount, accent: 'text-stone-600 dark:text-stone-400' },
          { label: 'Categories', value: stats.categoriesCount, accent: 'text-stone-900 dark:text-stone-100' },
          { label: 'Indexed', value: stats.indexedCount, accent: 'text-emerald-700 dark:text-emerald-400' },
          {
            label: 'Sync Attention',
            value: stats.attentionCount,
            accent: stats.attentionCount > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-stone-500 dark:text-stone-400',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="p-4 rounded-2xl bg-[#F7F7F5] dark:bg-[#1A1A18] border border-stone-200/80 dark:border-stone-800"
          >
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">{kpi.label}</p>
            <p className={`text-2xl font-semibold tabular-nums mt-1 ${kpi.accent}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-1 border-b border-stone-200 dark:border-stone-800 overflow-x-auto">
        {[
          { id: 'recipes' as const, label: 'Recipes', icon: Database, count: recipes.length },
          { id: 'generator' as const, label: 'AI Recipe Generator', icon: Wand2 },
          { id: 'categories' as const, label: 'Categories & Varieties', icon: FolderKanban, count: categories.length },
          { id: 'admins' as const, label: 'Admins', icon: Users, count: admins.length + 1 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-orange-600 text-orange-600 dark:text-orange-400'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
              {typeof tab.count === 'number' && (
                <span className="text-xs opacity-70 tabular-nums">{tab.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* --- TAB 1: RECIPES --- */}
      {activeTab === 'recipes' && (
        <div className="space-y-4">
              {/* Search & Filters Toolbar */}
          <div className="p-3.5 rounded-2xl bg-[#F7F7F5] dark:bg-[#1A1A18] border border-stone-200/80 dark:border-stone-800 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
              <div className="relative lg:col-span-5">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search recipes, varieties, or ingredients..."
                  aria-label="Search recipes"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'published' | 'unpublished')}
                aria-label="Filter by publish status"
                className="lg:col-span-2 px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              >
                <option value="all">All Status</option>
                <option value="published">Published</option>
                <option value="unpublished">Drafts</option>
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="lg:col-span-3 px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              >
                <option value="all">All Categories</option>
                {availableCategoryNames.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={indexFilter}
                onChange={(e) => setIndexFilter(e.target.value as 'all' | IndexingStatus)}
                aria-label="Filter by indexing status"
                className="lg:col-span-2 px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              >
                <option value="all">All Index States</option>
                <option value="indexed">Indexed</option>
                <option value="pending">Pending</option>
                <option value="not_configured">Pinecone Unset</option>
                <option value="error">Sync Error</option>
                <option value="removed">Not Indexed</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 px-0.5">
              <span className="tabular-nums">
                Showing <strong className="font-semibold text-stone-800 dark:text-stone-200">{filteredRecipes.length}</strong> of{' '}
                <strong className="font-semibold text-stone-800 dark:text-stone-200">{recipes.length}</strong> recipes
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-16 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-orange-600 mx-auto mb-2" />
              <p className="text-xs text-stone-500 dark:text-stone-400">Loading knowledge base...</p>
            </div>
          ) : filteredRecipes.length === 0 ? (
            <div className="py-16 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-2xl">
              <Database className="w-8 h-8 text-stone-400 mx-auto mb-2.5" />
              <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
                {recipes.length === 0
                  ? 'Your approved recipe knowledge base is empty.'
                  : 'No recipes match your current filters.'}
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 mb-4">
                {recipes.length === 0
                  ? 'Add your first recipe (for example Classic Maggi or Cheese Maggi) to start answering questions via strict RAG.'
                  : 'Try clearing your search or status filters.'}
              </p>
              {recipes.length === 0 ? (
                <button
                  type="button"
                  onClick={openAddRecipeModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add First Recipe
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-[#F7F7F5] dark:bg-stone-900/60 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      <th className="py-3 px-4">Recipe</th>
                      <th className="py-3 px-4">Category / Variety</th>
                      <th className="py-3 px-4">Visibility</th>
                      <th className="py-3 px-4">Pinecone Index</th>
                      <th className="py-3 px-4">Last Updated</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200/70 dark:divide-stone-800/70 text-sm">
                    {filteredRecipes.map((recipe) => (
                      <tr key={recipe.id} className="hover:bg-stone-50/70 dark:hover:bg-stone-800/30 transition-colors">
                        <td className="py-3.5 px-4 max-w-[300px]">
                          <div className="flex items-center gap-3 min-w-0">
                            {recipe.imageUrl ? (
                              <img
                                src={recipe.imageUrl}
                                alt={recipe.recipeName}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-xl object-cover border border-stone-200 dark:border-stone-700 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-400 dark:text-stone-500 flex items-center justify-center shrink-0">
                                <ChefHat className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                                {recipe.recipeName}
                              </p>
                              <p className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5 tabular-nums">
                                {recipe.ingredients.length} ingredients · {recipe.instructions.length} steps
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="text-xs font-medium text-stone-800 dark:text-stone-200">
                            {recipe.category}
                          </p>
                          {recipe.variety && (
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                              {recipe.variety}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            disabled={togglingId === recipe.id}
                            onClick={() => void handleTogglePublished(recipe)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                              recipe.published
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100'
                                : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-stone-700 hover:bg-stone-200'
                            }`}
                          >
                            {togglingId === recipe.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : recipe.published ? (
                              <Eye className="w-3 h-3" />
                            ) : (
                              <EyeOff className="w-3 h-3" />
                            )}
                            {recipe.published ? 'Published' : 'Draft'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col items-start gap-1">
                            <IndexingStatusBadge status={recipe.indexingStatus} error={recipe.indexingError} />
                            {recipe.indexingError && (
                              <p className="text-[11px] text-red-600 dark:text-red-400 max-w-[200px] truncate" title={recipe.indexingError}>
                                {recipe.indexingError}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-stone-600 dark:text-stone-400 tabular-nums whitespace-nowrap">
                          {formatDateTime(recipe.updatedAtMs)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={syncingId === recipe.id}
                              onClick={() => void handleRetrySync(recipe)}
                              title="Sync to Pinecone"
                              aria-label={`Sync ${recipe.recipeName} to Pinecone`}
                              className="p-2 text-stone-500 hover:text-orange-600 dark:text-stone-400 dark:hover:text-orange-400 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50"
                            >
                              {syncingId === recipe.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <RefreshCw className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditRecipeModal(recipe)}
                              title="Edit recipe"
                              aria-label={`Edit ${recipe.recipeName}`}
                              className="p-2 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => requestDeleteRecipe(recipe)}
                              title="Delete recipe"
                              aria-label={`Delete ${recipe.recipeName}`}
                              className="p-2 text-stone-500 hover:text-red-600 dark:text-stone-400 dark:hover:text-red-400 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Recipe Cards */}
              <div className="md:hidden space-y-3">
                {filteredRecipes.map((recipe) => (
                  <div
                    key={recipe.id}
                    className="p-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {recipe.imageUrl ? (
                          <img
                            src={recipe.imageUrl}
                            alt={recipe.recipeName}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-xl object-cover border border-stone-200 dark:border-stone-700 shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-400 dark:text-stone-500 flex items-center justify-center shrink-0">
                            <ChefHat className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm text-stone-900 dark:text-stone-100 truncate">
                            {recipe.recipeName}
                          </h3>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                            {recipe.category}
                            {recipe.variety ? ` · ${recipe.variety}` : ''}
                          </p>
                        </div>
                      </div>
                      <IndexingStatusBadge status={recipe.indexingStatus} error={recipe.indexingError} />
                    </div>

                    {recipe.indexingError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{recipe.indexingError}</p>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                      <span>Updated {formatDateTime(recipe.updatedAtMs)}</span>
                      <span>{recipe.ingredients.length} ing · {recipe.instructions.length} steps</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/70 dark:border-stone-800/70">
                      <button
                        type="button"
                        disabled={togglingId === recipe.id}
                        onClick={() => void handleTogglePublished(recipe)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer"
                      >
                        {recipe.published ? 'Unpublish' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        disabled={syncingId === recipe.id}
                        onClick={() => void handleRetrySync(recipe)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer"
                      >
                        {syncingId === recipe.id ? 'Syncing...' : 'Sync Index'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditRecipeModal(recipe)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteRecipe(recipe)}
                        className="ml-auto px-3 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* --- TAB 2: AI RECIPE GENERATOR --- */}
      {activeTab === 'generator' && (
        <AiRecipeGeneratorPanel
          existingRecipes={recipes}
          categories={availableCategoryNames}
          pineconeConfigured={Boolean(pineconeStatus?.configured)}
          onImportComplete={loadDashboardData}
          onNotify={onNotify}
        />
      )}

      {/* --- TAB 3: CATEGORIES & VARIETIES --- */}
      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveCategory}
            className="lg:col-span-4 p-5 rounded-2xl border border-stone-200 dark:border-stone-800 bg-[#F7F7F5] dark:bg-[#1A1A18] space-y-4 self-start"
          >
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              {editingCategoryId ? 'Edit Category' : 'Add Category & Varieties'}
            </h2>
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                Category Name *
              </label>
              <input
                type="text"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                maxLength={60}
                placeholder="e.g., Maggi, Pasta, Pizza"
                className="w-full px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                Description
              </label>
              <input
                type="text"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                maxLength={240}
                placeholder="Short category summary..."
                className="w-full px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                Varieties (comma-separated)
              </label>
              <textarea
                rows={3}
                value={catVarietiesText}
                onChange={(e) => setCatVarietiesText(e.target.value)}
                placeholder="Classic, Cheese, Vegetable, Masala"
                className="w-full px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingCategory}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white cursor-pointer disabled:opacity-60"
              >
                {savingCategory && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingCategoryId ? 'Update Category' : 'Save Category'}
              </button>
              {editingCategoryId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCategoryId(null);
                    setCatName('');
                    setCatDesc('');
                    setCatVarietiesText('');
                  }}
                  className="px-3 py-2 text-xs font-medium rounded-xl border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {categories.length === 0 ? (
              <div className="py-16 text-center border border-dashed border-stone-300 dark:border-stone-800 rounded-2xl text-sm text-stone-500 dark:text-stone-400">
                No categories created yet. Add one on the left to organize recipes and varieties.
              </div>
            ) : (
              categories.map((cat) => {
                const count = recipes.filter(
                  (r) => r.category.toLowerCase() === cat.name.toLowerCase()
                ).length;
                return (
                  <div
                    key={cat.id}
                    className="p-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                          {cat.name}
                        </h3>
                        <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                          {count} {count === 1 ? 'recipe' : 'recipes'}
                        </span>
                      </div>
                      {cat.description && (
                        <p className="text-xs text-stone-600 dark:text-stone-400">{cat.description}</p>
                      )}
                      {cat.varieties.length > 0 && (
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          <span className="font-medium text-stone-700 dark:text-stone-300">Varieties:</span>{' '}
                          {cat.varieties.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategoryId(cat.id);
                          setCatName(cat.name);
                          setCatDesc(cat.description);
                          setCatVarietiesText(cat.varieties.join(', '));
                        }}
                        aria-label={`Edit ${cat.name}`}
                        className="p-2 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteCategory(cat)}
                        aria-label={`Delete ${cat.name}`}
                        className="p-2 text-stone-500 hover:text-red-600 dark:text-stone-400 dark:hover:text-red-400 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* --- TAB 3: ADMINS --- */}
      {activeTab === 'admins' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddAdmin}
            className="lg:col-span-4 p-5 rounded-2xl border border-stone-200 dark:border-stone-800 bg-[#F7F7F5] dark:bg-[#1A1A18] space-y-4 self-start"
          >
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Grant Admin Access
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
              Add a verified user&apos;s Firebase UID to grant full knowledge base management access.
            </p>
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                Firebase UID *
              </label>
              <input
                type="text"
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                placeholder="e.g., abc123XYZ..."
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                Verified Email *
              </label>
              <input
                type="email"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                Display Name *
              </label>
              <input
                type="text"
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Head Chef Admin"
                className="w-full px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <button
              type="submit"
              disabled={savingAdmin}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white cursor-pointer disabled:opacity-60"
            >
              {savingAdmin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Add Admin
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {/* Primary Bootstrapped Admin Rows */}
            {BOOTSTRAPPED_ADMIN_EMAILS.map((ownerEmail) => (
              <div
                key={ownerEmail}
                className="p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Primary Administrator
                  </p>
                  <p className="text-xs text-stone-600 dark:text-stone-400">
                    {ownerEmail}
                  </p>
                </div>
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Bootstrapped Owner
                </span>
              </div>
            ))}

            {admins.map((admin) => (
              <div
                key={admin.uid}
                className="p-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                    {admin.displayName}
                  </p>
                  <p className="text-xs text-stone-600 dark:text-stone-400 truncate">
                    {admin.email}
                  </p>
                  <p className="text-[11px] font-mono text-stone-400 truncate mt-0.5">
                    UID: {admin.uid}
                  </p>
                </div>
                {!BOOTSTRAPPED_ADMIN_EMAILS.includes(admin.email.toLowerCase()) && (
                  <button
                    type="button"
                    onClick={() => requestRemoveAdmin(admin)}
                    className="p-2 text-stone-500 hover:text-red-600 dark:text-stone-400 dark:hover:text-red-400 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0"
                    aria-label={`Remove ${admin.email}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --- ADD / EDIT RECIPE MODAL (All 11 Required Fields) --- */}
      {recipeModalOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[2px]"
          onClick={() => !savingRecipe && setRecipeModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="recipe-form-title"
        >
          <div
            className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 px-6 py-4 border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1A1A18] flex items-center justify-between">
              <h2 id="recipe-form-title" className="font-editorial text-xl font-semibold text-stone-900 dark:text-stone-100">
                {editingRecipeId ? 'Edit Recipe' : 'Add Approved Recipe'}
              </h2>
              <button
                type="button"
                onClick={() => !savingRecipe && setRecipeModalOpen(false)}
                aria-label="Close recipe form"
                className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRecipe} className="p-6 space-y-4">
              {formError && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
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
                  value={recipeName}
                  onChange={(e) => setRecipeName(e.target.value)}
                  placeholder="e.g., Classic Maggi Noodles"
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
                    list="recipe-category-options"
                    maxLength={60}
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    placeholder="e.g., Maggi, Pasta, Pizza"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                  <datalist id="recipe-category-options">
                    {availableCategoryNames.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Variety
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={variety}
                    onChange={(e) => setVariety(e.target.value)}
                    placeholder="e.g., Classic, Cheese, Vegetable"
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
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short description of this approved recipe..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Preparation Time
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={prepTime}
                    onChange={(e) => setPrepTime(e.target.value)}
                    placeholder="e.g., 5 mins"
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Cooking Time
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={cookTime}
                    onChange={(e) => setCookTime(e.target.value)}
                    placeholder="e.g., 10 mins"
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
                    value={servings}
                    onChange={(e) => setServings(e.target.value)}
                    placeholder="e.g., 2 servings"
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
                  value={ingredientsText}
                  onChange={(e) => setIngredientsText(e.target.value)}
                  placeholder={'1 pack Maggi noodles\n1.5 cups water\n1 tastemaker sachet'}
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
                  value={instructionsText}
                  onChange={(e) => setInstructionsText(e.target.value)}
                  placeholder={'Boil 1.5 cups of water in a pan.\nAdd noodles and tastemaker.\nCook on medium heat for 2–3 minutes until done.'}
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
                  value={tipsText}
                  onChange={(e) => setTipsText(e.target.value)}
                  placeholder={'Serve hot for best texture.\nStir gently to avoid breaking noodles.'}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>

              {/* Optional Recipe Photo Upload or HTTPS URL */}
              <div className="p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                    Recipe Photo <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Remove Photo
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt="Recipe preview"
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-xl object-cover border border-stone-200 dark:border-stone-700 shrink-0 bg-white dark:bg-stone-800"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 flex flex-col items-center justify-center text-stone-400 shrink-0">
                      <ImagePlus className="w-5 h-5" />
                      <span className="text-[10px] mt-1">Optional</span>
                    </div>
                  )}

                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-100 hover:border-orange-500 transition-colors cursor-pointer">
                        {photoBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ImagePlus className="w-3.5 h-3.5" />
                        )}
                        {photoBusy ? 'Processing...' : 'Upload Photo'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handlePhotoUpload(e)}
                          disabled={photoBusy || savingRecipe}
                          className="sr-only"
                        />
                      </label>
                      <span className="text-[11px] text-stone-500 dark:text-stone-400">
                        Auto-resized JPEG or paste an HTTPS URL below
                      </span>
                    </div>

                    <input
                      type="url"
                      value={imageUrl.startsWith('data:image/') ? '' : imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder={
                        imageUrl.startsWith('data:image/')
                          ? 'Uploaded photo attached (paste an https:// URL to replace)'
                          : 'https://example.com/dish-photo.jpg (optional)'
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    />
                  </div>
                </div>
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-stone-900 border border-stone-200 dark:border-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => setPublished(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-orange-600 rounded"
                />
                <span className="text-xs leading-relaxed">
                  <strong className="font-semibold text-stone-900 dark:text-stone-100 block">
                    Publish immediately &amp; index in Pinecone
                  </strong>
                  <span className="text-stone-500 dark:text-stone-400">
                    When unchecked, this recipe is saved as an unpublished draft and excluded from chatbot answers.
                  </span>
                </span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  disabled={savingRecipe}
                  onClick={() => setRecipeModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRecipe}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-xl bg-orange-600 hover:bg-orange-700 text-white cursor-pointer disabled:opacity-60"
                >
                  {savingRecipe && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingRecipeId ? 'Save Changes' : 'Save Recipe'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        destructive
        onConfirm={confirmState.action}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}
