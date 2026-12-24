import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import { BookmarksDrawer } from './components/BookmarksDrawer';
import { BottomNav } from './components/BottomNav';
import { FeedCard } from './components/FeedCard';
import { OnboardingModal } from './components/OnboardingModal';
import { TagFilterBar } from './components/TagFilterBar';
import {
  computeUpdatedTagWeights,
  rankFeedItems,
  type RankedFeedItem,
} from './lib/recommender';
import {
  fetchFeedItems,
  fetchOrCreateProfile,
  fetchUserInteractions,
  isDemoMode,
  updateUserProfile,
  upsertInteraction,
  type FeedItem,
  type UserInteraction,
  type UserProfile,
} from './lib/supabase';
import { initTelegramApp, type TelegramUserContext } from './lib/telegram';

export default function App() {
  const [tgUser] = useState<TelegramUserContext>(() => initTelegramApp());
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [interactions, setInteractions] = useState<
    Record<string, UserInteraction>
  >({});
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTopicsModal, setShowTopicsModal] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [loadedProfile, loadedItems, loadedInteractions] =
        await Promise.all([
          fetchOrCreateProfile(tgUser),
          fetchFeedItems(tgUser.telegramId),
          fetchUserInteractions(tgUser.telegramId),
        ]);
      setProfile(loadedProfile);
      setItems(loadedItems);
      setInteractions(loadedInteractions);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load DevScroll feed.'
      );
    } finally {
      setLoading(false);
    }
  }, [tgUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    feedContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeTag]);

  const rankedItems = useMemo(
    () => rankFeedItems(items, profile, interactions, activeTag),
    [items, profile, interactions, activeTag]
  );

  const bookmarkedItems = useMemo(
    () => items.filter((item) => interactions[item.id]?.bookmarked),
    [items, interactions]
  );

  const handleSaveTopics = async (selectedTags: string[]) => {
    if (!profile) return;
    const updated: UserProfile = {
      ...profile,
      preferred_tags: selectedTags,
      onboarded: true,
    };
    setProfile(updated);
    setShowTopicsModal(false);
    await updateUserProfile(tgUser.telegramId, {
      preferred_tags: selectedTags,
      onboarded: true,
    });
  };

  const persistInteraction = useCallback(
    async (
      item: FeedItem,
      updater: (prev: UserInteraction) => UserInteraction,
      weightDelta: number
    ) => {
      const current: UserInteraction = interactions[item.id] ?? {
        item_id: item.id,
        liked: false,
        bookmarked: false,
        opened: false,
        skipped: false,
        dwell_ms: 0,
      };
      const nextInteraction = updater(current);

      setInteractions((prev) => ({
        ...prev,
        [item.id]: nextInteraction,
      }));

      if (profile && weightDelta !== 0) {
        const nextWeights = computeUpdatedTagWeights(
          profile.tag_weights,
          item.tags,
          weightDelta
        );
        setProfile({ ...profile, tag_weights: nextWeights });
        void updateUserProfile(tgUser.telegramId, { tag_weights: nextWeights });
      }

      try {
        await upsertInteraction(tgUser.telegramId, nextInteraction);
      } catch {
        // Non-blocking optimistic UI
      }
    },
    [interactions, profile, tgUser.telegramId]
  );

  const handleToggleLike = (item: RankedFeedItem) => {
    const wasLiked = interactions[item.id]?.liked ?? false;
    void persistInteraction(
      item,
      (prev) => ({ ...prev, liked: !prev.liked }),
      wasLiked ? -0.5 : 1.0
    );
  };

  const handleToggleBookmark = (item: FeedItem) => {
    const wasBookmarked = interactions[item.id]?.bookmarked ?? false;
    void persistInteraction(
      item,
      (prev) => ({ ...prev, bookmarked: !prev.bookmarked }),
      wasBookmarked ? -0.5 : 1.2
    );
  };

  const handleOpenItem = (item: RankedFeedItem) => {
    const wasOpened = interactions[item.id]?.opened ?? false;
    void persistInteraction(
      item,
      (prev) => ({ ...prev, opened: true }),
      wasOpened ? 0 : 0.6
    );
  };

  if (loading) {
    return (
      <div className="h-[100dvh] w-full bg-zinc-950 flex flex-col items-center justify-center gap-3 px-6">
        <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center animate-pulse">
          <Terminal className="w-5 h-5 text-emerald-400" />
        </div>
        <p className="font-mono text-xs text-zinc-400 tracking-wide">
          Booting DevScroll feed...
        </p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="h-[100dvh] w-full bg-zinc-950 flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-rose-400 font-mono">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-100 text-xs font-semibold hover:bg-zinc-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const needsOnboarding = profile !== null && !profile.onboarded;

  return (
    <div className="relative h-[100dvh] w-full bg-zinc-950 text-zinc-100 overflow-hidden select-none">
      <TagFilterBar
        activeTag={activeTag}
        preferredTags={profile?.preferred_tags ?? []}
        isDemoMode={isDemoMode}
        onSelectTag={setActiveTag}
      />

      {rankedItems.length === 0 ? (
        <div className="h-[100dvh] w-full flex flex-col items-center justify-center px-6 text-center">
          <p className="text-base font-semibold text-zinc-200">
            No items for #{activeTag} yet
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            New engineering posts are ingested every 10 minutes.
          </p>
          <button
            type="button"
            onClick={() => setActiveTag(null)}
            className="mt-4 px-4 py-2 rounded-xl bg-zinc-100 text-zinc-950 text-xs font-semibold"
          >
            Back to For You
          </button>
        </div>
      ) : (
        <main
          ref={feedContainerRef}
          className="h-[100dvh] w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        >
          {rankedItems.map((item, idx) => (
            <FeedCard
              key={item.id}
              item={item}
              interaction={interactions[item.id]}
              isFirst={idx === 0}
              onToggleLike={handleToggleLike}
              onToggleBookmark={handleToggleBookmark}
              onOpenItem={handleOpenItem}
              onSelectTag={(tag) => setActiveTag(tag)}
            />
          ))}
        </main>
      )}

      <BottomNav
        bookmarkCount={bookmarkedItems.length}
        isBookmarksOpen={showBookmarks}
        onSelectFeed={() => setShowBookmarks(false)}
        onOpenTopics={() => setShowTopicsModal(true)}
        onOpenBookmarks={() => setShowBookmarks(true)}
      />

      <BookmarksDrawer
        isOpen={showBookmarks}
        bookmarkedItems={bookmarkedItems}
        onClose={() => setShowBookmarks(false)}
        onRemoveBookmark={handleToggleBookmark}
      />

      {(needsOnboarding || showTopicsModal) && (
        <OnboardingModal
          initialTags={profile?.preferred_tags ?? []}
          isEditing={!needsOnboarding}
          onSave={handleSaveTopics}
          onClose={
            needsOnboarding ? undefined : () => setShowTopicsModal(false)
          }
        />
      )}
    </div>
  );
}
