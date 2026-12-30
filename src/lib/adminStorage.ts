import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, sanitizeId } from './firebase';
import type {
  AdminUser,
  AuthMeResponse,
  IndexingStatus,
  KnowledgeRecipe,
  PineconeSystemStatus,
  RecipeCategory,
  RecipeDetailLevel,
  RecipeFormInput,
} from '../types';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function clampString(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function clampList(arr: string[] | undefined, maxItems: number, maxLen = 600): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item) => typeof item === 'string' && item.trim().length > 0)
    .slice(0, maxItems)
    .map((item) => item.trim().slice(0, maxLen));
}

export function slugifyCategory(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return slug || `cat-${Date.now()}`;
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to perform this action.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

// --- Server-Verified Auth & Pinecone Endpoints ---

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  const user = auth.currentUser;
  if (!user) {
    return { authenticated: false, isAdmin: false, role: 'user' };
  }
  const token = await user.getIdToken();
  const res = await fetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    return { authenticated: false, isAdmin: false, role: 'user' };
  }
  return (await res.json()) as AuthMeResponse;
}

export async function fetchAdminStatus(): Promise<{
  pinecone: PineconeSystemStatus;
  minSimilarityScore: number;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/status', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not load Pinecone status.');
  }
  return data;
}

export interface SyncRecipeResponse {
  recipeId: string;
  published: boolean;
  indexingStatus: IndexingStatus;
  indexingError: string;
  lastIndexedAt: string;
}

export async function syncRecipeToPinecone(recipeId: string): Promise<SyncRecipeResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/pinecone/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ recipeId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to synchronize recipe with Pinecone.');
  }
  return data as SyncRecipeResponse;
}

export async function deleteRecipeFromPinecone(recipeId: string): Promise<{
  recipeId: string;
  indexingStatus: string;
  indexingError: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/pinecone/delete', {
    method: 'POST',
    headers,
    body: JSON.stringify({ recipeId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to remove recipe from Pinecone.');
  }
  return data;
}

export async function reindexAllRecipesInPinecone(): Promise<{
  indexed: number;
  removed: number;
  failed: number;
  notConfigured?: number;
  totalProcessed?: number;
  error?: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/pinecone/reindex-all', {
    method: 'POST',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 503) {
    throw new Error(data.error || 'Bulk Pinecone reindexing failed.');
  }
  return data;
}

export interface RawGeneratedRecipeItem {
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
}

export async function generateAiRecipesStream(
  params: {
    category: string;
    count: 10 | 20 | 50;
    detailLevel: RecipeDetailLevel;
    customInstructions: string;
  },
  callbacks: {
    onProgress?: (info: {
      batch: number;
      totalBatches: number;
      generatedCount: number;
      targetCount: number;
      message: string;
    }) => void;
    onBatch?: (info: {
      recipes: RawGeneratedRecipeItem[];
      generatedCount: number;
      targetCount: number;
    }) => void;
  },
  signal?: AbortSignal
): Promise<{ generatedCount: number; targetCount: number }> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/generate-recipes', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    signal,
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({ error: 'Recipe generation failed.' }));
    throw new Error(errBody.error || 'Recipe generation failed.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalSummary: { generatedCount: number; targetCount: number } = {
    generatedCount: 0,
    targetCount: params.count,
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';

    for (const chunk of chunks) {
      const line = chunk.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      let evt: {
        type?: string;
        batch?: number;
        totalBatches?: number;
        generatedCount?: number;
        targetCount?: number;
        message?: string;
        error?: string;
        recipes?: RawGeneratedRecipeItem[];
      };
      try {
        evt = JSON.parse(jsonStr);
      } catch {
        continue;
      }

      if (evt.type === 'progress') {
        callbacks.onProgress?.({
          batch: Number(evt.batch || 0),
          totalBatches: Number(evt.totalBatches || 1),
          generatedCount: Number(evt.generatedCount || 0),
          targetCount: Number(evt.targetCount || params.count),
          message: String(evt.message || 'Generating recipes...'),
        });
      } else if (evt.type === 'batch' && Array.isArray(evt.recipes)) {
        callbacks.onBatch?.({
          recipes: evt.recipes,
          generatedCount: Number(evt.generatedCount || 0),
          targetCount: Number(evt.targetCount || params.count),
        });
      } else if (evt.type === 'error') {
        throw new Error(evt.error || 'Failed to generate recipes.');
      } else if (evt.type === 'done') {
        finalSummary = {
          generatedCount: Number(evt.generatedCount || 0),
          targetCount: Number(evt.targetCount || params.count),
        };
      }
    }
  }

  return finalSummary;
}

// --- Firestore Admin Recipes CRUD ---

export async function listAllRecipesAdmin(): Promise<KnowledgeRecipe[]> {
  const path = 'recipes';
  try {
    const q = query(collection(db, 'recipes'), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          recipeName: String(data.recipeName || ''),
          category: String(data.category || ''),
          variety: String(data.variety || ''),
          description: String(data.description || ''),
          ingredients: Array.isArray(data.ingredients) ? data.ingredients.map(String) : [],
          prepTime: String(data.prepTime || ''),
          cookTime: String(data.cookTime || ''),
          servings: String(data.servings || ''),
          instructions: Array.isArray(data.instructions) ? data.instructions.map(String) : [],
          cookingTips: Array.isArray(data.cookingTips) ? data.cookingTips.map(String) : [],
          published: Boolean(data.published),
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          isTrending: Boolean(data.isTrending),
          trendingOrder:
            typeof data.trendingOrder === 'number' && Number.isFinite(data.trendingOrder)
              ? Math.max(0, Math.min(10000, Math.floor(data.trendingOrder)))
              : 0,
          indexingStatus: (data.indexingStatus as IndexingStatus) || 'pending',
          indexingError: String(data.indexingError || ''),
          lastIndexedAt: String(data.lastIndexedAt || ''),
          createdBy: String(data.createdBy || ''),
          updatedBy: String(data.updatedBy || ''),
          createdAtMs: tsToMs(data.createdAt),
          updatedAtMs: tsToMs(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createRecipeDoc(
  input: RecipeFormInput,
  existingIds?: Set<string>
): Promise<{ id: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in as an admin.');
  const slugBase = sanitizeId(
    input.recipeName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 44)
  );
  let id = sanitizeId(
    `${slugBase || 'recipe'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  );
  while (existingIds && existingIds.has(id)) {
    id = sanitizeId(
      `${slugBase || 'recipe'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    );
  }
  const path = `recipes/${id}`;
  try {
    await setDoc(doc(db, 'recipes', id), {
      recipeName: clampString(input.recipeName, 120),
      category: clampString(input.category, 60),
      variety: clampString(input.variety, 80),
      description: clampString(input.description, 600),
      ingredients: clampList(input.ingredients, 60, 600),
      prepTime: clampString(input.prepTime, 40),
      cookTime: clampString(input.cookTime, 40),
      servings: clampString(input.servings, 40),
      instructions: clampList(input.instructions, 50, 600),
      cookingTips: clampList(input.cookingTips, 25, 600),
      published: Boolean(input.published),
      imageUrl: clampString(input.imageUrl, 160000),
      isTrending: Boolean(input.isTrending),
      trendingOrder:
        typeof input.trendingOrder === 'number' && Number.isFinite(input.trendingOrder)
          ? Math.max(0, Math.min(10000, Math.floor(input.trendingOrder)))
          : 0,
      indexingStatus: input.published ? 'pending' : 'removed',
      indexingError: '',
      lastIndexedAt: '',
      createdBy: user.uid,
      updatedBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRecipeDoc(recipeId: string, input: RecipeFormInput): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in as an admin.');
  const cleanId = sanitizeId(recipeId);
  const path = `recipes/${cleanId}`;
  try {
    await updateDoc(doc(db, 'recipes', cleanId), {
      recipeName: clampString(input.recipeName, 120),
      category: clampString(input.category, 60),
      variety: clampString(input.variety, 80),
      description: clampString(input.description, 600),
      ingredients: clampList(input.ingredients, 60, 600),
      prepTime: clampString(input.prepTime, 40),
      cookTime: clampString(input.cookTime, 40),
      servings: clampString(input.servings, 40),
      instructions: clampList(input.instructions, 50, 600),
      cookingTips: clampList(input.cookingTips, 25, 600),
      published: Boolean(input.published),
      imageUrl: clampString(input.imageUrl, 160000),
      isTrending: Boolean(input.isTrending),
      trendingOrder:
        typeof input.trendingOrder === 'number' && Number.isFinite(input.trendingOrder)
          ? Math.max(0, Math.min(10000, Math.floor(input.trendingOrder)))
          : 0,
      indexingStatus: input.published ? 'pending' : 'removed',
      indexingError: '',
      lastIndexedAt: input.published ? '' : '',
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleRecipePublishedDoc(
  recipeId: string,
  nextPublished: boolean
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in as an admin.');
  const cleanId = sanitizeId(recipeId);
  const path = `recipes/${cleanId}`;
  try {
    await updateDoc(doc(db, 'recipes', cleanId), {
      published: nextPublished,
      indexingStatus: nextPublished ? 'pending' : 'removed',
      indexingError: '',
      lastIndexedAt: '',
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setRecipeTrendingDoc(
  recipeId: string,
  isTrending: boolean,
  trendingOrder: number
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in as an admin.');
  const cleanId = sanitizeId(recipeId);
  const path = `recipes/${cleanId}`;
  const safeOrder = Math.max(0, Math.min(10000, Math.floor(trendingOrder)));
  try {
    await updateDoc(doc(db, 'recipes', cleanId), {
      isTrending: Boolean(isTrending),
      trendingOrder: safeOrder,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTrendingOrdersDoc(
  updates: Array<{ id: string; trendingOrder: number }>
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in as an admin.');
  for (const item of updates) {
    const cleanId = sanitizeId(item.id);
    const path = `recipes/${cleanId}`;
    const safeOrder = Math.max(0, Math.min(10000, Math.floor(item.trendingOrder)));
    try {
      await updateDoc(doc(db, 'recipes', cleanId), {
        trendingOrder: safeOrder,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function deleteRecipeDoc(recipeId: string): Promise<void> {
  const cleanId = sanitizeId(recipeId);
  const path = `recipes/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'recipes', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Firestore Categories & Varieties CRUD ---

export async function listCategoriesPublic(): Promise<RecipeCategory[]> {
  const path = 'categories';
  try {
    const q = query(collection(db, 'categories'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          slug: String(data.slug || d.id),
          description: String(data.description || ''),
          varieties: Array.isArray(data.varieties) ? data.varieties.map(String) : [],
          createdAtMs: tsToMs(data.createdAt),
          updatedAtMs: tsToMs(data.updatedAt),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCategoryDoc(input: {
  name: string;
  description: string;
  varieties: string[];
}): Promise<string> {
  const slug = slugifyCategory(input.name);
  const id = sanitizeId(slug);
  const path = `categories/${id}`;
  try {
    await setDoc(doc(db, 'categories', id), {
      name: clampString(input.name, 60),
      slug,
      description: clampString(input.description, 240),
      varieties: clampList(input.varieties, 40, 80),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCategoryDoc(
  categoryId: string,
  input: { name: string; description: string; varieties: string[] }
): Promise<void> {
  const cleanId = sanitizeId(categoryId);
  const path = `categories/${cleanId}`;
  try {
    await updateDoc(doc(db, 'categories', cleanId), {
      name: clampString(input.name, 60),
      slug: slugifyCategory(input.name),
      description: clampString(input.description, 240),
      varieties: clampList(input.varieties, 40, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCategoryDoc(categoryId: string): Promise<void> {
  const cleanId = sanitizeId(categoryId);
  const path = `categories/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'categories', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Firestore Admins RBAC Management ---

export async function listAdminsDoc(): Promise<AdminUser[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, 'admins'), where('role', '==', 'admin'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role: 'admin' as const,
          createdAtMs: tsToMs(data.createdAt),
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addAdminDoc(input: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<void> {
  const cleanUid = sanitizeId(input.uid.trim());
  const path = `admins/${cleanUid}`;
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      uid: cleanUid,
      email: clampString(input.email.toLowerCase(), 160),
      displayName: clampString(input.displayName, 80),
      role: 'admin',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeAdminDoc(adminUid: string): Promise<void> {
  const cleanUid = sanitizeId(adminUid.trim());
  const path = `admins/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'admins', cleanUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
