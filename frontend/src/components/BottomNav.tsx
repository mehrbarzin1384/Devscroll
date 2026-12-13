import { Bookmark, Flame, SlidersHorizontal } from 'lucide-react';
import { hapticImpact } from '../lib/telegram';

interface BottomNavProps {
  bookmarkCount: number;
  isBookmarksOpen: boolean;
  onSelectFeed: () => void;
  onOpenTopics: () => void;
  onOpenBookmarks: () => void;
}

export function BottomNav({
  bookmarkCount,
  isBookmarksOpen,
  onSelectFeed,
  onOpenTopics,
  onOpenBookmarks,
}: BottomNavProps) {
  return (
    <nav className="fixed bottom-3 inset-x-0 z-40 flex justify-center px-4 pointer-events-none">
      <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-zinc-800/90 bg-zinc-900/90 backdrop-blur-xl px-2 py-1.5 shadow-2xl">
        <button
          type="button"
          onClick={() => {
            hapticImpact('light');
            onSelectFeed();
          }}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
            !isBookmarksOpen
              ? 'bg-zinc-100 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Flame className="w-3.5 h-3.5" />
          <span>Feed</span>
        </button>

        <button
          type="button"
          onClick={() => {
            hapticImpact('light');
            onOpenTopics();
          }}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Topics</span>
        </button>

        <button
          type="button"
          onClick={() => {
            hapticImpact('light');
            onOpenBookmarks();
          }}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
            isBookmarksOpen
              ? 'bg-zinc-100 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>Saved</span>
          {bookmarkCount > 0 && (
            <span
              className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                isBookmarksOpen
                  ? 'bg-zinc-950 text-zinc-100'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {bookmarkCount}
            </span>
          )}
        </button>
      </div>
    </nav>
  );
}
