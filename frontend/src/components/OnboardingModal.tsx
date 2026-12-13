import { useState } from 'react';
import { Check, Sparkles, Terminal } from 'lucide-react';
import { AVAILABLE_TAGS } from '../lib/supabase';
import { hapticImpact, hapticNotification } from '../lib/telegram';

interface OnboardingModalProps {
  initialTags: string[];
  isEditing?: boolean;
  onSave: (selectedTags: string[]) => Promise<void>;
  onClose?: () => void;
}

export function OnboardingModal({
  initialTags,
  isEditing = false,
  onSave,
  onClose,
}: OnboardingModalProps) {
  const [selected, setSelected] = useState<string[]>(
    initialTags.length > 0 ? initialTags : ['Systems', 'AI/ML', 'TypeScript']
  );
  const [saving, setSaving] = useState(false);

  const toggleTag = (tag: string) => {
    hapticImpact('light');
    setSelected((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async () => {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    hapticNotification('success');
    try {
      await onSave(selected);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/90 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/95 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs uppercase tracking-wider">
            <Terminal className="w-4 h-4" />
            <span>{isEditing ? 'Tune Feed Signal' : 'DevScroll // Init'}</span>
          </div>
          {isEditing && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-xs text-zinc-400 hover:text-zinc-200 px-2 py-1"
            >
              Cancel
            </button>
          )}
        </div>

        <h2 className="text-xl font-bold text-zinc-50 tracking-tight">
          {isEditing ? 'Update your engineering stack' : 'Pick your engineering stack'}
        </h2>
        <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
          Select at least 1 topic. Our ranker prioritizes your stack while keeping{' '}
          <span className="text-emerald-400 font-medium">15% exploration</span> for
          serendipitous discovery.
        </p>

        <div className="mt-4 flex flex-wrap gap-2 max-h-[44dvh] overflow-y-auto no-scrollbar py-1">
          {AVAILABLE_TAGS.map((tag) => {
            const active = selected.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all border ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                    : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {active && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{tag}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={selected.length === 0 || saving}
          onClick={handleSubmit}
          className="mt-5 w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-sm py-3 transition-colors"
        >
          <Sparkles className="w-4 h-4" />
          <span>
            {saving
              ? 'Calibrating Feed...'
              : isEditing
                ? `Save ${selected.length} Topics`
                : `Start Scrolling (${selected.length} selected)`}
          </span>
        </button>
      </div>
    </div>
  );
}
