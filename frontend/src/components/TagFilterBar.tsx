import { AVAILABLE_TAGS } from '../lib/supabase';
import { hapticImpact } from '../lib/telegram';

interface TagFilterBarProps {
  activeTag: string | null;
  preferredTags: string[];
  isDemoMode: boolean;
  onSelectTag: (tag: string | null) => void;
}

export function TagFilterBar({
  activeTag,
  preferredTags,
  isDemoMode,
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
              ? 'bg-zinc-100 text-zinc-950 border-zinc-100 shadow-sm'
              : 'bg-zinc-900/80 text-zinc-400 border-zinc-800 hover:text-zinc-200 backdrop-blur-md'
          }`}
        >
          For You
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
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/60'
                  : 'bg-zinc-900/75 text-zinc-400 border-zinc-800/90 hover:text-zinc-200'
              }`}
            >
              {tag}
            </button>
          );
        })}

        {isDemoMode && (
          <span className="shrink-0 ml-auto px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono text-[10px] uppercase">
            Demo
          </span>
        )}
      </div>
    </header>
  );
}
