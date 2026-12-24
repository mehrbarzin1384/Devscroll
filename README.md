# DevScroll

A zero-cost, high-signal **Telegram Mini App** for Computer Engineering students and software developers — powered by **GitHub, Hacker News, Reddit, Muse, and Supabase**.

The feed refreshes **every 10 minutes**. There is no external AI API key:
summaries are written by Muse itself, running as a scheduled agent on
Muse's host.

## How ingestion works

Every 10 minutes the scheduled Muse run executes:

1. **Fetch** — `python scraper/main.py fetch --queue scraper/queue.json`
   pulls up to 25 items each from GitHub (new repos gaining stars +
   popular repos with recent activity), Hacker News (top 80 stories,
   ≥25 points) and 11 subreddits. Anything already in Supabase, already
   published, or already queued is deduplicated, so only genuinely new
   items land in the queue. Un-summarized backlog carries over between
   runs.
2. **Summarize** — Muse reads the queue and writes, for up to 40 items
   per run, exactly 3 TL;DR bullets, 1–3 tags from the fixed
   `ALLOWED_TAGS` list, and a difficulty level, saved as
   `scraper/summarized.json`.
3. **Publish** — `python scraper/main.py publish --input scraper/summarized.json`
   validates every summary (tag whitelist, 3 bullets, difficulty enum)
   and upserts the rows into the Supabase `feed_items` table.
   `--dry-run` validates without writing.

The Telegram bot (`bot/bot.py`) runs as a supervised, auto-restarting
service on the same host and serves the Mini App menu button.

## Setup

1. **Supabase:** Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor.
2. **Frontend:** Deploy `frontend/` (`npm install && npm run build`, output `frontend/dist`) to Cloudflare Pages or GitHub Pages with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. **Telegram Bot:** Set `TELEGRAM_BOT_TOKEN` and `WEBAPP_URL` (the deployed Mini App HTTPS URL), then run `python bot/bot.py`.
4. **Ingestion host env:** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and optionally `GITHUB_TOKEN` (raises GitHub search rate limits). See [`.env.example`](.env.example).

> **Note:** the old GitHub Actions ingest workflow
> (`.github/workflows/ingest.yml`) is superseded by the Muse-hosted
> 10-minute pipeline. The repository owner should disable it
> (GitHub → Actions → *ingest* workflow → ⋯ → *Disable workflow*) to
> avoid duplicate ingestion.
