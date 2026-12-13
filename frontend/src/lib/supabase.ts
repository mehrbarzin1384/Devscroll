import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { TelegramUserContext } from './telegram';

export type FeedSource = 'github' | 'hackernews' | 'reddit';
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
  };
  tldr_bullets: string[];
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
];

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as
  | string
  | undefined;

export const isDemoMode = !SUPABASE_URL || !SUPABASE_ANON_KEY;

let cachedClient: SupabaseClient | null = null;
let cachedTelegramId: number | null = null;

export function getSupabaseClient(telegramId: number): SupabaseClient | null {
  if (isDemoMode || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return null;
  }
  if (!cachedClient || cachedTelegramId !== telegramId) {
    cachedTelegramId = telegramId;
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: {
        headers: {
          'x-telegram-id': String(telegramId),
        },
      },
    });
  }
  return cachedClient;
}

const DEMO_PROFILE_KEY = 'devscroll_demo_profile_v1';
const DEMO_INTERACTIONS_KEY = 'devscroll_demo_interactions_v1';

const DEMO_FEED_ITEMS: FeedItem[] = [
  {
    id: 'demo-1',
    external_id: 'gh:demo-1',
    source: 'github',
    title: 'astral-sh/uv',
    url: 'https://github.com/astral-sh/uv',
    discussion_url: 'https://github.com/astral-sh/uv',
    author: 'astral-sh',
    source_meta: { stars: 42500, forks: 1200, language: 'Rust' },
    tldr_bullets: [
      'Drop-in replacement for pip, virtualenv, and pip-tools written in Rust for 10-100x faster installs.',
      'Uses a global module cache with copy-on-write hardlinks to eliminate duplicate dependency downloads.',
      'Manages Python versions, lockfiles, and workspace builds from a single static binary.',
    ],
    tags: ['Python', 'Rust', 'CLI'],
    difficulty: 'intermediate',
    score: 96,
    published_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
  },
];

export async function fetchOrCreateProfile(
  user: TelegramUserContext
): Promise<UserProfile> {
  const client = getSupabaseClient(user.telegramId);
  if (!client) {
    const raw = localStorage.getItem(DEMO_PROFILE_KEY);
    if (raw) {
      return JSON.parse(raw) as UserProfile;
    }
    const fresh: UserProfile = {
      telegram_id: user.telegramId,
      username: user.username,
      first_name: user.firstName,
      preferred_tags: [],
      onboarded: false,
      tag_weights: {},
    };
    localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(fresh));
    return fresh;
  }

  const { data, error } = await client
    .from('user_profiles')
    .select('*')
    .eq('telegram_id', user.telegramId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (data) {
    return data as UserProfile;
  }

  const newProfile: UserProfile = {
    telegram_id: user.telegramId,
    username: user.username,
    first_name: user.firstName,
    preferred_tags: [],
    onboarded: false,
    tag_weights: {},
  };

  const { data: inserted, error: insertError } = await client
    .from('user_profiles')
    .upsert(newProfile, { onConflict: 'telegram_id' })
    .select()
    .single();

  if (insertError) {
    throw insertError;
  }

  return inserted as UserProfile;
}

export async function updateUserProfile(
  telegramId: number,
  patch: Partial<Pick<UserProfile, 'preferred_tags' | 'onboarded' | 'tag_weights'>>
): Promise<void> {
  const client = getSupabaseClient(telegramId);
  if (!client) {
    const raw = localStorage.getItem(DEMO_PROFILE_KEY);
    if (raw) {
      const current = JSON.parse(raw) as UserProfile;
      localStorage.setItem(
        DEMO_PROFILE_KEY,
        JSON.stringify({ ...current, ...patch })
      );
    }
    return;
  }

  const { error } = await client
    .from('user_profiles')
    .update(patch)
    .eq('telegram_id', telegramId);

  if (error) {
    throw error;
  }
}

export async function fetchFeedItems(telegramId: number): Promise<FeedItem[]> {
  const client = getSupabaseClient(telegramId);
  if (!client) {
    return DEMO_FEED_ITEMS;
  }

  const { data, error } = await client
    .from('feed_items')
    .select('*')
    .order('published_at', { ascending: false })
    .limit(120);

  if (error) {
    throw error;
  }

  return (data ?? []) as FeedItem[];
}

export async function fetchUserInteractions(
  telegramId: number
): Promise<Record<string, UserInteraction>> {
  const client = getSupabaseClient(telegramId);
  if (!client) {
    const raw = localStorage.getItem(DEMO_INTERACTIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, UserInteraction>) : {};
  }

  const { data, error } = await client
    .from('user_interactions')
    .select('item_id, liked, bookmarked, opened, skipped, dwell_ms')
    .eq('telegram_id', telegramId);

  if (error) {
    throw error;
  }

  const map: Record<string, UserInteraction> = {};
  for (const row of data ?? []) {
    map[row.item_id] = row as UserInteraction;
  }
  return map;
}

export async function upsertInteraction(
  telegramId: number,
  interaction: UserInteraction
): Promise<void> {
  const client = getSupabaseClient(telegramId);
  if (!client) {
    const raw = localStorage.getItem(DEMO_INTERACTIONS_KEY);
    const map: Record<string, UserInteraction> = raw ? JSON.parse(raw) : {};
    map[interaction.item_id] = interaction;
    localStorage.setItem(DEMO_INTERACTIONS_KEY, JSON.stringify(map));
    return;
  }

  const { error } = await client.from('user_interactions').upsert(
    {
      telegram_id: telegramId,
      item_id: interaction.item_id,
      liked: interaction.liked,
      bookmarked: interaction.bookmarked,
      opened: interaction.opened,
      skipped: interaction.skipped,
      dwell_ms: interaction.dwell_ms,
    },
    { onConflict: 'telegram_id,item_id' }
  );

  if (error) {
    throw error;
  }
}
