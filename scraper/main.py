"""DevScroll — Automated Engineering Feed Scraper & Gemini 2.5 Flash Summarizer."""

from __future__ import annotations

import logging
import math
import os
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import httpx
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from supabase import Client, create_client

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("devscroll.scraper")

ALLOWED_TAGS: list[str] = [
    "Systems",
    "AI/ML",
    "Web",
    "DevOps",
    "Security",
    "Databases",
    "Rust",
    "Python",
    "TypeScript",
    "Go",
    "Open Source",
    "Architecture",
    "Frontend",
    "Backend",
    "Algorithms",
    "CLI",
    "Career",
]

REDDIT_SUBREDDITS: list[str] = [
    "programming",
    "ExperiencedDevs",
    "compsci",
    "rust",
    "MachineLearning",
]

MAX_ITEMS_PER_SOURCE = 12
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
REQUEST_TIMEOUT = 15.0


@dataclass(slots=True)
class RawFeedItem:
    external_id: str
    source: Literal["github", "hackernews", "reddit"]
    title: str
    url: str
    discussion_url: str | None
    author: str | None
    raw_context: str
    source_meta: dict[str, Any] = field(default_factory=dict)
    score: float = 0.0
    published_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


class GeminiSummary(BaseModel):
    tldr_bullets: list[str] = Field(
        description=(
            "Exactly 3 ultra-crisp, high-signal technical bullet points (max 18 words each) "
            "explaining what this is, how it works or why it matters, and the key takeaway "
            "for Computer Engineering students and software developers."
        ),
        min_length=3,
        max_length=3,
    )
    tags: list[str] = Field(
        description=(
            f"1 to 3 standardized engineering tags chosen ONLY from: {', '.join(ALLOWED_TAGS)}"
        ),
        min_length=1,
        max_length=3,
    )
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(
        description="Technical depth of the content."
    )


def _clamp_score(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return round(max(low, min(high, value)), 2)


def fetch_github_trending(client: httpx.Client) -> list[RawFeedItem]:
    since_date = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
    headers: dict[str, str] = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "DevScrollBot/1.0",
    }
    github_token = os.getenv("GITHUB_TOKEN", "").strip()
    if github_token:
        headers["Authorization"] = f"Bearer {github_token}"

    params = {
        "q": f"created:>{since_date} stars:>40",
        "sort": "stars",
        "order": "desc",
        "per_page": str(MAX_ITEMS_PER_SOURCE),
    }

    items: list[RawFeedItem] = []
    try:
        resp = client.get(
            "https://api.github.com/search/repositories",
            params=params,
            headers=headers,
        )
        resp.raise_for_status()
        repos = resp.json().get("items", [])

        for repo in repos:
            stars = int(repo.get("stargazers_count", 0))
            forks = int(repo.get("forks_count", 0))
            language = repo.get("language") or "Unknown"
            description = (repo.get("description") or "").strip()
            topics = repo.get("topics") or []
            score = _clamp_score(math.log10(max(stars, 1) + 1) * 24.0)

            context = (
                f"GitHub Repository: {repo.get('full_name')}\n"
                f"Language: {language} | Stars: {stars} | Forks: {forks}\n"
                f"Topics: {', '.join(topics[:8])}\n"
                f"Description: {description or 'No description provided.'}"
            )

            items.append(
                RawFeedItem(
                    external_id=f"gh:{repo['id']}",
                    source="github",
                    title=repo.get("full_name", "Untitled Repo"),
                    url=repo["html_url"],
                    discussion_url=repo["html_url"],
                    author=(repo.get("owner") or {}).get("login"),
                    raw_context=context,
                    source_meta={
                        "stars": stars,
                        "forks": forks,
                        "language": language,
                        "topics": topics[:5],
                    },
                    score=score,
                    published_at=repo.get("created_at")
                    or datetime.now(timezone.utc).isoformat(),
                )
            )
    except Exception as exc:
        logger.warning("GitHub fetch failed: %s", exc)

    logger.info("Fetched %d items from GitHub", len(items))
    return items


def fetch_hackernews_top(client: httpx.Client) -> list[RawFeedItem]:
    items: list[RawFeedItem] = []
    try:
        resp = client.get("https://hacker-news.firebaseio.com/v0/topstories.json")
        resp.raise_for_status()
        story_ids: list[int] = resp.json()[:45]

        for sid in story_ids:
            if len(items) >= MAX_ITEMS_PER_SOURCE:
                break
            try:
                item_resp = client.get(
                    f"https://hacker-news.firebaseio.com/v0/item/{sid}.json"
                )
                item_resp.raise_for_status()
                data = item_resp.json()
                if not data or data.get("type") != "story":
                    continue
                if data.get("dead") or data.get("deleted"):
                    continue

                points = int(data.get("score", 0))
                comments = int(data.get("descendants", 0))
                title = (data.get("title") or "").strip()
                if not title or points < 35:
                    continue

                hn_url = f"https://news.ycombinator.com/item?id={sid}"
                target_url = data.get("url") or hn_url
                text_snippet = (data.get("text") or "")[:600]

                score = _clamp_score(
                    math.log10(max(points, 1) + 1) * 26.0
                    + math.log10(max(comments, 1) + 1) * 8.0
                )

                published = datetime.fromtimestamp(
                    int(data.get("time", time.time())), tz=timezone.utc
                ).isoformat()

                context = (
                    f"Hacker News Story: {title}\n"
                    f"URL: {target_url}\n"
                    f"Points: {points} | Comments: {comments}\n"
                    f"Excerpt: {text_snippet}"
                )

                items.append(
                    RawFeedItem(
                        external_id=f"hn:{sid}",
                        source="hackernews",
                        title=title,
                        url=target_url,
                        discussion_url=hn_url,
                        author=data.get("by"),
                        raw_context=context,
                        source_meta={"points": points, "comments": comments},
                        score=score,
                        published_at=published,
                    )
                )
            except Exception as inner_exc:
                logger.debug("Skipping HN item %s: %s", sid, inner_exc)
    except Exception as exc:
        logger.warning("Hacker News fetch failed: %s", exc)

    logger.info("Fetched %d items from Hacker News", len(items))
    return items


def fetch_reddit_hot(client: httpx.Client) -> list[RawFeedItem]:
    headers = {"User-Agent": "DevScroll/1.0 (Engineering Discovery Feed)"}
    candidates: list[RawFeedItem] = []

    for sub in REDDIT_SUBREDDITS:
        try:
            resp = client.get(
                f"https://www.reddit.com/r/{sub}/hot.json?limit=8",
                headers=headers,
            )
            if resp.status_code == 429:
                logger.warning("Reddit rate-limited on r/%s", sub)
                continue
            resp.raise_for_status()
            children = resp.json().get("data", {}).get("children", [])

            for child in children:
                post = child.get("data", {})
                if post.get("stickied") or post.get("over_18"):
                    continue
                upvotes = int(post.get("ups", 0))
                num_comments = int(post.get("num_comments", 0))
                if upvotes < 30:
                    continue

                permalink = f"https://www.reddit.com{post.get('permalink', '')}"
                target_url = post.get("url") or permalink
                selftext = (post.get("selftext") or "").strip()[:700]
                title = (post.get("title") or "").strip()
                if not title:
                    continue

                score = _clamp_score(
                    math.log10(max(upvotes, 1) + 1) * 24.0
                    + math.log10(max(num_comments, 1) + 1) * 7.0
                )
                published = datetime.fromtimestamp(
                    float(post.get("created_utc", time.time())), tz=timezone.utc
                ).isoformat()

                context = (
                    f"Reddit r/{sub}: {title}\n"
                    f"Upvotes: {upvotes} | Comments: {num_comments}\n"
                    f"Body: {selftext or 'Link post'}"
                )

                candidates.append(
                    RawFeedItem(
                        external_id=f"rd:{post['id']}",
                        source="reddit",
                        title=title,
                        url=target_url,
                        discussion_url=permalink,
                        author=post.get("author"),
                        raw_context=context,
                        source_meta={
                            "subreddit": sub,
                            "upvotes": upvotes,
                            "comments": num_comments,
                        },
                        score=score,
                        published_at=published,
                    )
                )
        except Exception as exc:
            logger.warning("Reddit fetch failed for r/%s: %s", sub, exc)

    candidates.sort(key=lambda x: x.score, reverse=True)
    selected = candidates[:MAX_ITEMS_PER_SOURCE]
    logger.info("Fetched %d items from Reddit", len(selected))
    return selected


def filter_new_items(
    supabase: Client, items: list[RawFeedItem]
) -> list[RawFeedItem]:
    if not items:
        return []

    external_ids = [item.external_id for item in items]
    try:
        resp = (
            supabase.table("feed_items")
            .select("external_id")
            .in_("external_id", external_ids)
            .execute()
        )
        existing = {row["external_id"] for row in (resp.data or [])}
    except Exception as exc:
        logger.warning("Failed checking existing items, proceeding with all: %s", exc)
        existing = set()

    fresh = [item for item in items if item.external_id not in existing]
    logger.info(
        "Deduplicated %d raw items -> %d new items to summarize",
        len(items),
        len(fresh),
    )
    return fresh


def summarize_with_gemini(
    ai_client: genai.Client, item: RawFeedItem
) -> GeminiSummary | None:
    prompt = (
        "You are a senior staff engineer curating DevScroll, a high-signal discovery "
        "feed for Computer Engineering students and software developers.\n"
        "Analyze the item below and produce:\n"
        "1. Exactly 3 crisp, jargon-accurate TL;DR bullet points (no fluff, no emojis, "
        "no 'This article discusses').\n"
        f"2. 1 to 3 tags strictly from this list: {', '.join(ALLOWED_TAGS)}.\n"
        "3. Difficulty level: beginner, intermediate, or advanced.\n\n"
        f"SOURCE: {item.source.upper()}\n"
        f"CONTENT:\n{item.raw_context}"
    )

    try:
        response = ai_client.models.generate_content(
            model=GEMINI_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=GeminiSummary,
                temperature=0.2,
            ),
        )
        if not response.text:
            return None
        parsed = GeminiSummary.model_validate_json(response.text)
        valid_tags = [t for t in parsed.tags if t in ALLOWED_TAGS]
        if not valid_tags:
            valid_tags = ["Open Source" if item.source == "github" else "Architecture"]
        parsed.tags = valid_tags[:3]
        return parsed
    except Exception as exc:
        logger.warning("Gemini summarization failed for %s: %s", item.external_id, exc)
        return None


def upsert_items(supabase: Client, rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0
    try:
        supabase.table("feed_items").upsert(
            rows, on_conflict="external_id"
        ).execute()
        return len(rows)
    except Exception as exc:
        logger.error("Supabase upsert failed: %s", exc)
        return 0


def main() -> int:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    supabase_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()

    if not supabase_url or not supabase_key or not gemini_key:
        logger.error(
            "Missing required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY"
        )
        return 1

    supabase = create_client(supabase_url, supabase_key)
    ai_client = genai.Client(api_key=gemini_key)

    with httpx.Client(timeout=REQUEST_TIMEOUT, follow_redirects=True) as http_client:
        raw_items: list[RawFeedItem] = []
        raw_items.extend(fetch_github_trending(http_client))
        raw_items.extend(fetch_hackernews_top(http_client))
        raw_items.extend(fetch_reddit_hot(http_client))

    fresh_items = filter_new_items(supabase, raw_items)
    if not fresh_items:
        logger.info("No new items found. Pipeline finished cleanly.")
        return 0

    rows_to_upsert: list[dict[str, Any]] = []
    for idx, item in enumerate(fresh_items, start=1):
        logger.info(
            "[%d/%d] Summarizing %s: %s",
            idx,
            len(fresh_items),
            item.external_id,
            item.title[:60],
        )
        summary = summarize_with_gemini(ai_client, item)
        if summary is None:
            continue

        rows_to_upsert.append(
            {
                "external_id": item.external_id,
                "source": item.source,
                "title": item.title,
                "url": item.url,
                "discussion_url": item.discussion_url,
                "author": item.author,
                "source_meta": item.source_meta,
                "tldr_bullets": summary.tldr_bullets,
                "tags": summary.tags,
                "difficulty": summary.difficulty,
                "score": item.score,
                "published_at": item.published_at,
            }
        )
        # Respect Gemini free-tier 15 RPM limit (~1 request every 4.2s)
        time.sleep(4.2)

    inserted = upsert_items(supabase, rows_to_upsert)
    logger.info("Pipeline complete. Upserted %d feed items.", inserted)
    return 0


if __name__ == "__main__":
    sys.exit(main())
