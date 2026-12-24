# DevScroll

A zero-cost, high-signal **Telegram Mini App** for Computer Engineering
students and software developers — powered by **GitHub, Hacker News,
Reddit, and Muse**. There is no database and no backend server:
Telegram does not offer free backend hosting, so the whole stack is
static files plus a scheduled agent.

**Live Mini App:** https://mehrbarzin1384.github.io/Devscroll/

The feed refreshes **every 10 minutes**. There is no external AI API
key: summaries are written by Muse itself, running as a scheduled
agent on Muse's host.

## Architecture

- **Feed data** — a static [`frontend/public/feed.json`](frontend/public/feed.json)
  (newest first, deduped by `external_id`, capped at 300 items). The
  Mini App fetches it relative to the site base, so it always reads the
  latest deployed copy.
- **Frontend** — React/Vite Mini App hosted free on **GitHub Pages**
  (`.github/workflows/deploy-pages.yml` rebuilds on every push that
  touches `frontend/**`, including feed.json updates).
- **Profile / bookmarks / interactions** — stored in the browser's
  `localStorage` on the user's device. No accounts, no server state.
- **Bot** — the Telegram bot's menu button opens the Pages URL above.
  `bot/bot.py` (polling, `/start` + menu button) runs as a supervised,
  auto-restarting service on Muse's host.

## How ingestion works

Every 10 minutes the scheduled Muse run executes:

1. **Fetch** — `python scraper/main.py fetch --queue scraper/queue.json`
   pulls up to 25 items each from GitHub (new repos gaining stars +
   popular repos with recent activity), Hacker News (top 80 stories,
   ≥25 points) and 11 subreddits. Anything already in `feed.json`,
   already published, or already queued is deduplicated, so only
   genuinely new items land in the queue. Un-summarized backlog carries
   over between runs.
2. **Summarize** — Muse reads the queue and writes, for up to 40 items
   per run, exactly 3 TL;DR bullets, 1–3 tags from the fixed
   `ALLOWED_TAGS` list, and a difficulty level, saved as
   `scraper/summarized.json`.
3. **Publish** — `python scraper/main.py publish --input scraper/summarized.json`
   validates every summary (tag whitelist, 3 bullets, difficulty enum)
   and merges the rows into `frontend/public/feed.json`. `--dry-run`
   validates without writing; `--feed <path>` targets another file.
4. **Deploy** — Muse pushes the updated `feed.json`; the Pages
   workflow redeploys the Mini App with the fresh feed.

## Setup

1. **GitHub Pages:** repo **Settings → Pages → Build and deployment →
   Source: GitHub Actions**. The existing `deploy-pages.yml` workflow
   then publishes `frontend/dist` on every relevant push — no secrets
   or variables needed.
2. **Telegram Bot:** set the bot menu button (BotFather or the Bot API
   `setChatMenuButton`) to `https://mehrbarzin1384.github.io/Devscroll/`,
   and run `bot/bot.py` with `TELEGRAM_BOT_TOKEN` and
   `WEBAPP_URL=https://mehrbarzin1384.github.io/Devscroll/`.
3. **Ingestion host env:** optionally `GITHUB_TOKEN` (raises GitHub
   search rate limits) and Reddit app credentials. See
   [`.env.example`](.env.example). No database credentials exist anymore.

> **Note:** the old GitHub Actions ingest workflow
> (`.github/workflows/ingest.yml`) is superseded by the Muse-hosted
> 10-minute pipeline. The repository owner should disable it
> (GitHub → Actions → *ingest* workflow → ⋯ → *Disable workflow*) to
> avoid duplicate ingestion.
