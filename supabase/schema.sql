CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.feed_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_id TEXT NOT NULL UNIQUE,
    source TEXT NOT NULL CHECK (source IN ('github', 'hackernews', 'reddit')),
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    discussion_url TEXT,
    author TEXT,
    source_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    tldr_bullets TEXT[] NOT NULL DEFAULT '{}',
    tags TEXT[] NOT NULL DEFAULT '{}',
    difficulty TEXT NOT NULL DEFAULT 'intermediate'
        CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
    score DOUBLE PRECISION NOT NULL DEFAULT 0,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feed_items_published_at ON public.feed_items (published_at DESC);
CREATE INDEX IF NOT EXISTS idx_feed_items_score ON public.feed_items (score DESC);
CREATE INDEX IF NOT EXISTS idx_feed_items_source ON public.feed_items (source);
CREATE INDEX IF NOT EXISTS idx_feed_items_tags_gin ON public.feed_items USING GIN (tags);

CREATE TABLE IF NOT EXISTS public.user_profiles (
    telegram_id BIGINT PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    preferred_tags TEXT[] NOT NULL DEFAULT '{}',
    onboarded BOOLEAN NOT NULL DEFAULT FALSE,
    tag_weights JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_interactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    telegram_id BIGINT NOT NULL REFERENCES public.user_profiles(telegram_id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.feed_items(id) ON DELETE CASCADE,
    liked BOOLEAN NOT NULL DEFAULT FALSE,
    bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
    opened BOOLEAN NOT NULL DEFAULT FALSE,
    skipped BOOLEAN NOT NULL DEFAULT FALSE,
    dwell_ms INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_item UNIQUE (telegram_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_interactions_telegram_id ON public.user_interactions (telegram_id);
CREATE INDEX IF NOT EXISTS idx_interactions_bookmarked ON public.user_interactions (telegram_id, bookmarked)
    WHERE bookmarked = TRUE;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_feed_items_updated_at ON public.feed_items;
CREATE TRIGGER trg_feed_items_updated_at
    BEFORE UPDATE ON public.feed_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
    BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_interactions_updated_at ON public.user_interactions;
CREATE TRIGGER trg_user_interactions_updated_at
    BEFORE UPDATE ON public.user_interactions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.feed_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_interactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read feed_items" ON public.feed_items;
CREATE POLICY "Public can read feed_items"
    ON public.feed_items
    FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE OR REPLACE FUNCTION public.request_telegram_id()
RETURNS BIGINT
LANGUAGE sql
STABLE
AS $$
    SELECT NULLIF(
        (current_setting('request.headers', true)::jsonb ->> 'x-telegram-id'),
        ''
    )::BIGINT;
$$;

DROP POLICY IF EXISTS "Users can read own profile" ON public.user_profiles;
CREATE POLICY "Users can read own profile"
    ON public.user_profiles FOR SELECT TO anon, authenticated
    USING (telegram_id = public.request_telegram_id());

DROP POLICY IF EXISTS "Users can insert own profile" ON public.user_profiles;
CREATE POLICY "Users can insert own profile"
    ON public.user_profiles FOR INSERT TO anon, authenticated
    WITH CHECK (telegram_id = public.request_telegram_id());

DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
CREATE POLICY "Users can update own profile"
    ON public.user_profiles FOR UPDATE TO anon, authenticated
    USING (telegram_id = public.request_telegram_id())
    WITH CHECK (telegram_id = public.request_telegram_id());

DROP POLICY IF EXISTS "Users can read own interactions" ON public.user_interactions;
CREATE POLICY "Users can read own interactions"
    ON public.user_interactions FOR SELECT TO anon, authenticated
    USING (telegram_id = public.request_telegram_id());

DROP POLICY IF EXISTS "Users can insert own interactions" ON public.user_interactions;
CREATE POLICY "Users can insert own interactions"
    ON public.user_interactions FOR INSERT TO anon, authenticated
    WITH CHECK (telegram_id = public.request_telegram_id());

DROP POLICY IF EXISTS "Users can update own interactions" ON public.user_interactions;
CREATE POLICY "Users can update own interactions"
    ON public.user_interactions FOR UPDATE TO anon, authenticated
    USING (telegram_id = public.request_telegram_id())
    WITH CHECK (telegram_id = public.request_telegram_id());

DROP POLICY IF EXISTS "Users can delete own interactions" ON public.user_interactions;
CREATE POLICY "Users can delete own interactions"
    ON public.user_interactions FOR DELETE TO anon, authenticated
    USING (telegram_id = public.request_telegram_id());

-- Explicit role grants for PostgREST (required for sb_publishable / sb_secret keys)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.feed_items TO anon, authenticated;
GRANT ALL ON public.feed_items TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.user_profiles TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_interactions TO anon, authenticated, service_role;
