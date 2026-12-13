# DevScroll

A zero-cost, high-signal **Telegram Mini App** for Computer Engineering students and software developers — powered by **GitHub, Hacker News, Reddit, Gemini 2.5 Flash, Supabase, and GitHub Actions**.

## Step-by-Step Setup & Deployment

1. **Supabase:** Run [`supabase/schema.sql`](supabase/schema.sql) in Supabase SQL Editor.
2. **GitHub Actions:** Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` (and optional `GITHUB_TOKEN`) to **Settings → Secrets → Actions** and run [`ingest.yml`](.github/workflows/ingest.yml).
3. **Frontend:** Deploy `frontend/` (`npm install && npm run build`, output `frontend/dist`) to Cloudflare Pages or GitHub Pages with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. **Telegram Bot:** Set `TELEGRAM_BOT_TOKEN` and `WEBAPP_URL`, then run `python bot/bot.py`.
