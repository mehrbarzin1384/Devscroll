import type { FeedItem, UserInteraction, UserProfile } from './supabase';

export interface RankedFeedItem extends FeedItem {
  isExploration: boolean;
  relevanceScore: number;
}

const EXPLORATION_INTERVAL = 7;
const HALF_LIFE_HOURS = 36;

export function rankFeedItems(
  items: FeedItem[],
  profile: UserProfile | null,
  interactions: Record<string, UserInteraction>,
  activeTagFilter: string | null
): RankedFeedItem[] {
  const filtered = activeTagFilter
    ? items.filter((item) => item.tags.includes(activeTagFilter))
    : items;

  const preferredSet = new Set(profile?.preferred_tags ?? []);
  const tagWeights = profile?.tag_weights ?? {};
  const nowMs = Date.now();

  const scored: RankedFeedItem[] = filtered.map((item) => {
    const ageHours = Math.max(
      0,
      (nowMs - new Date(item.published_at).getTime()) / (1000 * 60 * 60)
    );
    const recencyMultiplier = Math.pow(0.5, ageHours / HALF_LIFE_HOURS);
    let relevance = item.score * 0.45 + recencyMultiplier * 35;

    let matchesPreferred = preferredSet.size === 0;
    for (const tag of item.tags) {
      if (preferredSet.has(tag)) {
        relevance += 18;
        matchesPreferred = true;
      }
      const learnedWeight = tagWeights[tag] ?? 0;
      relevance += Math.max(-15, Math.min(25, learnedWeight * 4));
    }

    const interaction = interactions[item.id];
    if (interaction?.skipped) {
      relevance -= 45;
    } else if (interaction?.opened) {
      relevance -= 12;
    }

    return {
      ...item,
      isExploration: !matchesPreferred,
      relevanceScore: Math.round(relevance * 100) / 100,
    };
  });

  if (activeTagFilter || preferredSet.size === 0) {
    return scored.sort((a, b) => b.relevanceScore - a.relevanceScore);
  }

  const exploitPool = scored
    .filter((item) => !item.isExploration)
    .sort((a, b) => b.relevanceScore - a.relevanceScore);

  const explorePool = scored
    .filter((item) => item.isExploration)
    .sort((a, b) => b.score - a.score);

  if (explorePool.length === 0) {
    return exploitPool;
  }

  const merged: RankedFeedItem[] = [];
  let exploitIdx = 0;
  let exploreIdx = 0;

  while (exploitIdx < exploitPool.length || exploreIdx < explorePool.length) {
    const shouldInsertExplore =
      exploreIdx < explorePool.length &&
      merged.length > 0 &&
      (merged.length + 1) % EXPLORATION_INTERVAL === 0;

    if (shouldInsertExplore) {
      merged.push(explorePool[exploreIdx++]);
    } else if (exploitIdx < exploitPool.length) {
      merged.push(exploitPool[exploitIdx++]);
    } else {
      merged.push(explorePool[exploreIdx++]);
    }
  }

  return merged;
}

export function computeUpdatedTagWeights(
  currentWeights: Record<string, number>,
  tags: string[],
  delta: number
): Record<string, number> {
  const next = { ...currentWeights };
  for (const tag of tags) {
    const prev = next[tag] ?? 0;
    next[tag] = Math.round(Math.max(-5, Math.min(10, prev + delta)) * 100) / 100;
  }
  return next;
}
