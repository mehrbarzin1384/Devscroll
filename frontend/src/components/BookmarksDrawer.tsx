import { Bookmark, ExternalLink, Trash2, X } from 'lucide-react';
import type { FeedItem } from '../lib/supabase';
import { hapticImpact, openExternalUrl } from '../lib/telegram';

interface BookmarksDrawerProps {
  isOpen: boolean;
  bookmarkedItems: FeedItem[];
  onClose: () => void;
  onRemoveBookmark: (item: FeedItem) => void;
}

export function BookmarksDrawer({
  isOpen,
  bookmarkedItems,
  onClose,
  onRemoveBookmark,
}: BookmarksDrawerProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95 backdrop-blur-md">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-zinc-800">
        <div className="flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-amber-400 fill-amber-400" />
          <h2 className="text-base font-bold text-zinc-100">
            Saved Items ({bookmarkedItems.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            hapticImpact('light');
            onClose();
          }}
          aria-label="Close bookmarks"
          className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-24">
        {bookmarkedItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-center px-6">
            <Bookmark className="w-8 h-8 text-zinc-700 mb-3" />
            <p className="text-sm font-medium text-zinc-300">No bookmarks yet</p>
            <p className="mt-1 text-xs text-zinc-500">
              Tap the bookmark icon on any card to save deep-dives for later.
            </p>
          </div>
        ) : (
          bookmarkedItems.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-semibold text-zinc-100 leading-snug">
                  {item.title}
                </h3>
                <span className="shrink-0 font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400">
                  {item.source}
                </span>
              </div>

              {item.tldr_bullets[0] && (
                <p className="text-xs text-zinc-400 line-clamp-2">
                  {item.tldr_bullets[0]}
                </p>
              )}

              <div className="flex items-center justify-between pt-1">
                <div className="flex flex-wrap gap-1">
                  {item.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="text-[10px] font-mono text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      hapticImpact('light');
                      onRemoveBookmark(item);
                    }}
                    aria-label="Remove bookmark"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      hapticImpact('medium');
                      openExternalUrl(item.url);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold hover:bg-white"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
