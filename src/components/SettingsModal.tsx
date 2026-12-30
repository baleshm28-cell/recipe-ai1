import { useState, useEffect } from 'react';
import {
  User,
  SlidersHorizontal,
  Volume2,
  Database,
  X,
  Download,
  Trash2,
  LogOut,
  LogIn,
  Moon,
  Sun,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import type { UserPreferences, UserProfile } from '../types';

export type SettingsTab = 'profile' | 'personalization' | 'voice' | 'data';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  profile: UserProfile;
  onSaveProfile: (profile: UserProfile) => void;
  preferences: UserPreferences;
  onSavePreferences: (prefs: UserPreferences) => void;
  isSignedIn: boolean;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onExportChats: () => void;
  onRequestClearHistory: () => void;
  onRequestDeleteAllConversations: () => void;
}

const DIETARY_OPTIONS = [
  'High-Protein',
  'Low-Carb',
  'Gluten-Free',
  'Dairy-Free',
  'Low-Sodium',
  'Kid-Friendly',
];

const COMMON_CUISINES = [
  '',
  'Indian',
  'Italian',
  'Mexican',
  'Korean',
  'Japanese',
  'Chinese',
  'Mediterranean',
  'French',
  'Thai',
];

const LANGUAGES = [
  'English',
  'Hindi',
  'Spanish',
  'French',
  'Italian',
  'Korean',
  'Japanese',
  'Kannada',
  'Tamil',
  'Arabic',
];

export function SettingsModal({
  open,
  initialTab = 'profile',
  onClose,
  profile,
  onSaveProfile,
  preferences,
  onSavePreferences,
  isSignedIn,
  onOpenAuth,
  onSignOut,
  onExportChats,
  onRequestClearHistory,
  onRequestDeleteAllConversations,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draftProfile, setDraftProfile] = useState<UserProfile>(profile);
  const [draftPrefs, setDraftPrefs] = useState<UserPreferences>(preferences);
  const [allergyInput, setAllergyInput] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setDraftProfile(profile);
      setDraftPrefs(preferences);
      setAllergyInput('');
    }
  }, [open, initialTab, profile, preferences]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleDietary = (item: string) => {
    setDraftPrefs((prev) => {
      const exists = prev.dietaryPreferences.includes(item);
      const next = exists
        ? prev.dietaryPreferences.filter((x) => x !== item)
        : [...prev.dietaryPreferences, item].slice(0, 12);
      return { ...prev, dietaryPreferences: next };
    });
  };

  const addAllergy = () => {
    const clean = allergyInput.trim().slice(0, 40);
    if (!clean) return;
    if (!draftPrefs.allergies.includes(clean) && draftPrefs.allergies.length < 15) {
      setDraftPrefs((prev) => ({ ...prev, allergies: [...prev.allergies, clean] }));
    }
    setAllergyInput('');
  };

  const removeAllergy = (item: string) => {
    setDraftPrefs((prev) => ({
      ...prev,
      allergies: prev.allergies.filter((x) => x !== item),
    }));
  };

  const tabs: { id: SettingsTab; label: string; icon: typeof User }[] = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'personalization', label: 'Personalization', icon: SlidersHorizontal },
    { id: 'voice', label: 'Voice & Images', icon: Volume2 },
    { id: 'data', label: 'Data & Controls', icon: Database },
  ];

  const initials = (draftProfile.displayName || 'G')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-800 rounded-2xl shadow-2xl flex flex-col md:flex-row overflow-hidden animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Navigation Column (MOBIX style) */}
        <div className="md:w-56 shrink-0 bg-[#F7F7F5] dark:bg-[#151513] border-b md:border-b-0 md:border-r border-stone-200 dark:border-stone-800 p-3 sm:p-4">
          <div className="flex items-center justify-between mb-3 md:mb-4 px-1">
            <h2 id="settings-modal-title" className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Settings
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg md:hidden cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <nav className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-stone-800 text-orange-600 dark:text-orange-400 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400 hover:bg-stone-200/60 dark:hover:bg-stone-800/50'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {t.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Content Area */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-200/80 dark:border-stone-800">
            <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {tabs.find((x) => x.id === tab)?.label}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            {tab === 'profile' && (
              <>
                <div className="flex items-center gap-4 pb-5 border-b border-stone-200/80 dark:border-stone-800">
                  {draftProfile.photoURL ? (
                    <img
                      src={draftProfile.photoURL}
                      alt={draftProfile.displayName}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-full object-cover border border-stone-200 dark:border-stone-700 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-orange-100 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 text-lg font-semibold flex items-center justify-center shrink-0">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {draftProfile.displayName}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                      {isSignedIn
                        ? draftProfile.email || 'Signed in account'
                        : 'Guest Mode — saved locally in this browser'}
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={draftProfile.displayName}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, displayName: e.target.value }))
                      }
                      maxLength={80}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={draftProfile.email}
                      disabled={isSignedIn}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, email: e.target.value }))
                      }
                      maxLength={160}
                      placeholder={isSignedIn ? '' : 'Sign in to connect an email'}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Cooking Bio
                    </label>
                    <textarea
                      rows={3}
                      value={draftProfile.bio}
                      onChange={(e) => setDraftProfile((p) => ({ ...p, bio: e.target.value }))}
                      maxLength={280}
                      placeholder="Share your favorite flavors, kitchen style, or cooking goals..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 resize-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-stone-200/80 dark:border-stone-800">
                  {isSignedIn ? (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuth();
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Sign In
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onSaveProfile(draftProfile)}
                    className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors cursor-pointer"
                  >
                    Save Profile
                  </button>
                </div>
              </>
            )}

            {tab === 'personalization' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Preferred Cuisine
                    </label>
                    <select
                      value={draftPrefs.preferredCuisine}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({ ...p, preferredCuisine: e.target.value }))
                      }
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100"
                    >
                      {COMMON_CUISINES.map((c) => (
                        <option key={c || 'any'} value={c}>
                          {c || 'No preference (All cuisines)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Diet Preference
                    </label>
                    <select
                      value={draftPrefs.dietType}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          dietType: e.target.value as UserPreferences['dietType'],
                        }))
                      }
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100"
                    >
                      <option value="all">All (Veg &amp; Non-Veg)</option>
                      <option value="vegetarian">Vegetarian</option>
                      <option value="vegan">Vegan</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="non-vegetarian">Non-Vegetarian</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Preferred Language
                    </label>
                    <select
                      value={draftPrefs.preferredLanguage}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({ ...p, preferredLanguage: e.target.value }))
                      }
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                      Cooking Skill Level
                    </label>
                    <select
                      value={draftPrefs.skillLevel}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          skillLevel: e.target.value as UserPreferences['skillLevel'],
                        }))
                      }
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100"
                    >
                      <option value="beginner">Beginner</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-2">
                    Preferred Response Style
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 dark:bg-stone-900 rounded-xl">
                    {(['concise', 'detailed', 'step-by-step'] as const).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => setDraftPrefs((p) => ({ ...p, responseStyle: style }))}
                        className={`py-2 text-xs font-medium rounded-lg capitalize transition-colors cursor-pointer ${
                          draftPrefs.responseStyle === style
                            ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                            : 'text-stone-500 dark:text-stone-400'
                        }`}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-2">
                    Dietary Preferences
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {DIETARY_OPTIONS.map((item) => {
                      const active = draftPrefs.dietaryPreferences.includes(item);
                      return (
                        <button
                          key={item}
                          type="button"
                          onClick={() => toggleDietary(item)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                              : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400 hover:bg-stone-50 dark:hover:bg-stone-800'
                          }`}
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-2">
                    Ingredient Allergies
                  </label>
                  <div className="flex items-center gap-2 mb-2.5">
                    <input
                      type="text"
                      value={allergyInput}
                      onChange={(e) => setAllergyInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addAllergy();
                        }
                      }}
                      maxLength={40}
                      placeholder="e.g., peanuts, shellfish, sesame"
                      className="flex-1 px-3 py-2 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    />
                    <button
                      type="button"
                      onClick={addAllergy}
                      className="px-3.5 py-2 text-xs font-medium rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                  {draftPrefs.allergies.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-3">
                      {draftPrefs.allergies.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => removeAllergy(item)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 cursor-pointer"
                          title="Click to remove allergy"
                        >
                          {item}
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      Recipe AI will flag potential allergens, but never assumes an ingredient or packaged sauce is allergen-free. Always read product labels and check for cross-contact.
                    </span>
                  </div>
                </div>

                <div className="flex justify-end pt-4 border-t border-stone-200/80 dark:border-stone-800">
                  <button
                    type="button"
                    onClick={() => onSavePreferences(draftPrefs)}
                    className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors cursor-pointer"
                  >
                    Save Preferences
                  </button>
                </div>
              </div>
            )}

            {tab === 'voice' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between py-2 border-b border-stone-200/70 dark:border-stone-800">
                  <div>
                    <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      Voice Input
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      Show microphone dictation button in the chat composer
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftPrefs.voiceInputEnabled}
                    onClick={() =>
                      setDraftPrefs((p) => ({ ...p, voiceInputEnabled: !p.voiceInputEnabled }))
                    }
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      draftPrefs.voiceInputEnabled ? 'bg-orange-600' : 'bg-stone-300 dark:bg-stone-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        draftPrefs.voiceInputEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-stone-200/70 dark:border-stone-800">
                  <div>
                    <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      Spoken Responses
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      Read recipe replies aloud using your browser&apos;s speech synthesizer
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftPrefs.spokenResponsesEnabled}
                    onClick={() =>
                      setDraftPrefs((p) => ({
                        ...p,
                        spokenResponsesEnabled: !p.spokenResponsesEnabled,
                      }))
                    }
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      draftPrefs.spokenResponsesEnabled
                        ? 'bg-orange-600'
                        : 'bg-stone-300 dark:bg-stone-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        draftPrefs.spokenResponsesEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-stone-200/70 dark:border-stone-800">
                  <div>
                    <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      Show Food Images
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      Display curated dish photography on recipe cards and chat replies
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftPrefs.showFoodImages}
                    onClick={() =>
                      setDraftPrefs((p) => ({ ...p, showFoodImages: !p.showFoodImages }))
                    }
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      draftPrefs.showFoodImages ? 'bg-orange-600' : 'bg-stone-300 dark:bg-stone-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        draftPrefs.showFoodImages ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
                    Default Voice &amp; Recipe Language
                  </label>
                  <select
                    value={draftPrefs.preferredLanguage}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({ ...p, preferredLanguage: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-end pt-4 border-t border-stone-200/80 dark:border-stone-800">
                  <button
                    type="button"
                    onClick={() => onSavePreferences(draftPrefs)}
                    className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors cursor-pointer"
                  >
                    Save Voice &amp; Image Settings
                  </button>
                </div>
              </div>
            )}

            {tab === 'data' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-2">
                    Appearance Theme
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...draftPrefs, theme: 'light' as const };
                        setDraftPrefs(next);
                        onSavePreferences(next);
                      }}
                      className={`flex items-center justify-center gap-2 py-3 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                        draftPrefs.theme === 'light'
                          ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-300'
                          : 'border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300'
                      }`}
                    >
                      <Sun className="w-4 h-4" /> Light Mode
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...draftPrefs, theme: 'dark' as const };
                        setDraftPrefs(next);
                        onSavePreferences(next);
                      }}
                      className={`flex items-center justify-center gap-2 py-3 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                        draftPrefs.theme === 'dark'
                          ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-300'
                          : 'border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300'
                      }`}
                    >
                      <Moon className="w-4 h-4" /> Dark Mode
                    </button>
                  </div>
                </div>

                <div className="space-y-3 pt-4 border-t border-stone-200/80 dark:border-stone-800">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                        Export Chat History
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        Download your recipe conversations as a JSON file
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onExportChats}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Export
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                        Clear Chat History
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        Remove all messages from your current conversation history
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onRequestClearHistory}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                        Delete All Conversations
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        Permanently delete every saved recipe chat thread
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onRequestDeleteAllConversations}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl bg-red-600 hover:bg-red-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete All
                    </button>
                  </div>
                </div>

                {isSignedIn && (
                  <div className="pt-4 border-t border-stone-200/80 dark:border-stone-800 flex justify-end">
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-xl cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
