import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, sanitizeId } from './firebase';
import {
  DEFAULT_PREFERENCES,
  type ChatConversation,
  type ChatMessage,
  type RecipeHistoryItem,
  type SavedRecipe,
  type StructuredRecipe,
  type UserPreferences,
  type UserProfile,
} from '../types';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

const GUEST_KEYS = {
  profile: 'recipe_ai_guest_profile_v1',
  prefs: 'recipe_ai_guest_prefs_v1',
  conversations: 'recipe_ai_guest_conversations_v1',
  messages: 'recipe_ai_guest_messages_v1',
  saved: 'recipe_ai_guest_saved_v1',
  history: 'recipe_ai_guest_history_v1',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function clampString(val: string | undefined, max: number): string {
  return (val || '').slice(0, max);
}

function clampStringList(arr: string[] | undefined, maxItems: number, maxLen = 300): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((x) => typeof x === 'string' && x.trim().length > 0)
    .slice(0, maxItems)
    .map((x) => x.trim().slice(0, maxLen));
}

function compactRecipeMap(recipe: StructuredRecipe | null | undefined): Record<string, unknown> | undefined {
  if (!recipe) return undefined;
  return {
    recipeName: clampString(recipe.recipeName, 120),
    description: clampString(recipe.description, 400),
    cuisine: clampString(recipe.cuisine, 60),
    diet: recipe.diet || 'vegetarian',
    prepTime: clampString(recipe.prepTime, 40),
    cookTime: clampString(recipe.cookTime, 40),
    totalTime: clampString(recipe.totalTime, 40),
    servings: clampString(recipe.servings, 40),
    difficulty: recipe.difficulty || 'Easy',
    imageKey: clampString(recipe.imageKey, 80),
    ingredients: clampStringList(recipe.ingredients, 40, 200),
    instructions: clampStringList(recipe.instructions, 30, 500),
    cookingTips: clampStringList(recipe.cookingTips, 10, 300),
    substitutions: clampStringList(recipe.substitutions, 12, 300),
    servingSuggestions: clampString(recipe.servingSuggestions, 400),
    storageInstructions: clampString(recipe.storageInstructions, 400),
    nutritionalInfo: clampString(recipe.nutritionalInfo, 400),
    allergyWarning: clampString(recipe.allergyWarning, 400),
  };
}

// --- Guest Local Storage Helpers ---
export function getGuestPreferences(): UserPreferences {
  return { ...DEFAULT_PREFERENCES, ...readJson<Partial<UserPreferences>>(GUEST_KEYS.prefs, {}) };
}

export function saveGuestPreferences(prefs: UserPreferences): void {
  writeJson(GUEST_KEYS.prefs, prefs);
}

export function getGuestProfile(): UserProfile {
  return readJson<UserProfile>(GUEST_KEYS.profile, {
    uid: 'guest',
    displayName: 'Guest Cook',
    email: '',
    photoURL: '',
    bio: 'Exploring recipes in Guest Mode.',
  });
}

export function saveGuestProfile(profile: UserProfile): void {
  writeJson(GUEST_KEYS.profile, profile);
}

export function getGuestConversations(): ChatConversation[] {
  return readJson<ChatConversation[]>(GUEST_KEYS.conversations, []).sort(
    (a, b) => b.updatedAtMs - a.updatedAtMs
  );
}

export function saveGuestConversations(items: ChatConversation[]): void {
  writeJson(GUEST_KEYS.conversations, items);
}

export function getGuestMessagesMap(): Record<string, ChatMessage[]> {
  return readJson<Record<string, ChatMessage[]>>(GUEST_KEYS.messages, {});
}

export function saveGuestMessagesMap(map: Record<string, ChatMessage[]>): void {
  writeJson(GUEST_KEYS.messages, map);
}

export function getGuestSavedRecipes(): SavedRecipe[] {
  return readJson<SavedRecipe[]>(GUEST_KEYS.saved, []).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function saveGuestSavedRecipes(items: SavedRecipe[]): void {
  writeJson(GUEST_KEYS.saved, items);
}

export function getGuestHistory(): RecipeHistoryItem[] {
  return readJson<RecipeHistoryItem[]>(GUEST_KEYS.history, []).sort(
    (a, b) => b.viewedAtMs - a.viewedAtMs
  );
}

export function saveGuestHistory(items: RecipeHistoryItem[]): void {
  writeJson(GUEST_KEYS.history, items.slice(0, 40));
}

// --- Firestore Authenticated Data Layer ---
export async function loadOrCreateUserProfile(
  uid: string,
  defaults: { displayName: string; email: string; photoURL: string }
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: String(data.displayName || defaults.displayName || 'Home Cook'),
        email: String(data.email || defaults.email || ''),
        photoURL: String(data.photoURL || defaults.photoURL || ''),
        bio: String(data.bio || ''),
      };
    }
    const cleanProfile: UserProfile = {
      uid,
      displayName: clampString(defaults.displayName || 'Home Cook', 80) || 'Home Cook',
      email: clampString(defaults.email, 160),
      photoURL: clampString(defaults.photoURL, 500),
      bio: 'Home cooking enthusiast discovering daily recipes.',
    };
    await setDoc(ref, {
      ...cleanProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateUserProfileRemote(uid: string, profile: UserProfile): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampString(profile.displayName.trim() || 'Home Cook', 80),
      email: clampString(profile.email.trim(), 160),
      photoURL: clampString(profile.photoURL.trim(), 500),
      bio: clampString(profile.bio.trim(), 280),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadUserPreferencesRemote(uid: string): Promise<UserPreferences> {
  const path = `users/${uid}/preferences/settings`;
  const ref = doc(db, 'users', uid, 'preferences', 'settings');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      return {
        preferredCuisine: String(d.preferredCuisine || ''),
        dietType: (d.dietType as UserPreferences['dietType']) || 'all',
        preferredLanguage: String(d.preferredLanguage || 'English'),
        skillLevel: (d.skillLevel as UserPreferences['skillLevel']) || 'intermediate',
        responseStyle: (d.responseStyle as UserPreferences['responseStyle']) || 'detailed',
        dietaryPreferences: Array.isArray(d.dietaryPreferences) ? d.dietaryPreferences : [],
        allergies: Array.isArray(d.allergies) ? d.allergies : [],
        voiceInputEnabled: Boolean(d.voiceInputEnabled ?? true),
        spokenResponsesEnabled: Boolean(d.spokenResponsesEnabled ?? false),
        showFoodImages: Boolean(d.showFoodImages ?? true),
        theme: d.theme === 'dark' ? 'dark' : 'light',
      };
    }
    await setDoc(ref, {
      uid,
      ...DEFAULT_PREFERENCES,
      updatedAt: serverTimestamp(),
    });
    return DEFAULT_PREFERENCES;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserPreferencesRemote(uid: string, prefs: UserPreferences): Promise<void> {
  const path = `users/${uid}/preferences/settings`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'preferences', 'settings'),
      {
        uid,
        preferredCuisine: clampString(prefs.preferredCuisine, 60),
        dietType: prefs.dietType,
        preferredLanguage: clampString(prefs.preferredLanguage, 40),
        skillLevel: prefs.skillLevel,
        responseStyle: prefs.responseStyle,
        dietaryPreferences: clampStringList(prefs.dietaryPreferences, 12, 40),
        allergies: clampStringList(prefs.allergies, 15, 40),
        voiceInputEnabled: Boolean(prefs.voiceInputEnabled),
        spokenResponsesEnabled: Boolean(prefs.spokenResponsesEnabled),
        showFoodImages: Boolean(prefs.showFoodImages),
        theme: prefs.theme === 'dark' ? 'dark' : 'light',
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listConversationsRemote(uid: string): Promise<ChatConversation[]> {
  const path = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'Recipe Chat'),
        lastMessagePreview: String(data.lastMessagePreview || ''),
        messageCount: Number(data.messageCount || 0),
        createdAtMs: tsToMs(data.createdAt),
        updatedAtMs: tsToMs(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createConversationRemote(
  uid: string,
  convId: string,
  title: string
): Promise<void> {
  const cleanId = sanitizeId(convId);
  const path = `users/${uid}/conversations/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'conversations', cleanId), {
      ownerId: uid,
      title: clampString(title.trim() || 'New Recipe Chat', 100),
      lastMessagePreview: '',
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function renameConversationRemote(
  uid: string,
  convId: string,
  title: string
): Promise<void> {
  const cleanId = sanitizeId(convId);
  const path = `users/${uid}/conversations/${cleanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'conversations', cleanId), {
      title: clampString(title.trim() || 'Recipe Chat', 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateConversationMetaRemote(
  uid: string,
  convId: string,
  lastMessagePreview: string,
  messageCount: number,
  title?: string
): Promise<void> {
  const cleanId = sanitizeId(convId);
  const path = `users/${uid}/conversations/${cleanId}`;
  try {
    const payload: Record<string, unknown> = {
      lastMessagePreview: clampString(lastMessagePreview, 160),
      messageCount: Math.min(Math.max(0, Math.floor(messageCount)), 5000),
      updatedAt: serverTimestamp(),
    };
    if (title) {
      payload.title = clampString(title.trim(), 100);
    }
    await updateDoc(doc(db, 'users', uid, 'conversations', cleanId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteConversationRemote(uid: string, convId: string): Promise<void> {
  const cleanId = sanitizeId(convId);
  const msgsPath = `users/${uid}/conversations/${cleanId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', cleanId, 'messages'),
      where('ownerId', '==', uid),
      where('conversationId', '==', cleanId),
      limit(100)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'users', uid, 'conversations', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, msgsPath);
  }
}

export async function listMessagesRemote(uid: string, convId: string): Promise<ChatMessage[]> {
  const cleanId = sanitizeId(convId);
  const path = `users/${uid}/conversations/${cleanId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', cleanId, 'messages'),
      where('ownerId', '==', uid),
      where('conversationId', '==', cleanId),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === 'assistant' ? 'assistant' : 'user',
        content: String(data.content || ''),
        hasAttachment: Boolean(data.hasAttachment),
        attachmentLabel: String(data.attachmentLabel || ''),
        isRejection: Boolean(data.isRejection),
        recipeData: (data.recipeData as StructuredRecipe | undefined) || null,
        imageUrls: Array.isArray(data.imageUrls)
          ? data.imageUrls
              .filter(
                (u): u is string =>
                  typeof u === 'string' &&
                  (u.startsWith('https://') || u.startsWith('/api/image-proxy?'))
              )
              .slice(0, 5)
          : undefined,
        createdAtMs: tsToMs(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addMessageRemote(
  uid: string,
  convId: string,
  msg: ChatMessage
): Promise<void> {
  const cleanConvId = sanitizeId(convId);
  const cleanMsgId = sanitizeId(msg.id);
  const path = `users/${uid}/conversations/${cleanConvId}/messages/${cleanMsgId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      conversationId: cleanConvId,
      role: msg.role,
      content: clampString(msg.content || ' ', 16000),
      hasAttachment: Boolean(msg.hasAttachment),
      attachmentLabel: clampString(msg.attachmentLabel, 120),
      isRejection: Boolean(msg.isRejection),
      createdAt: serverTimestamp(),
    };
    const recipeMap = compactRecipeMap(msg.recipeData);
    if (recipeMap) {
      payload.recipeData = recipeMap;
    }
    if (Array.isArray(msg.imageUrls) && msg.imageUrls.length > 0) {
      const safeUrls = msg.imageUrls
        .filter(
          (u): u is string =>
            typeof u === 'string' &&
            u.length <= 600 &&
            (u.startsWith('https://') || u.startsWith('/api/image-proxy?'))
        )
        .slice(0, 5);
      if (safeUrls.length > 0) {
        payload.imageUrls = safeUrls;
      }
    }
    await setDoc(doc(db, 'users', uid, 'conversations', cleanConvId, 'messages', cleanMsgId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listSavedRecipesRemote(uid: string): Promise<SavedRecipe[]> {
  const path = `users/${uid}/savedRecipes`;
  try {
    const q = query(
      collection(db, 'users', uid, 'savedRecipes'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        recipeName: String(data.title || 'Saved Recipe'),
        description: String(data.description || ''),
        cuisine: String(data.cuisine || ''),
        prepTime: String(data.prepTime || ''),
        cookTime: String(data.cookTime || ''),
        totalTime: String(data.totalTime || ''),
        servings: String(data.servings || ''),
        difficulty: (data.difficulty as SavedRecipe['difficulty']) || 'Easy',
        diet: (data.diet as SavedRecipe['diet']) || 'vegetarian',
        imageKey: String(data.imageKey || ''),
        ingredients: Array.isArray(data.ingredients) ? data.ingredients : [],
        instructions: Array.isArray(data.instructions) ? data.instructions : [],
        cookingTips: Array.isArray(data.tips) ? data.tips : [],
        substitutions: Array.isArray(data.substitutions) ? data.substitutions : [],
        servingSuggestions: String(data.servingSuggestions || ''),
        storageInstructions: String(data.storageInstructions || ''),
        nutritionalInfo: String(data.nutritionNote || ''),
        allergyWarning: 'Verify individual ingredients and packaged labels for allergens.',
        createdAtMs: tsToMs(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveRecipeRemote(
  uid: string,
  recipeId: string,
  recipe: StructuredRecipe
): Promise<void> {
  const cleanId = sanitizeId(recipeId);
  const path = `users/${uid}/savedRecipes/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'savedRecipes', cleanId), {
      ownerId: uid,
      title: clampString(recipe.recipeName, 120),
      description: clampString(recipe.description, 400),
      cuisine: clampString(recipe.cuisine, 60),
      prepTime: clampString(recipe.prepTime, 40),
      cookTime: clampString(recipe.cookTime, 40),
      totalTime: clampString(recipe.totalTime, 40),
      servings: clampString(recipe.servings, 40),
      difficulty: recipe.difficulty || 'Easy',
      diet: recipe.diet || 'vegetarian',
      imageKey: clampString(recipe.imageKey, 80),
      ingredients: clampStringList(recipe.ingredients, 40, 200),
      instructions: clampStringList(recipe.instructions, 30, 500),
      tips: clampStringList(recipe.cookingTips, 10, 300),
      substitutions: clampStringList(recipe.substitutions, 12, 300),
      servingSuggestions: clampString(recipe.servingSuggestions, 400),
      storageInstructions: clampString(recipe.storageInstructions, 400),
      nutritionNote: clampString(recipe.nutritionalInfo, 400),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeSavedRecipeRemote(uid: string, recipeId: string): Promise<void> {
  const cleanId = sanitizeId(recipeId);
  const path = `users/${uid}/savedRecipes/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedRecipes', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listHistoryRemote(uid: string): Promise<RecipeHistoryItem[]> {
  const path = `users/${uid}/history`;
  try {
    const q = query(
      collection(db, 'users', uid, 'history'),
      where('ownerId', '==', uid),
      orderBy('viewedAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        recipeId: String(data.recipeId || d.id),
        title: String(data.title || 'Recipe'),
        cuisine: String(data.cuisine || ''),
        totalTime: String(data.totalTime || ''),
        difficulty: String(data.difficulty || 'Easy'),
        imageKey: String(data.imageKey || ''),
        viewedAtMs: tsToMs(data.viewedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addHistoryRemote(
  uid: string,
  historyId: string,
  item: Omit<RecipeHistoryItem, 'id' | 'viewedAtMs'>
): Promise<void> {
  const cleanId = sanitizeId(historyId);
  const path = `users/${uid}/history/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'history', cleanId), {
      ownerId: uid,
      recipeId: sanitizeId(item.recipeId),
      title: clampString(item.title, 120),
      cuisine: clampString(item.cuisine, 60),
      totalTime: clampString(item.totalTime, 40),
      difficulty: clampString(item.difficulty, 20),
      imageKey: clampString(item.imageKey, 80),
      viewedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearHistoryRemote(uid: string): Promise<void> {
  const path = `users/${uid}/history`;
  try {
    const q = query(
      collection(db, 'users', uid, 'history'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
