import { useState } from 'react';
import {
  Bookmark,
  Compass,
  ExternalLink,
  Flame,
  GitBranch,
  Heart,
  MessageSquare,
  Share2,
  Star,
  ScrollText,
} from 'lucide-react';
import type { RankedFeedItem } from '../lib/recommender';
import type { UserInteraction } from '../lib/feed';
import { hapticImpact, openExternalUrl, shareLink } from '../lib/telegram';

interface FeedCardProps {
  item: RankedFeedItem;
  interaction?: UserInteraction;
  isFirst: boolean;
  onToggleLike: (item: RankedFeedItem) => void;
  onToggleBookmark: (item: RankedFeedItem) => void;
  onOpenItem: (item: RankedFeedItem) => void;
  onSelectTag: (tag: string) => void;
}

function formatCompactNumber(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(value);
}

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const hours = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'link';
  }
}

function SourceBadge({ item }: { item: RankedFeedItem }) {
  if (item.source === 'github') {
    const stars = item.source_meta.stars ?? 0;
    const lang = item.source_meta.language;
    return (
      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono text-emerald-200">
        <GitBranch className="w-3.5 h-3.5 text-emerald-400" />
        <span>GitHub</span>
        <span className="text-zinc-600">•</span>
        <span className="inline-flex items-center gap-1 text-amber-300">
          <Star className="w-3 h-3 fill-amber-300" />
          {formatCompactNumber(stars)}
        </span>
        {lang && (
          <>
            <span className="text-zinc-600">•</span>
            <span className="text-cyan-300">{lang}</span>
          </>
        )}
      </div>
    );
  }

  if (item.source === 'hackernews') {
    const points = item.source_meta.points ?? 0;
    return (
      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-orange-500/10 border border-orange-500/40 text-xs font-mono text-orange-300">
        <Flame className="w-3.5 h-3.5" />
        <span>Hacker News</span>
        <span className="text-orange-500/50">•</span>
        <span>▲ {formatCompactNumber(points)}</span>
      </div>
    );
  }

  if (item.source === 'arxiv') {
    const cats = item.source_meta.categories ?? [];
    return (
      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-rose-500/10 border border-rose-500/40 text-xs font-mono text-rose-300">
        <ScrollText className="w-3.5 h-3.5" />
        <span>arXiv Paper</span>
        {cats[0] && (
          <>
            <span className="text-rose-500/50">•</span>
            <span>{cats[0]}</span>
          </>
        )}
      </div>
    );
  }

  const sub = item.source_meta.subreddit ?? 'programming';
  const upvotes = item.source_meta.upvotes ?? 0;
  return (
    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-violet-500/10 border border-violet-500/40 text-violet-300 text-xs font-mono text-violet-300">
      <span>r/{sub}</span>
      <span className="text-violet-500/50">•</span>
      <span>▲ {formatCompactNumber(upvotes)}</span>
    </div>
  );
}

export function FeedCard({
  item,
  interaction,
  onToggleLike,
  onToggleBookmark,
  onOpenItem,
  onSelectTag,
}: FeedCardProps) {
  const [showFa, setShowFa] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem('devscroll_lang') === 'fa'
  );
  const hasFa = !!item.tldr_bullets_fa?.length;
  const bullets = showFa && hasFa ? item.tldr_bullets_fa! : item.tldr_bullets;
  const liked = interaction?.liked ?? false;
  const bookmarked = interaction?.bookmarked ?? false;
  const commentsCount = item.source_meta.comments;

  const handleRead = () => {
    hapticImpact('medium');
    onOpenItem(item);
    openExternalUrl(item.url);
  };

  const handleDiscussion = () => {
    if (!item.discussion_url) return;
    hapticImpact('light');
    onOpenItem(item);
    openExternalUrl(item.discussion_url);
  };

  const handleShare = () => {
    hapticImpact('light');
    shareLink(item.url, item.title);
  };

  return (
    <article
      data-item-id={item.id}
      className="relative w-full flex flex-col gap-4 px-4 py-5 rounded-3xl bg-zinc-900/60 border border-zinc-800/70 shadow-[0_10px_30px_rgba(0,0,0,0.35)] backdrop-blur-sm overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-emerald-400/50 before:to-transparent"
    >
      <div className="flex flex-col gap-3 mt-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <SourceBadge item={item} />
          <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-500">
            {item.isExploration && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                <Compass className="w-3 h-3" />
                Explore
              </span>
            )}
            <span className="capitalize px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
              {item.difficulty}
            </span>
            <span>{formatRelativeTime(item.published_at)}</span>
          </div>
        </div>

        <div>
          <h1 className="text-[21px] sm:text-2xl font-extrabold text-zinc-50 leading-snug tracking-tight line-clamp-3">
            {item.title}
          </h1>
          <div className="mt-1.5 flex items-center gap-2 text-xs font-mono text-zinc-500">
            <span className="truncate">{getHostname(item.url)}</span>
            {item.author && (
              <>
                <span>•</span>
                <span className="truncate">@{item.author}</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div>
        <div className="rounded-2xl border border-emerald-500/15 bg-gradient-to-b from-zinc-900/80 to-zinc-950/60 p-4 shadow-inner">
          <div className="flex items-center justify-between mb-3">
            <span className="font-mono text-[11px] uppercase tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 to-cyan-300 font-bold">
              TL;DR // Muse
            </span>
            <span className="flex items-center gap-2">
              {hasFa && (
                <button
                  type="button"
                  onClick={() => {
                    hapticImpact('light');
                    const next = !showFa;
                    setShowFa(next);
                    try { localStorage.setItem('devscroll_lang', next ? 'fa' : 'en'); } catch {}
                  }}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors active:scale-95 ${showFa ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200' : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-emerald-500/50'}`}
                >
                  {showFa ? 'EN' : '🇮🇷 فارسی'}
                </button>
              )}
              <span className="font-mono text-[11px] text-zinc-500">
                Signal {Math.round(item.score)}/100
              </span>
            </span>
          </div>

          <ul className="space-y-3" dir={showFa && hasFa ? 'rtl' : 'ltr'}>
            {bullets.slice(0, 3).map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="shrink-0 mt-0.5 font-mono text-[11px] font-semibold text-emerald-400/90 bg-emerald-500/10 border border-emerald-500/20 rounded px-1.5 py-0.5">
                  0{idx + 1}
                </span>
                <p className={`text-sm sm:text-[15px] text-zinc-200 leading-relaxed ${showFa && hasFa ? 'text-right' : ''}`}>
                  {bullet}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {item.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => {
                hapticImpact('light');
                onSelectTag(tag);
              }}
              className="px-2.5 py-1 rounded-full bg-zinc-800/60 border border-zinc-700/60 text-xs font-mono text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300 active:scale-95 transition-colors"
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                hapticImpact('light');
                onToggleLike(item);
              }}
              aria-label="Like item"
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-medium transition-all ${
                liked
                  ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Heart className={`w-4 h-4 ${liked ? 'fill-rose-400 text-rose-400' : ''}`} />
              <span>{liked ? 'Liked' : 'Like'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                hapticImpact('light');
                onToggleBookmark(item);
              }}
              aria-label="Bookmark item"
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-medium transition-all ${
                bookmarked
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Bookmark
                className={`w-4 h-4 ${bookmarked ? 'fill-amber-400 text-amber-400' : ''}`}
              />
            </button>

            {item.discussion_url && item.discussion_url !== item.url && (
              <button
                type="button"
                onClick={handleDiscussion}
                aria-label="Open discussion"
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-mono transition-colors"
              >
                <MessageSquare className="w-4 h-4" />
                {commentsCount !== undefined && (
                  <span>{formatCompactNumber(commentsCount)}</span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleShare}
              aria-label="Share item"
              className="inline-flex items-center justify-center p-2.5 rounded-xl border bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleRead}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-zinc-950 font-bold text-xs shadow-[0_6px_18px_rgba(16,185,129,0.35)] active:scale-95 transition-colors shrink-0"
          >
            <span>Open</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>

      </div>
    </article>
  );
}
