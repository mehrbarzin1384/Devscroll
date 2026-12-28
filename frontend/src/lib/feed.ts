import type { TelegramUserContext } from './telegram';

/**
 * DevScroll data layer — no backend, no database.
 *
 * The feed is a static `feed.json` shipped with the site and refreshed
 * every 2 hours by Muse (fetch -> summarize -> publish -> push ->
 * GitHub Pages redeploy). Profile, bookmarks and interactions live in
 * the browser's localStorage on the user's device.
 */

export type FeedSource = 'github' | 'hackernews' | 'reddit' | 'arxiv';
export type Difficulty = 'beginner' | 'intermediate' | 'advanced';

export interface FeedItem {
  id: string;
  external_id: string;
  source: FeedSource;
  title: string;
  url: string;
  discussion_url: string | null;
  author: string | null;
  source_meta: {
    stars?: number;
    forks?: number;
    language?: string;
    points?: number;
    comments?: number;
    upvotes?: number;
    subreddit?: string;
    topics?: string[];
    arxiv_id?: string;
    categories?: string[];
    authors?: string[];
  };
  tldr_bullets: string[];
  tldr_bullets_fa?: string[];
  tags: string[];
  difficulty: Difficulty;
  score: number;
  published_at: string;
}

export interface UserProfile {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  preferred_tags: string[];
  onboarded: boolean;
  tag_weights: Record<string, number>;
}

export interface UserInteraction {
  item_id: string;
  liked: boolean;
  bookmarked: boolean;
  opened: boolean;
  skipped: boolean;
  dwell_ms: number;
}

export const AVAILABLE_TAGS: string[] = [
  'Systems',
  'AI/ML',
  'Web',
  'DevOps',
  'Security',
  'Databases',
  'Rust',
  'Python',
  'TypeScript',
  'Go',
  'Open Source',
  'Architecture',
  'Frontend',
  'Backend',
  'Algorithms',
  'CLI',
  'Career',
  'Hardware',
  'Quantum',
  'Research',
  'Neuroscience',
];

const PROFILE_KEY = 'devscroll_profile_v1';
const INTERACTIONS_KEY = 'devscroll_interactions_v1';
// Keys used by the old demo mode; read once so existing users keep data.
const LEGACY_PROFILE_KEY = 'devscroll_demo_profile_v1';
const LEGACY_INTERACTIONS_KEY = 'devscroll_demo_interactions_v1';

function readLocal<T>(key: string, legacyKey: string): T | null {
  try {
    const raw = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full/blocked: keep the in-memory UI state only.
  }
}

export async function fetchOrCreateProfile(
  user: TelegramUserContext
): Promise<UserProfile> {
  const existing = readLocal<UserProfile>(PROFILE_KEY, LEGACY_PROFILE_KEY);
  if (existing) {
    return existing;
  }
  const fresh: UserProfile = {
    telegram_id: user.telegramId,
    username: user.username,
    first_name: user.firstName,
    preferred_tags: [],
    onboarded: false,
    tag_weights: {},
  };
  writeLocal(PROFILE_KEY, fresh);
  return fresh;
}

export async function updateUserProfile(
  _telegramId: number,
  patch: Partial<Pick<UserProfile, 'preferred_tags' | 'onboarded' | 'tag_weights'>>
): Promise<void> {
  const current = readLocal<UserProfile>(PROFILE_KEY, LEGACY_PROFILE_KEY);
  if (current) {
    writeLocal(PROFILE_KEY, { ...current, ...patch });
  }
}

interface FeedFile {
  generated_at?: string;
  items?: FeedItem[];
}

export async function fetchFeedItems(): Promise<FeedItem[]> {
  // BASE_URL is './' for the GitHub Pages project site, so this resolves
  // to /Devscroll/feed.json in production and /feed.json in dev.
  // Cache-bust so Telegram's webview / GitHub Pages CDN never serves a
  // stale feed after a new publish.
  const url = `${import.meta.env.BASE_URL}feed.json?v=${Date.now()}`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load feed (${response.status}).`);
  }
  const data = (await response.json()) as FeedFile | FeedItem[];
  const items = Array.isArray(data) ? data : (data.items ?? []);
  return items
    .filter((item) => item && item.external_id && item.title)
    .map((item) => ({ ...item, id: item.id ?? item.external_id }))
    .sort((a, b) => b.published_at.localeCompare(a.published_at));
}

export async function fetchUserInteractions(): Promise<
  Record<string, UserInteraction>
> {
  return (
    readLocal<Record<string, UserInteraction>>(
      INTERACTIONS_KEY,
      LEGACY_INTERACTIONS_KEY
    ) ?? {}
  );
}

export async function upsertInteraction(
  _telegramId: number,
  interaction: UserInteraction
): Promise<void> {
  const map = await fetchUserInteractions();
  map[interaction.item_id] = interaction;
  writeLocal(INTERACTIONS_KEY, map);
}
