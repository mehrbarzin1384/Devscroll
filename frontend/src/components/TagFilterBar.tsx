import { AVAILABLE_TAGS } from '../lib/feed';
import { hapticImpact } from '../lib/telegram';

interface TagFilterBarProps {
  activeTag: string | null;
  preferredTags: string[];
  onSelectTag: (tag: string | null) => void;
}

export function TagFilterBar({
  activeTag,
  preferredTags,
  onSelectTag,
}: TagFilterBarProps) {
  const orderedTags = [
    ...preferredTags,
    ...AVAILABLE_TAGS.filter((t) => !preferredTags.includes(t)),
  ];

  const handleSelect = (tag: string | null) => {
    hapticImpact('light');
    onSelectTag(tag);
  };

  return (
    <header className="fixed top-0 inset-x-0 z-30 bg-gradient-to-b from-zinc-950 via-zinc-950/90 to-transparent pt-2.5 pb-4 px-3 pointer-events-none">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pointer-events-auto">
        <button
          type="button"
          onClick={() => handleSelect(null)}
          className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-tight transition-all border ${
            activeTag === null
              ? 'bg-gradient-to-r from-emerald-400 to-cyan-400 text-zinc-950 border-transparent shadow-[0_4px_14px_rgba(16,185,129,0.4)]'
              : 'bg-zinc-900/80 text-zinc-400 border-zinc-800 hover:text-zinc-200 backdrop-blur-md'
          }`}
        >
          For You
        </button>

        <button
          type="button"
          onClick={() => handleSelect(activeTag === 'Research' ? null : 'Research')}
          className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-tight transition-all border ${
            activeTag === 'Research'
              ? 'bg-rose-500/30 text-rose-100 border-rose-400/70 shadow-[0_4px_14px_rgba(244,63,94,0.35)]'
              : 'bg-rose-950/60 text-rose-300 border-rose-500/40 hover:text-rose-200 backdrop-blur-md'
          }`}
        >
          📄 Papers
        </button>

        {orderedTags.map((tag) => {
          const isActive = activeTag === tag;
          return (
            <button
              key={tag}
              type="button"
              onClick={() => handleSelect(isActive ? null : tag)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all border backdrop-blur-md ${
                isActive
                  ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/70 shadow-[0_0_0_1px_rgba(52,211,153,0.25)]'
                  : 'bg-zinc-900/75 text-zinc-400 border-zinc-800/90 hover:text-zinc-200'
              }`}
            >
              {tag}
            </button>
          );
        })}
      </div>
    </header>
  );
}
