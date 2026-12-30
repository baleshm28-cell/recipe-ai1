import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ChefHat,
  Clock,
  Globe,
  Menu,
  Moon,
  Paperclip,
  Settings,
  Sun,
  Utensils,
  X,
  Volume2,
  AlertCircle,
  Bookmark,
  BookOpen,
  List,
  Shield,
  Trash2,
} from 'lucide-react';
import { auth, testFirestoreConnection, sanitizeId } from './lib/firebase';
import {
  addHistoryRemote,
  addMessageRemote,
  clearHistoryRemote,
  createConversationRemote,
  deleteConversationRemote,
  getGuestConversations,
  getGuestHistory,
  getGuestMessagesMap,
  getGuestPreferences,
  getGuestProfile,
  getGuestSavedRecipes,
  listConversationsRemote,
  listHistoryRemote,
  listMessagesRemote,
  listSavedRecipesRemote,
  loadOrCreateUserProfile,
  loadUserPreferencesRemote,
  removeSavedRecipeRemote,
  renameConversationRemote,
  saveGuestConversations,
  saveGuestHistory,
  saveGuestMessagesMap,
  saveGuestPreferences,
  saveGuestProfile,
  saveGuestSavedRecipes,
  saveRecipeRemote,
  saveUserPreferencesRemote,
  updateConversationMetaRemote,
  updateUserProfileRemote,
} from './lib/storage';
import { fetchAuthMe } from './lib/adminStorage';
import { HERO_CULINARY_MARK, isValidRecipeImageSrc } from './lib/images';
import {
  type AppView,
  type ChatConversation,
  type ChatMessage,
  type RecipeHistoryItem,
  type SavedRecipe,
  type StructuredRecipe,
  type TrendingRecipeItem,
  type UserPreferences,
  type UserProfile,
} from './types';
import { extractRecipeFromMarkdown } from './lib/recipeParser';
import { Sidebar } from './components/Sidebar';
import { ChatComposer, type ComposerPayload } from './components/ChatComposer';
import { RecipeDetailView } from './components/RecipeDetailView';
import { RecipeCard } from './components/RecipeCard';
import { DiscoverView } from './components/DiscoverView';
import { RecipeHistoryView, SavedRecipesView } from './components/SavedAndHistoryViews';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { AuthModal } from './components/AuthModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToastContainer, type ToastItem } from './components/Toast';
import { SafeMarkdown } from './components/SafeMarkdown';
import { AdminDashboard } from './components/AdminDashboard';
import { TrendingBanner } from './components/TrendingBanner';

const FEATURE_CARDS = [
  {
    title: 'Available Recipes',
    description: 'List every published recipe currently stored in the knowledge base.',
    icon: List,
    prompt: 'List all available recipes.',
  },
  {
    title: 'Count Varieties',
    description: 'Check the exact count of Maggi, pasta, or pizza varieties.',
    icon: Utensils,
    prompt: 'How many types of Maggi are available?',
  },
  {
    title: 'Quick Recipe Lookup',
    description: 'Get step-by-step instructions from an approved recipe.',
    icon: Clock,
    prompt: 'How to make Maggi?',
  },
  {
    title: 'Categories & Varieties',
    description: 'Explore every approved recipe category stored by the admin.',
    icon: Globe,
    prompt: 'What recipe categories are available?',
  },
];

function uidPart(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [roleChecking, setRoleChecking] = useState(false);
  const [publishedPreview, setPublishedPreview] = useState<StructuredRecipe[]>([]);
  const [trendingRecipes, setTrendingRecipes] = useState<TrendingRecipeItem[]>([]);
  const [failedChatImages, setFailedChatImages] = useState<Record<string, boolean>>({});

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [activeView, setActiveView] = useState<AppView>('home');

  const [profile, setProfile] = useState<UserProfile>(() => getGuestProfile());
  const [preferences, setPreferences] = useState<UserPreferences>(() => getGuestPreferences());
  const [conversations, setConversations] = useState<ChatConversation[]>(() => getGuestConversations());
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, ChatMessage[]>>(() =>
    getGuestMessagesMap()
  );
  const [savedRecipes, setSavedRecipes] = useState<SavedRecipe[]>(() => getGuestSavedRecipes());
  const [recipeHistory, setRecipeHistory] = useState<RecipeHistoryItem[]>(() => getGuestHistory());

  const [sending, setSending] = useState(false);
  const [streamingStatus, setStreamingStatus] = useState('');
  const [chatError, setChatError] = useState('');
  const [selectedRecipeModal, setSelectedRecipeModal] = useState<StructuredRecipe | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive: boolean;
    action: () => void;
  }>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    destructive: false,
    action: () => {},
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const isCloudVerified = Boolean(authUser && authUser.emailVerified);

  const notify = (message: string, type: ToastItem['type'] = 'info') => {
    const id = uidPart('t');
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  };

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [preferences.theme]);

  // Boot Firestore connection test + auth listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (user) {
        setRoleChecking(true);
        try {
          const me = await fetchAuthMe();
          setIsAdmin(Boolean(me.isAdmin));
        } catch {
          setIsAdmin(false);
        } finally {
          setRoleChecking(false);
        }
      } else {
        setIsAdmin(false);
        setRoleChecking(false);
      }

      if (user && user.emailVerified) {
        try {
          const [prof, prefs, convs, saved, hist] = await Promise.all([
            loadOrCreateUserProfile(user.uid, {
              displayName: user.displayName || user.email?.split('@')[0] || 'Home Cook',
              email: user.email || '',
              photoURL: user.photoURL || '',
            }),
            loadUserPreferencesRemote(user.uid),
            listConversationsRemote(user.uid),
            listSavedRecipesRemote(user.uid),
            listHistoryRemote(user.uid),
          ]);
          setProfile(prof);
          setPreferences(prefs);
          setConversations(convs);
          setSavedRecipes(saved);
          setRecipeHistory(hist);
          setMessagesByConv({});
          setActiveConversationId(null);
        } catch (err) {
          console.error('Failed to hydrate user data:', err);
          notify('Signed in, but could not load some cloud data right now.', 'error');
        }
      } else if (user && !user.emailVerified) {
        setProfile({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Home Cook',
          email: user.email || '',
          photoURL: user.photoURL || '',
          bio: 'Verify your email address to enable cloud sync.',
        });
        notify('Please verify your email to sync chats and saved recipes to the cloud.', 'info');
      } else {
        setProfile(getGuestProfile());
        setPreferences(getGuestPreferences());
        setConversations(getGuestConversations());
        setMessagesByConv(getGuestMessagesMap());
        setSavedRecipes(getGuestSavedRecipes());
        setRecipeHistory(getGuestHistory());
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Load latest published recipes preview & admin-selected trending recipes strictly from Firestore
  useEffect(() => {
    if (activeView !== 'home') return;
    let cancelled = false;
    fetch('/api/rag/recipes')
      .then((res) => (res.ok ? res.json() : { recipes: [] }))
      .then((data) => {
        if (!cancelled && Array.isArray(data.recipes)) {
          setPublishedPreview(data.recipes.slice(0, 4));
        }
      })
      .catch(() => {});

    fetch('/api/rag/trending')
      .then((res) => (res.ok ? res.json() : { trending: [] }))
      .then((data) => {
        if (!cancelled && Array.isArray(data.trending)) {
          setTrendingRecipes(data.trending);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeView]);

  // Auto-scroll chat to bottom
  const activeMessages = activeConversationId ? messagesByConv[activeConversationId] || [] : [];
  useEffect(() => {
    if (activeView === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeMessages.length, sending, activeView]);

  const savedRecipeNames = useMemo(() => {
    return new Set(savedRecipes.map((r) => r.recipeName.toLowerCase()));
  }, [savedRecipes]);

  const persistGuestConvs = (next: ChatConversation[]) => {
    setConversations(next);
    if (!isCloudVerified) saveGuestConversations(next);
  };

  const speakText = (text: string) => {
    if (!preferences.spokenResponsesEnabled) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.slice(0, 600));
      utter.rate = 1;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore synthesis errors
    }
  };

  const openSettings = (tab: SettingsTab = 'profile') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleToggleTheme = async () => {
    const nextPrefs: UserPreferences = {
      ...preferences,
      theme: preferences.theme === 'dark' ? 'light' : 'dark',
    };
    setPreferences(nextPrefs);
    if (isCloudVerified && authUser) {
      try {
        await saveUserPreferencesRemote(authUser.uid, nextPrefs);
      } catch {
        notify('Theme updated locally.', 'info');
      }
    } else {
      saveGuestPreferences(nextPrefs);
    }
  };

  const handleSaveProfile = async (nextProfile: UserProfile) => {
    const clean: UserProfile = {
      ...nextProfile,
      displayName: nextProfile.displayName.trim() || 'Home Cook',
      bio: nextProfile.bio.trim().slice(0, 280),
    };
    setProfile(clean);
    if (isCloudVerified && authUser) {
      try {
        await updateUserProfileRemote(authUser.uid, clean);
        notify('Profile saved to your account.', 'success');
      } catch {
        notify('Failed to save profile changes.', 'error');
      }
    } else {
      saveGuestProfile(clean);
      notify('Profile updated locally.', 'success');
    }
  };

  const handleSavePreferences = async (nextPrefs: UserPreferences) => {
    setPreferences(nextPrefs);
    if (isCloudVerified && authUser) {
      try {
        await saveUserPreferencesRemote(authUser.uid, nextPrefs);
        notify('Preferences saved.', 'success');
      } catch {
        notify('Failed to save preferences.', 'error');
      }
    } else {
      saveGuestPreferences(nextPrefs);
      notify('Preferences saved on this device.', 'success');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setSettingsOpen(false);
      setActiveView('home');
      setActiveConversationId(null);
      notify('Signed out safely.', 'success');
    } catch {
      notify('Could not sign out. Please try again.', 'error');
    }
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setChatError('');
    setActiveView('home');
  };

  const handleSelectConversation = async (convId: string) => {
    setActiveConversationId(convId);
    setActiveView('chat');
    setChatError('');
    if (isCloudVerified && authUser && !messagesByConv[convId]) {
      try {
        const msgs = await listMessagesRemote(authUser.uid, convId);
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
      } catch {
        notify('Could not load conversation messages.', 'error');
      }
    }
  };

  const handleRenameConversation = async (convId: string, newTitle: string) => {
    const clean = newTitle.trim().slice(0, 100);
    if (!clean) return;
    const next = conversations.map((c) =>
      c.id === convId ? { ...c, title: clean, updatedAtMs: Date.now() } : c
    );
    persistGuestConvs(next);
    if (isCloudVerified && authUser) {
      try {
        await renameConversationRemote(authUser.uid, convId, clean);
        notify('Chat renamed.', 'success');
      } catch {
        notify('Failed to rename chat.', 'error');
      }
    } else {
      notify('Chat renamed.', 'success');
    }
  };

  const executeDeleteConversation = async (convId: string) => {
    const nextConvs = conversations.filter((c) => c.id !== convId);
    const nextMsgs = { ...messagesByConv };
    delete nextMsgs[convId];
    setMessagesByConv(nextMsgs);
    persistGuestConvs(nextConvs);
    if (!isCloudVerified) saveGuestMessagesMap(nextMsgs);
    if (activeConversationId === convId) {
      setActiveConversationId(null);
      setActiveView('home');
    }
    if (isCloudVerified && authUser) {
      try {
        await deleteConversationRemote(authUser.uid, convId);
      } catch {
        notify('Could not delete conversation from cloud.', 'error');
        return;
      }
    }
    notify('Conversation deleted.', 'success');
  };

  const requestDeleteConversation = (convId: string) => {
    setConfirmState({
      open: true,
      title: 'Delete conversation?',
      description: 'This recipe chat and all its messages will be permanently removed.',
      confirmLabel: 'Delete',
      destructive: true,
      action: () => {
        setConfirmState((s) => ({ ...s, open: false }));
        void executeDeleteConversation(convId);
      },
    });
  };

  const executeDeleteAllConversations = async () => {
    const ids = conversations.map((c) => c.id);
    setConversations([]);
    setMessagesByConv({});
    setActiveConversationId(null);
    setActiveView('home');
    if (isCloudVerified && authUser) {
      try {
        for (const id of ids) {
          await deleteConversationRemote(authUser.uid, id);
        }
      } catch {
        notify('Some conversations could not be deleted.', 'error');
        return;
      }
    } else {
      saveGuestConversations([]);
      saveGuestMessagesMap({});
    }
    notify('All conversations cleared.', 'success');
  };

  const requestClearAllChats = () => {
    setConfirmState({
      open: true,
      title: 'Clear all chat history?',
      description:
        'This will permanently delete every saved recipe conversation. This action cannot be undone.',
      confirmLabel: 'Clear All',
      destructive: true,
      action: () => {
        setConfirmState((s) => ({ ...s, open: false }));
        void executeDeleteAllConversations();
      },
    });
  };

  const handleExportChats = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Recipe AI',
      conversations: conversations.map((c) => ({
        ...c,
        messages: messagesByConv[c.id] || [],
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recipe-ai-chats-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Chat history exported.', 'success');
  };

  const recordRecipeHistory = async (recipe: StructuredRecipe) => {
    const recipeId = sanitizeId(recipe.id || recipe.recipeName.toLowerCase().replace(/\s+/g, '-'));
    const historyId = uidPart('h');
    const item: RecipeHistoryItem = {
      id: historyId,
      recipeId,
      title: recipe.recipeName.slice(0, 120),
      cuisine: recipe.cuisine.slice(0, 60),
      totalTime: recipe.totalTime.slice(0, 40),
      difficulty: recipe.difficulty,
      imageKey: recipe.imageKey || '',
      viewedAtMs: Date.now(),
    };
    const deduped = [
      item,
      ...recipeHistory.filter((h) => h.title.toLowerCase() !== item.title.toLowerCase()),
    ].slice(0, 40);
    setRecipeHistory(deduped);
    if (isCloudVerified && authUser) {
      try {
        await addHistoryRemote(authUser.uid, historyId, {
          recipeId: item.recipeId,
          title: item.title,
          cuisine: item.cuisine,
          totalTime: item.totalTime,
          difficulty: item.difficulty,
          imageKey: item.imageKey,
        });
      } catch {
        // Non-blocking history write
      }
    } else {
      saveGuestHistory(deduped);
    }
  };

  const handleToggleSaveRecipe = async (recipe: StructuredRecipe) => {
    const existing = savedRecipes.find(
      (r) => r.recipeName.toLowerCase() === recipe.recipeName.toLowerCase()
    );
    if (existing) {
      const next = savedRecipes.filter((r) => r.id !== existing.id);
      setSavedRecipes(next);
      if (isCloudVerified && authUser) {
        try {
          await removeSavedRecipeRemote(authUser.uid, existing.id);
        } catch {
          notify('Could not remove recipe from cloud.', 'error');
          return;
        }
      } else {
        saveGuestSavedRecipes(next);
      }
      notify('Removed from saved recipes.', 'info');
      return;
    }

    const newId = sanitizeId(recipe.id || uidPart('rec'));
    const saved: SavedRecipe = {
      ...recipe,
      id: newId,
      createdAtMs: Date.now(),
    };
    const next = [saved, ...savedRecipes];
    setSavedRecipes(next);
    if (isCloudVerified && authUser) {
      try {
        await saveRecipeRemote(authUser.uid, newId, recipe);
      } catch {
        notify('Could not save recipe to cloud.', 'error');
        return;
      }
    } else {
      saveGuestSavedRecipes(next);
    }
    notify(`Saved "${recipe.recipeName}"!`, 'success');
  };

  const handleViewRecipe = (recipe: StructuredRecipe) => {
    setSelectedRecipeModal(recipe);
    void recordRecipeHistory(recipe);
  };

  const handleRevisitHistory = (item: RecipeHistoryItem) => {
    const matchedSaved = savedRecipes.find(
      (r) => r.recipeName.toLowerCase() === item.title.toLowerCase()
    );
    if (matchedSaved) {
      setSelectedRecipeModal(matchedSaved);
      return;
    }
    const matchedPublished = publishedPreview.find(
      (r) => r.recipeName.toLowerCase() === item.title.toLowerCase()
    );
    if (matchedPublished) {
      setSelectedRecipeModal(matchedPublished);
      return;
    }
    void handleSendMessage({
      text: `How to make ${item.title}?`,
    });
  };

  const handleClearRecipeHistory = async () => {
    setRecipeHistory([]);
    if (isCloudVerified && authUser) {
      try {
        await clearHistoryRemote(authUser.uid);
      } catch {
        notify('Could not clear cloud recipe history.', 'error');
        return;
      }
    } else {
      saveGuestHistory([]);
    }
    notify('Recipe history cleared.', 'success');
  };

  const handleSendMessage = async (payload: ComposerPayload) => {
    const displayText =
      payload.text ||
      (payload.imageName
        ? `What dish is shown in this image (${payload.imageName}), and how can I make it?`
        : payload.attachmentName
        ? `Please review this attached recipe file: ${payload.attachmentName}`
        : '');

    if (!displayText && !payload.imageBase64) return;

    setChatError('');
    setActiveView('chat');

    let convId = activeConversationId;
    let currentConvs = conversations;
    let isBrandNewConv = false;
    let createConvPromise: Promise<void> | null = null;

    if (!convId) {
      convId = uidPart('conv');
      isBrandNewConv = true;
      const initialTitle = displayText.slice(0, 48) || 'Recipe Chat';
      const newConv: ChatConversation = {
        id: convId,
        title: initialTitle,
        lastMessagePreview: displayText.slice(0, 140),
        messageCount: 0,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
      currentConvs = [newConv, ...conversations];
      setActiveConversationId(convId);
      setConversations(currentConvs);
      if (isCloudVerified && authUser) {
        createConvPromise = createConversationRemote(authUser.uid, convId, initialTitle).catch(() => {
          notify('Could not sync new conversation to cloud.', 'error');
        });
      } else {
        saveGuestConversations(currentConvs);
      }
    }

    const userMsg: ChatMessage = {
      id: uidPart('msg'),
      role: 'user',
      content: displayText,
      hasAttachment: Boolean(payload.imageBase64 || payload.attachmentText),
      attachmentLabel: payload.imageName || payload.attachmentName || '',
      isRejection: false,
      createdAtMs: Date.now(),
    };

    const existingMsgs = messagesByConv[convId] || [];
    const updatedWithUser = [...existingMsgs, userMsg];
    const streamAiId = uidPart('msg');

    setMessagesByConv((prev) => {
      const next = { ...prev, [convId!]: updatedWithUser };
      if (!isCloudVerified) saveGuestMessagesMap(next);
      return next;
    });

    if (isCloudVerified && authUser) {
      const uid = authUser.uid;
      const targetConv = convId;
      void (createConvPromise ? createConvPromise.then(() => addMessageRemote(uid, targetConv, userMsg)) : addMessageRemote(uid, targetConv, userMsg)).catch(() => {});
    }

    setSending(true);
    setStreamingStatus('Searching approved recipe knowledge base...');

    try {
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: displayText,
          history: existingMsgs.slice(-8).map((m) => ({
            role: m.role,
            content: m.content.slice(0, 1200),
          })),
          imageBase64: payload.imageBase64,
          imageMimeType: payload.imageMimeType,
          attachmentText: payload.attachmentText,
          attachmentName: payload.attachmentName,
          preferences: {
            preferredCuisine: preferences.preferredCuisine,
            dietType: preferences.dietType,
            preferredLanguage: preferences.preferredLanguage,
            skillLevel: preferences.skillLevel,
            responseStyle: preferences.responseStyle,
            dietaryPreferences: preferences.dietaryPreferences,
            allergies: preferences.allergies,
          },
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({ error: 'Unable to get a response right now.' }));
        throw new Error(errBody.error || 'Unable to get a response right now.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let streamedText = '';
      let finalPayload: {
        isRejection: boolean;
        suggestedTitle: string;
        replyText: string;
        recipe: StructuredRecipe | null;
        imageUrls: string[];
      } | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split('\n\n');
        sseBuffer = events.pop() || '';

        for (const chunk of events) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          let evt: {
            type?: string;
            text?: string;
            error?: string;
            isRejection?: boolean;
            suggestedTitle?: string;
            replyText?: string;
            recipe?: StructuredRecipe | null;
            imageUrls?: string[];
          };
          try {
            evt = JSON.parse(jsonStr);
          } catch {
            continue;
          }

          if (evt.type === 'delta' && evt.text) {
            streamedText += evt.text;
            setStreamingStatus('');
            setMessagesByConv((prev) => ({
              ...prev,
              [convId!]: [
                ...updatedWithUser,
                {
                  id: streamAiId,
                  role: 'assistant',
                  content: streamedText,
                  isRejection: false,
                  recipeData: null,
                  createdAtMs: Date.now(),
                },
              ],
            }));
          } else if (evt.type === 'status' && evt.text) {
            setStreamingStatus(evt.text);
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Unable to get a response right now.');
          } else if (evt.type === 'done') {
            finalPayload = {
              isRejection: Boolean(evt.isRejection),
              suggestedTitle: String(evt.suggestedTitle || 'Recipe Chat'),
              replyText: String(evt.replyText || streamedText),
              recipe: evt.recipe || null,
              imageUrls: Array.isArray(evt.imageUrls)
                ? evt.imageUrls.filter((u): u is string => isValidRecipeImageSrc(u))
                : [],
            };
          }
        }
      }

      if (!finalPayload) {
        throw new Error('The response stream ended unexpectedly. Please try again.');
      }

      const recipeObj: StructuredRecipe | null = finalPayload.recipe
        ? { ...finalPayload.recipe, id: uidPart('r') }
        : null;

      const aiMsg: ChatMessage = {
        id: streamAiId,
        role: 'assistant',
        content: finalPayload.replyText,
        isRejection: finalPayload.isRejection,
        recipeData: recipeObj,
        imageUrls: finalPayload.imageUrls.length > 0 ? finalPayload.imageUrls : undefined,
        createdAtMs: Date.now(),
      };

      const finalMsgs = [...updatedWithUser, aiMsg];
      setMessagesByConv((prev) => {
        const next = { ...prev, [convId!]: finalMsgs };
        if (!isCloudVerified) saveGuestMessagesMap(next);
        return next;
      });

      const historyCandidate =
        recipeObj || (!finalPayload.isRejection ? extractRecipeFromMarkdown(finalPayload.replyText) : null);
      if (historyCandidate) {
        void recordRecipeHistory({
          ...historyCandidate,
          id: historyCandidate.id || uidPart('r'),
        });
      }

      const nextTitle =
        isBrandNewConv && finalPayload.suggestedTitle
          ? finalPayload.suggestedTitle.slice(0, 80)
          : undefined;
      const preview = (recipeObj ? recipeObj.recipeName : aiMsg.content).slice(0, 140);

      const refreshedConvs = currentConvs
        .map((c) =>
          c.id === convId
            ? {
                ...c,
                title: nextTitle || c.title,
                lastMessagePreview: preview,
                messageCount: finalMsgs.length,
                updatedAtMs: Date.now(),
              }
            : c
        )
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      setConversations(refreshedConvs);

      if (isCloudVerified && authUser) {
        const uid = authUser.uid;
        const targetConv = convId;
        const saveAi = async () => {
          if (createConvPromise) await createConvPromise;
          await addMessageRemote(uid, targetConv, aiMsg);
          await updateConversationMetaRemote(
            uid,
            targetConv,
            preview,
            finalMsgs.length,
            nextTitle
          );
        };
        void saveAi().catch(() => {});
      } else {
        saveGuestConversations(refreshedConvs);
      }

      speakText(aiMsg.content);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Network error while reaching Recipe AI. Please try again.';
      setChatError(msg);
      notify(msg, 'error');
    } finally {
      setSending(false);
      setStreamingStatus('');
    }
  };

  const initials = (profile.displayName || 'G')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white dark:bg-[#111110] text-stone-600 dark:text-stone-400">
        <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center mb-3">
          <ChefHat className="w-5 h-5" />
        </div>
        <p className="text-sm font-medium">Loading Recipe AI...</p>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-white dark:bg-[#111110] text-stone-900 dark:text-stone-100">
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        activeView={activeView}
        onSelectView={setActiveView}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => void handleSelectConversation(id)}
        onNewChat={handleNewChat}
        onRenameConversation={(id, title) => void handleRenameConversation(id, title)}
        onRequestDeleteConversation={requestDeleteConversation}
        onRequestClearHistory={requestClearAllChats}
        theme={preferences.theme}
        onToggleTheme={() => void handleToggleTheme()}
        onOpenSettings={openSettings}
        userProfile={profile}
        isSignedIn={Boolean(authUser)}
        onOpenAuth={() => setAuthModalOpen(true)}
        savedCount={savedRecipes.length}
        isAdmin={isAdmin}
      />

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Clean Single-Row Top Header */}
        <header className="h-16 px-4 sm:px-6 lg:px-10 xl:px-14 border-b border-stone-200/80 dark:border-stone-800/80 bg-white/90 dark:bg-[#111110]/90 backdrop-blur-sm flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle navigation sidebar"
              className="p-2 -ml-2 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              className="flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="w-7 h-7 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
                <ChefHat className="w-4 h-4" />
              </span>
              <span className="text-base font-bold tracking-tight text-stone-900 dark:text-stone-100">
                Recipe AI
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              aria-label={preferences.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            >
              {preferences.theme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => openSettings('personalization')}
              aria-label="Open settings"
              className="p-2 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => (authUser ? openSettings('profile') : setAuthModalOpen(true))}
              aria-label={authUser ? 'Open user profile' : 'Sign in'}
              className="ml-1 flex items-center gap-2 rounded-full cursor-pointer shrink-0"
            >
              {profile.photoURL ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-stone-200 dark:border-stone-700"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 text-xs font-semibold flex items-center justify-center border border-orange-200/70 dark:border-orange-900/60">
                  {initials}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 overflow-y-auto">
          {activeView === 'home' && (
            <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 pt-4 sm:pt-7 pb-16">
              {/* Compact Trending Recipe Banner (Hidden automatically when none are selected) */}
              <TrendingBanner
                items={trendingRecipes}
                onAskRecipe={(recipeName) =>
                  void handleSendMessage({ text: `How to make ${recipeName}?` })
                }
              />

              {/* Welcome Hero */}
              <div className="text-center max-w-3xl mx-auto mb-6 sm:mb-8">
                <div className="w-28 h-28 sm:w-32 sm:h-32 mx-auto mb-5 rounded-3xl overflow-hidden bg-white border border-stone-200/80 dark:border-stone-800 shadow-xs">
                  <img
                    src={HERO_CULINARY_MARK}
                    alt="Recipe AI ceramic cooking bowl with fresh basil and saffron spices"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <h1 className="font-editorial text-3xl sm:text-5xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight leading-[1.12] text-balance mb-3">
                  What would you like to cook today?
                </h1>
                <p className="text-base text-stone-600 dark:text-stone-400 leading-relaxed">
                  Answers strictly from our administrator-approved recipe knowledge base.
                </p>
              </div>

              {/* Primary Chat Input */}
              <div className="mb-10">
                <ChatComposer
                  disabled={sending}
                  voiceEnabled={preferences.voiceInputEnabled}
                  onSend={(p) => void handleSendMessage(p)}
                  onNotify={notify}
                />
              </div>

              {/* 4 Interactive Feature Cards */}
              <section className="mb-14">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 lg:gap-4">
                  {FEATURE_CARDS.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.title}
                        type="button"
                        onClick={() => void handleSendMessage({ text: card.prompt })}
                        className="group text-left p-5 rounded-2xl bg-[#F7F7F5] dark:bg-[#1A1A18] border border-stone-200/80 dark:border-stone-800 hover:border-orange-300 dark:hover:border-orange-700/70 transition-colors cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-xl bg-white dark:bg-stone-800 text-orange-600 dark:text-orange-400 border border-stone-200/70 dark:border-stone-700 flex items-center justify-center mb-3 group-hover:bg-orange-600 group-hover:text-white group-hover:border-orange-600 transition-colors">
                          <Icon className="w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 mb-1">
                          {card.title}
                        </h3>
                        <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                          {card.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Approved Knowledge Base Preview */}
              <section>
                <div className="flex items-end justify-between mb-4">
                  <div>
                    <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-stone-900 dark:text-stone-100">
                      Approved Knowledge Base
                    </h2>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                      Recently published recipes verified by the administrator
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveView('discover')}
                    className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Browse library →
                  </button>
                </div>
                {publishedPreview.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 lg:gap-5">
                    {publishedPreview.map((recipe) => (
                      <RecipeCard
                        key={recipe.id || recipe.recipeName}
                        recipe={recipe}
                        showImage={preferences.showFoodImages}
                        isSaved={savedRecipeNames.has(recipe.recipeName.toLowerCase())}
                        onView={handleViewRecipe}
                        onToggleSave={(r) => void handleToggleSaveRecipe(r)}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="p-6 rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 bg-[#F7F7F5]/60 dark:bg-[#1A1A18]/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
                        No approved recipes published yet.
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                        Administrators can add and publish recipes in the Admin Dashboard to populate Pinecone and Firestore.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView('admin')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      Admin Dashboard
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {activeView === 'chat' && (
            <div className="flex flex-col h-full">
              {activeConversationId && (
                <div className="px-4 sm:px-6 lg:px-10 xl:px-14 py-2.5 border-b border-stone-200/70 dark:border-stone-800/70 flex items-center justify-between gap-2 shrink-0 bg-white/80 dark:bg-[#111110]/80">
                  <p className="text-xs font-medium text-stone-600 dark:text-stone-400 truncate">
                    {conversations.find((c) => c.id === activeConversationId)?.title || 'Recipe Chat'}
                  </p>
                  <button
                    type="button"
                    onClick={() => requestDeleteConversation(activeConversationId)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-stone-500 hover:text-red-600 dark:text-stone-400 dark:hover:text-red-400 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Conversation
                  </button>
                </div>
              )}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-10 xl:px-14 py-5 sm:py-6">
                <div className="w-full space-y-6">
                  {activeMessages.length === 0 && !sending && (
                    <div className="py-16 text-center">
                      <ChefHat className="w-10 h-10 text-orange-500 mx-auto mb-3" />
                      <h2 className="font-editorial text-2xl font-semibold text-stone-900 dark:text-stone-100 mb-1.5">
                        Ready to cook?
                      </h2>
                      <p className="text-sm text-stone-500 dark:text-stone-400">
                        Ask about any approved recipe, ingredient, or available variety in our knowledge base.
                      </p>
                    </div>
                  )}

                  {activeMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`animate-fade-up flex ${
                        msg.role === 'user' ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div className="max-w-[88%] sm:max-w-[70%] lg:max-w-[58%] rounded-2xl px-4 py-3 bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-sm leading-relaxed">
                          {msg.hasAttachment && msg.attachmentLabel && (
                            <div className="flex items-center gap-1.5 text-[11px] opacity-80 mb-1.5">
                              <Paperclip className="w-3 h-3" />
                              <span className="truncate max-w-[200px]">{msg.attachmentLabel}</span>
                            </div>
                          )}
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        </div>
                      ) : (
                        <div className="w-full space-y-4">
                          <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                              <ChefHat className="w-4 h-4" />
                            </div>
                            <div className="flex-1 min-w-0 space-y-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                                  Recipe AI
                                </span>
                                {preferences.spokenResponsesEnabled && (
                                  <button
                                    type="button"
                                    onClick={() => speakText(msg.content)}
                                    aria-label="Read response aloud"
                                    className="text-stone-400 hover:text-orange-600 cursor-pointer"
                                  >
                                    <Volume2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              {msg.isRejection ? (
                                <div className="p-4 rounded-2xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-sm leading-relaxed text-orange-900 dark:text-orange-200 whitespace-pre-wrap">
                                  {msg.content}
                                </div>
                              ) : (
                                <>
                                  {preferences.showFoodImages &&
                                    Array.isArray(msg.imageUrls) &&
                                    msg.imageUrls.some((url) => !failedChatImages[url]) && (
                                      <div
                                        className={`grid gap-2.5 pb-1 ${
                                          msg.imageUrls.filter((u) => !failedChatImages[u]).length > 1
                                            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                                            : 'grid-cols-1'
                                        }`}
                                      >
                                        {msg.imageUrls
                                          .filter((url) => !failedChatImages[url])
                                          .map((url) => (
                                            <img
                                              key={url}
                                              src={url}
                                              alt=""
                                              referrerPolicy="no-referrer"
                                              loading="lazy"
                                              onError={() =>
                                                setFailedChatImages((prev) => ({
                                                  ...prev,
                                                  [url]: true,
                                                }))
                                              }
                                              className="w-full max-w-lg aspect-[16/10] sm:max-h-72 rounded-2xl object-cover border border-stone-200/70 dark:border-stone-800"
                                            />
                                          ))}
                                      </div>
                                    )}
                                  <SafeMarkdown content={msg.content} />
                                </>
                              )}

                              {!msg.isRejection &&
                                !(sending && msg.id === activeMessages[activeMessages.length - 1]?.id) &&
                                (() => {
                                  const cardRecipe =
                                    msg.recipeData || extractRecipeFromMarkdown(msg.content);
                                  if (!cardRecipe) return null;
                                  const saved = savedRecipeNames.has(
                                    cardRecipe.recipeName.toLowerCase()
                                  );
                                  return (
                                    <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-stone-200/70 dark:border-stone-800/70">
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleSaveRecipe(cardRecipe)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                                          saved
                                            ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                                            : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:border-orange-400'
                                        }`}
                                      >
                                        <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                                        {saved ? 'Saved to Cookbook' : 'Save Recipe'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleViewRecipe(cardRecipe)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:border-stone-400 transition-colors cursor-pointer"
                                      >
                                        <BookOpen className="w-3.5 h-3.5" />
                                        Open Recipe Card
                                      </button>
                                    </div>
                                  );
                                })()}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}

                  {sending && (streamingStatus || activeMessages[activeMessages.length - 1]?.role !== 'assistant') && (
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
                        <ChefHat className="w-4 h-4" />
                      </div>
                      <div className="pt-2 flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
                        <span>{streamingStatus || 'Preparing your recipe'}</span>
                        <span className="inline-flex items-center gap-1" aria-hidden="true">
                          <span className="typing-dot w-1.5 h-1.5 rounded-full bg-orange-500" />
                          <span className="typing-dot w-1.5 h-1.5 rounded-full bg-orange-500" />
                          <span className="typing-dot w-1.5 h-1.5 rounded-full bg-orange-500" />
                        </span>
                      </div>
                    </div>
                  )}

                  {chatError && (
                    <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{chatError}</span>
                    </div>
                  )}

                  <div ref={chatEndRef} />
                </div>
              </div>

              {/* Sticky Composer Footer */}
              <div className="px-4 sm:px-6 lg:px-10 xl:px-14 pt-2.5 pb-4 border-t border-stone-200/70 dark:border-stone-800/70 bg-white dark:bg-[#111110] shrink-0">
                <ChatComposer
                  disabled={sending}
                  voiceEnabled={preferences.voiceInputEnabled}
                  onSend={(p) => void handleSendMessage(p)}
                  onNotify={notify}
                />
              </div>
            </div>
          )}

          {activeView === 'discover' && (
            <DiscoverView
              preferences={preferences}
              savedRecipeNames={savedRecipeNames}
              onViewRecipe={handleViewRecipe}
              onToggleSave={(r) => void handleToggleSaveRecipe(r)}
              onNotify={notify}
              onOpenAdmin={() => setActiveView('admin')}
            />
          )}

          {activeView === 'saved' && (
            <SavedRecipesView
              recipes={savedRecipes}
              showImages={preferences.showFoodImages}
              onViewRecipe={handleViewRecipe}
              onToggleSave={(r) => void handleToggleSaveRecipe(r)}
              onExplore={() => setActiveView('discover')}
            />
          )}

          {activeView === 'history' && (
            <RecipeHistoryView
              history={recipeHistory}
              onRevisit={handleRevisitHistory}
              onClearHistory={() => {
                setConfirmState({
                  open: true,
                  title: 'Clear recipe history?',
                  description: 'Remove all previously viewed recipes from your history list.',
                  confirmLabel: 'Clear History',
                  destructive: true,
                  action: () => {
                    setConfirmState((s) => ({ ...s, open: false }));
                    void handleClearRecipeHistory();
                  },
                });
              }}
            />
          )}

          {(activeView === 'admin' || activeView === 'admin-generator') && (
            <AdminDashboard
              isSignedIn={Boolean(authUser)}
              emailVerified={Boolean(authUser?.emailVerified)}
              userEmail={authUser?.email || ''}
              userUid={authUser?.uid || ''}
              isAdmin={isAdmin}
              roleChecking={roleChecking}
              initialTab={activeView === 'admin-generator' ? 'generator' : 'recipes'}
              onTabChange={(tab) => setActiveView(tab === 'generator' ? 'admin-generator' : 'admin')}
              onOpenAuth={() => setAuthModalOpen(true)}
              onSignOut={() => void handleSignOut()}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Full Recipe Modal */}
      {selectedRecipeModal && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[2px]"
          onClick={() => setSelectedRecipeModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative w-full max-w-4xl max-h-[92dvh] overflow-y-auto rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedRecipeModal(null)}
              aria-label="Close recipe"
              className="sticky top-3 float-right mr-3 z-10 w-9 h-9 rounded-full bg-white/95 dark:bg-stone-900/95 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 flex items-center justify-center shadow cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <RecipeDetailView
              recipe={selectedRecipeModal}
              showImage={preferences.showFoodImages}
              isSaved={savedRecipeNames.has(selectedRecipeModal.recipeName.toLowerCase())}
              onToggleSave={(r) => void handleToggleSaveRecipe(r)}
              onAskInChat={(prompt) => {
                setSelectedRecipeModal(null);
                void handleSendMessage({ text: prompt });
              }}
            />
          </div>
        </div>
      )}

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        onSaveProfile={(p) => void handleSaveProfile(p)}
        preferences={preferences}
        onSavePreferences={(p) => void handleSavePreferences(p)}
        isSignedIn={Boolean(authUser)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={() => void handleSignOut()}
        onExportChats={handleExportChats}
        onRequestClearHistory={requestClearAllChats}
        onRequestDeleteAllConversations={requestClearAllChats}
      />

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onContinueAsGuest={() => notify('Continuing in Guest Mode (local storage).', 'info')}
        onNotify={notify}
      />

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        destructive={confirmState.destructive}
        onConfirm={confirmState.action}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />

      {/* Toast Notifications */}
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
