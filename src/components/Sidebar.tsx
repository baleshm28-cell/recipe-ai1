import { useState } from 'react';
import {
  Bookmark,
  ChefHat,
  Clock,
  Compass,
  Home,
  MessageSquare,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  Trash2,
  Wand2,
  X,
  Check,
  LogIn,
} from 'lucide-react';
import type { AppView, ChatConversation, ThemeMode, UserProfile } from '../types';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  conversations: ChatConversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onRequestDeleteConversation: (id: string) => void;
  onRequestClearHistory: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: (tab?: 'profile' | 'personalization' | 'voice' | 'data') => void;
  userProfile: UserProfile;
  isSignedIn: boolean;
  onOpenAuth: () => void;
  savedCount: number;
  isAdmin?: boolean;
}

export function Sidebar({
  open,
  onCloseMobile,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onRequestDeleteConversation,
  onRequestClearHistory,
  theme,
  onToggleTheme,
  onOpenSettings,
  userProfile,
  isSignedIn,
  onOpenAuth,
  savedCount,
  isAdmin = false,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const filteredConversations = conversations.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.lastMessagePreview.toLowerCase().includes(q)
    );
  });

  const startRename = (c: ChatConversation) => {
    setEditingId(c.id);
    setEditingTitle(c.title);
  };

  const commitRename = () => {
    if (editingId && editingTitle.trim()) {
      onRenameConversation(editingId, editingTitle.trim());
    }
    setEditingId(null);
    setEditingTitle('');
  };

  const navItems: { id: AppView; label: string; icon: typeof Home; count?: number; badge?: string }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'saved', label: 'Saved Recipes', icon: Bookmark, count: savedCount },
    { id: 'history', label: 'Recipe History', icon: Clock },
    { id: 'admin', label: 'Admin Dashboard', icon: Shield, badge: isAdmin ? 'Admin' : undefined },
    { id: 'admin-generator', label: 'AI Recipe Generator', icon: Wand2, badge: isAdmin ? 'Admin' : undefined },
  ];

  const initials = (userProfile.displayName || 'G')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Sidebar navigation"
        className={`fixed lg:static inset-y-0 left-0 z-50 w-[272px] shrink-0 bg-[#F7F7F5] dark:bg-[#161614] border-r border-stone-200 dark:border-stone-800/90 flex flex-col transition-transform duration-200 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        {/* Brand Header */}
        <div className="px-4 h-16 flex items-center justify-between border-b border-stone-200/70 dark:border-stone-800/70 shrink-0">
          <button
            type="button"
            onClick={() => {
              onSelectView('home');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
              <ChefHat className="w-4 h-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap">
              Recipe AI
            </span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="p-1.5 text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 rounded-lg lg:hidden cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* New Chat + Search */}
        <div className="p-3 space-y-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Recipe Chat
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search chats"
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-[#1E1E1C] border border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
        </div>

        {/* Primary Workspace Links */}
        <nav className="px-3 pb-3 space-y-0.5 border-b border-stone-200/70 dark:border-stone-800/70 shrink-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectView(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-stone-800/90 text-orange-600 dark:text-orange-400 shadow-xs'
                    : 'text-stone-700 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/50'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                    {item.count}
                  </span>
                )}
                {item.badge && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Recent Conversations */}
        <div className="flex-1 overflow-y-auto px-3 py-3">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Recent Conversations
            </span>
            {conversations.length > 0 && (
              <button
                type="button"
                onClick={onRequestClearHistory}
                className="text-xs text-stone-400 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                title="Clear chat history"
              >
                Clear
              </button>
            )}
          </div>

          {filteredConversations.length === 0 ? (
            <p className="px-2 py-4 text-xs text-stone-400 dark:text-stone-500 leading-relaxed">
              {searchQuery
                ? 'No chats match your search.'
                : 'Your saved recipe chats will appear here.'}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {filteredConversations.map((conv) => {
                const isActive = activeView === 'chat' && activeConversationId === conv.id;
                const isEditing = editingId === conv.id;

                return (
                  <li key={conv.id} className="group relative">
                    {isEditing ? (
                      <div className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-white dark:bg-stone-800 border border-orange-300 dark:border-orange-700">
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          maxLength={100}
                          aria-label="Rename conversation"
                          className="flex-1 min-w-0 text-xs bg-transparent text-stone-900 dark:text-stone-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={commitRename}
                          aria-label="Save chat title"
                          className="p-1 text-emerald-600 hover:text-emerald-700 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div
                        className={`flex items-center gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                          isActive
                            ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                            : 'text-stone-700 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile();
                          }}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                          <span className="text-xs font-medium truncate">{conv.title}</span>
                        </button>
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={() => startRename(conv)}
                            aria-label={`Rename ${conv.title}`}
                            className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteConversation(conv.id)}
                            aria-label={`Delete ${conv.title}`}
                            className="p-1 text-stone-400 hover:text-red-600 dark:hover:text-red-400 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer Controls & Profile */}
        <div className="p-3 border-t border-stone-200/80 dark:border-stone-800/80 space-y-1.5 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleTheme}
              className="flex-1 flex items-center gap-2 px-3 py-2 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" /> Light Mode
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" /> Dark Mode
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenSettings('personalization');
                onCloseMobile();
              }}
              aria-label="Open settings"
              className="px-3 py-2 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/60 rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5" />
              Settings
            </button>
          </div>

          {isSignedIn ? (
            <button
              type="button"
              onClick={() => {
                onOpenSettings('profile');
                onCloseMobile();
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-stone-200/60 dark:hover:bg-stone-800/60 transition-colors text-left cursor-pointer"
            >
              {userProfile.photoURL ? (
                <img
                  src={userProfile.photoURL}
                  alt={userProfile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover shrink-0 border border-stone-200 dark:border-stone-700"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 text-xs font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {userProfile.displayName}
                </p>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                  {userProfile.email || 'Signed in'}
                </p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onOpenAuth();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 text-xs font-medium text-stone-800 dark:text-stone-100 transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In to Sync Data
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
