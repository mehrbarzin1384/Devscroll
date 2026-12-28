"""DevScroll — engineering feed ingestion, summarized by Muse.

Pipeline (runs every 10 minutes on Muse's host, no external AI API):

1. ``fetch``   — pull fresh items from GitHub, Hacker News, Reddit and arXiv papers,
                 drop anything already published or already queued, and
                 write the genuinely new items to a JSON queue file.
2. Muse (the scheduled agent) reads the queue, writes a 3-bullet TL;DR,
                 1-3 tags and a difficulty for each item, and saves the
                 result as a summarized JSON file.
3. ``publish`` — validate the summarized file and merge the rows into
                 ``frontend/public/feed.json`` (newest first, deduped by
                 ``external_id``, capped). Pushing that file redeploys the
                 GitHub Pages Mini App, so there is no database at all.

Usage:
    python scraper/main.py fetch   [--queue queue.json] [--state state.json]
    python scraper/main.py publish --input summarized.json [--dry-run]
                                   [--feed frontend/public/feed.json]

Summarized file format (either shape is accepted)::

    {"items": [{"external_id": "gh:123", "source": "github", ...,
                "summary": {"tldr_bullets": ["...", "...", "..."],
                            "tldr_bullets_fa": ["...", "...", "..."],
                            "tags": ["Python"], "difficulty": "beginner"}}]}

or the same objects with ``tldr_bullets`` / ``tldr_bullets_fa`` / ``tags`` / ``difficulty``
at the top level instead of nested under ``summary``.
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import os
import sys
import time
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field, field_validator

try:  # optional: env vars may also come straight from the host
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # pragma: no cover
    pass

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
    "Hardware",
    "Quantum",
    "Research",
    "Neuroscience",
]

# subreddit -> minimum upvotes (smaller/niche subs get a lower bar)
REDDIT_SUBREDDITS: dict[str, int] = {
    "programming": 30,
    "ExperiencedDevs": 25,
    "compsci": 20,
    "rust": 20,
    "MachineLearning": 30,
    "webdev": 30,
    "devops": 20,
    "datascience": 25,
    "golang": 15,
    "typescript": 15,
    "cybersecurity": 25,
}

MAX_ITEMS_PER_SOURCE = 25
# Bound the summarizer's work per 10-minute run; anything beyond this
# stays in the queue file and is picked up by the next run.
MAX_SUMMARIES_PER_RUN = 40
HN_SCAN_LIMIT = 80
HN_MIN_POINTS = 25
REQUEST_TIMEOUT = 15.0

_HERE = Path(__file__).resolve().parent
DEFAULT_QUEUE = _HERE / "queue.json"
DEFAULT_STATE = _HERE / "state.json"
DEFAULT_FEED = _HERE.parent / "frontend" / "public" / "feed.json"
MAX_FEED_ITEMS = 300


@dataclass(slots=True)
class RawFeedItem:
    external_id: str
    source: Literal["github", "hackernews", "reddit", "arxiv"]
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


class ItemSummary(BaseModel):
    """The summary Muse writes for one queued item."""

    tldr_bullets: list[str] = Field(
        description=(
            "Exactly 3 ultra-crisp, high-signal technical bullet points "
            "(max 18 words each): what this is, how it works or why it "
            "matters, and the key takeaway for CS students and developers."
        ),
        min_length=3,
        max_length=3,
    )
    tldr_bullets_fa: list[str] = Field(
        description=(
            "Exactly 3 Persian (Farsi) TL;DR bullets mirroring tldr_bullets: "
            "natural Persian, keep technical terms/names in English where natural."
        ),
        min_length=3,
        max_length=3,
    )
    tags: list[str] = Field(
        description=(
            f"1 to 3 standardized engineering tags chosen ONLY from: "
            f"{', '.join(ALLOWED_TAGS)}"
        ),
        min_length=1,
        max_length=3,
    )
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(
        description="Technical depth of the content."
    )

    @field_validator("tags")
    @classmethod
    def _tags_must_be_allowed(cls, tags: list[str]) -> list[str]:
        invalid = [t for t in tags if t not in ALLOWED_TAGS]
        if invalid:
            raise ValueError(
                f"tags not in ALLOWED_TAGS: {invalid}; allowed: {ALLOWED_TAGS}"
            )
        return tags

    @field_validator("tldr_bullets", "tldr_bullets_fa")
    @classmethod
    def _bullets_must_be_nonempty(cls, bullets: list[str]) -> list[str]:
        cleaned = [b.strip() for b in bullets]
        if any(not b for b in cleaned):
            raise ValueError("tldr_bullets must not contain empty strings")
        return cleaned

    @field_validator("tldr_bullets_fa")
    @classmethod
    def _fa_must_be_persian(cls, bullets: list[str]) -> list[str]:
        if not any(any("\u0600" <= ch <= "\u06ff" for ch in b) for b in bullets):
            raise ValueError("tldr_bullets_fa must be written in Persian")
        return bullets


class SummarizedItem(BaseModel):
    """One publishable feed row: raw item fields + its Muse summary."""

    external_id: str
    source: Literal["github", "hackernews", "reddit", "arxiv"]
    title: str
    url: str
    discussion_url: str | None = None
    author: str | None = None
    source_meta: dict[str, Any] = Field(default_factory=dict)
    score: float = 0.0
    published_at: str
    summary: ItemSummary

    @classmethod
    def from_payload(cls, payload: dict[str, Any]) -> "SummarizedItem":
        data = dict(payload)
        if "summary" not in data:
            data["summary"] = {
                "tldr_bullets": data.pop("tldr_bullets", None),
                "tldr_bullets_fa": data.pop("tldr_bullets_fa", None),
                "tags": data.pop("tags", None),
                "difficulty": data.pop("difficulty", None),
            }
        data.pop("raw_context", None)
        return cls.model_validate(data)

    def to_row(self) -> dict[str, Any]:
        return {
            "id": self.external_id,
            "external_id": self.external_id,
            "source": self.source,
            "title": self.title,
            "url": self.url,
            "discussion_url": self.discussion_url,
            "author": self.author,
            "source_meta": self.source_meta,
            "tldr_bullets": self.summary.tldr_bullets,
            "tldr_bullets_fa": self.summary.tldr_bullets_fa,
            "tags": self.summary.tags,
            "difficulty": self.summary.difficulty,
            "score": self.score,
            "published_at": self.published_at,
        }


def _clamp_score(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return round(max(low, min(high, value)), 2)


# --------------------------------------------------------------------------
# Fetchers
# --------------------------------------------------------------------------

def _github_item(repo: dict[str, Any]) -> RawFeedItem:
    stars = int(repo.get("stargazers_count", 0))
    forks = int(repo.get("forks_count", 0))
    language = repo.get("language") or "Unknown"
    description = (repo.get("description") or "").strip()
    topics = repo.get("topics") or []
    context = (
        f"GitHub Repository: {repo.get('full_name')}\n"
        f"Language: {language} | Stars: {stars} | Forks: {forks}\n"
        f"Topics: {', '.join(topics[:8])}\n"
        f"Description: {description or 'No description provided.'}"
    )
    return RawFeedItem(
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
        score=_clamp_score(math.log10(max(stars, 1) + 1) * 24.0),
        published_at=repo.get("created_at")
        or datetime.now(timezone.utc).isoformat(),
    )


def fetch_github_trending(client: httpx.Client) -> list[RawFeedItem]:
    now = datetime.now(timezone.utc)
    headers: dict[str, str] = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "DevScrollBot/1.0",
    }
    github_token = os.getenv("GITHUB_TOKEN", "").strip()
    if github_token:
        headers["Authorization"] = f"Bearer {github_token}"

    # 1) New repos gaining traction this week.
    # 2) Established popular repos with very recent activity.
    queries = [
        {
            "q": f"created:>{(now - timedelta(days=7)).strftime('%Y-%m-%d')} stars:>25",
            "sort": "stars",
            "order": "desc",
            "per_page": str(MAX_ITEMS_PER_SOURCE),
        },
        {
            "q": f"pushed:>{(now - timedelta(days=2)).strftime('%Y-%m-%d')} stars:>500",
            "sort": "updated",
            "order": "desc",
            "per_page": str(MAX_ITEMS_PER_SOURCE),
        },
    ]

    by_id: dict[str, RawFeedItem] = {}
    for params in queries:
        try:
            resp = client.get(
                "https://api.github.com/search/repositories",
                params=params,
                headers=headers,
            )
            resp.raise_for_status()
            for repo in resp.json().get("items", []):
                item = _github_item(repo)
                by_id.setdefault(item.external_id, item)
        except Exception as exc:
            logger.warning("GitHub fetch failed (%s): %s", params["q"], exc)

    items = sorted(by_id.values(), key=lambda x: x.score, reverse=True)
    items = items[:MAX_ITEMS_PER_SOURCE]
    logger.info("Fetched %d items from GitHub", len(items))
    return items


def fetch_hackernews_top(client: httpx.Client) -> list[RawFeedItem]:
    items: list[RawFeedItem] = []
    try:
        resp = client.get("https://hacker-news.firebaseio.com/v0/topstories.json")
        resp.raise_for_status()
        story_ids: list[int] = resp.json()[:HN_SCAN_LIMIT]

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
                if not title or points < HN_MIN_POINTS:
                    continue

                hn_url = f"https://news.ycombinator.com/item?id={sid}"
                target_url = data.get("url") or hn_url
                text_snippet = (data.get("text") or "")[:600]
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
                        score=_clamp_score(
                            math.log10(max(points, 1) + 1) * 26.0
                            + math.log10(max(comments, 1) + 1) * 8.0
                        ),
                        published_at=published,
                    )
                )
            except Exception as inner_exc:
                logger.debug("Skipping HN item %s: %s", sid, inner_exc)
    except Exception as exc:
        logger.warning("Hacker News fetch failed: %s", exc)

    logger.info("Fetched %d items from Hacker News", len(items))
    return items


def _reddit_headers(client: httpx.Client) -> tuple[str, dict[str, str]]:
    """Return (base_url, headers); use OAuth when app credentials exist.

    Reddit blocks unauthenticated JSON from most datacenter IPs (403).
    With REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET set (a free "script"
    app from reddit.com/prefs/apps) we use the OAuth endpoint instead.
    """
    headers = {"User-Agent": "DevScroll/1.0 (Engineering Discovery Feed)"}
    client_id = os.getenv("REDDIT_CLIENT_ID", "").strip()
    client_secret = os.getenv("REDDIT_CLIENT_SECRET", "").strip()
    if client_id and client_secret:
        try:
            resp = client.post(
                "https://www.reddit.com/api/v1/access_token",
                data={"grant_type": "client_credentials"},
                auth=(client_id, client_secret),
                headers=headers,
            )
            resp.raise_for_status()
            token = resp.json().get("access_token")
            if token:
                headers["Authorization"] = f"Bearer {token}"
                return "https://oauth.reddit.com", headers
        except Exception as exc:
            logger.warning("Reddit OAuth failed, falling back to public: %s", exc)
    return "https://www.reddit.com", headers


def fetch_reddit_hot(client: httpx.Client) -> list[RawFeedItem]:
    base_url, headers = _reddit_headers(client)
    candidates: list[RawFeedItem] = []

    for sub, min_upvotes in REDDIT_SUBREDDITS.items():
        try:
            resp = client.get(
                f"{base_url}/r/{sub}/hot.json?limit=15",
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
                if upvotes < min_upvotes:
                    continue
                title = (post.get("title") or "").strip()
                if not title:
                    continue

                permalink = f"https://www.reddit.com{post.get('permalink', '')}"
                target_url = post.get("url") or permalink
                selftext = (post.get("selftext") or "").strip()[:700]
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
                        score=_clamp_score(
                            math.log10(max(upvotes, 1) + 1) * 24.0
                            + math.log10(max(num_comments, 1) + 1) * 7.0
                        ),
                        published_at=published,
                    )
                )
        except Exception as exc:
            logger.warning("Reddit fetch failed for r/%s: %s", sub, exc)
        time.sleep(0.6)  # be polite across 11 subreddits

    candidates.sort(key=lambda x: x.score, reverse=True)
    selected = candidates[:MAX_ITEMS_PER_SOURCE]
    logger.info("Fetched %d items from Reddit", len(selected))
    return selected


# arXiv: cool hardware / research papers (quantum hardware, emerging
# tech, neural/bio computing). Free API, no key. Capped low so papers
# feel like daily reading, not a flood.
ARXIV_MAX_ITEMS = 10
ARXIV_QUERIES: list[tuple[str, int]] = [
    # Quantum hardware: qubits, photonics, trapped ions, processors
    ('cat:quant-ph AND (abs:qubit OR abs:photonic OR abs:"trapped ion" '
     'OR abs:processor OR abs:hardware)', 4),
    # Emerging technologies / novel hardware
    ('cat:cs.ET AND (abs:hardware OR abs:chip OR abs:neuromorphic '
     'OR abs:photonic OR abs:memristor OR abs:quantum)', 3),
    # Neural / bio computing: organoids, neuromorphic, spiking, brain
    ('(cat:cs.NE OR cat:q-bio.NC) AND (abs:organoid OR abs:neuromorphic '
     'OR abs:spiking OR abs:brain OR abs:wetware)', 3),
]
_ATOM = "{http://www.w3.org/2005/Atom}"
_ARXIV_NS = "{http://arxiv.org/schemas/atom}"


def fetch_arxiv_papers(client: httpx.Client) -> list[RawFeedItem]:
    items: list[RawFeedItem] = []
    seen: set[str] = set()
    for query, limit in ARXIV_QUERIES:
        try:
            resp = client.get(
                "https://export.arxiv.org/api/query",
                params={
                    "search_query": query,
                    "start": "0",
                    "max_results": str(limit),
                    "sortBy": "submittedDate",
                    "sortOrder": "descending",
                },
                headers={"User-Agent": "DevScroll/1.0 (research feed)"},
            )
            resp.raise_for_status()
            root = ET.fromstring(resp.text)
        except Exception as exc:
            logger.warning("arXiv fetch failed (%s): %s", query, exc)
            continue
        for entry in root.findall(f"{_ATOM}entry"):
            try:
                raw_id = (entry.findtext(f"{_ATOM}id") or "").strip()
                arxiv_id = raw_id.rsplit("/abs/", 1)[-1]
                # strip version suffix v1/v2 for stable dedupe
                base_id = arxiv_id.rsplit("v", 1)[0] if arxiv_id.rsplit("v", 1)[-1].isdigit() else arxiv_id
                if not base_id or base_id in seen:
                    continue
                seen.add(base_id)
                title = " ".join((entry.findtext(f"{_ATOM}title") or "").split())
                abstract = " ".join((entry.findtext(f"{_ATOM}summary") or "").split())
                authors = [
                    (a.findtext(f"{_ATOM}name") or "").strip()
                    for a in entry.findall(f"{_ATOM}author")
                ]
                authors = [a for a in authors if a]
                categories = [
                    c.get("term", "")
                    for c in entry.findall(f"{_ATOM}category")
                    if c.get("term")
                ]
                published = (entry.findtext(f"{_ATOM}published") or "").strip()
                context = (
                    f"arXiv paper {base_id} [{', '.join(categories)}]\n"
                    f"Title: {title}\n"
                    f"Authors: {', '.join(authors[:6])}"
                    f"{' et al.' if len(authors) > 6 else ''}\n"
                    f"Abstract: {abstract[:1800]}"
                )
                items.append(RawFeedItem(
                    external_id=f"arxiv:{base_id}",
                    source="arxiv",
                    title=title,
                    url=f"https://arxiv.org/abs/{base_id}",
                    discussion_url=f"https://arxiv.org/abs/{base_id}",
                    author=", ".join(authors[:3]) or None,
                    raw_context=context,
                    source_meta={
                        "arxiv_id": base_id,
                        "categories": categories,
                        "authors": authors[:6],
                    },
                    score=62.0,
                    published_at=published or datetime.now(timezone.utc).isoformat(),
                ))
            except Exception as inner_exc:
                logger.debug("Skipping arXiv entry: %s", inner_exc)
        time.sleep(1.0)  # arXiv asks for polite pacing
    items = items[:ARXIV_MAX_ITEMS]
    logger.info("Fetched %d items from arXiv", len(items))
    return items


def _sanitize_no_proxy() -> None:
    """Drop IPv6 entries from NO_PROXY; httpx rejects them otherwise.

    Some hosts export e.g. ``NO_PROXY=localhost,::1,[::1]`` which makes
    ``httpx.Client()`` raise InvalidURL before any request is made.
    Our targets are public hosts, so IPv6 bypass entries are irrelevant.
    """
    for var in ("NO_PROXY", "no_proxy"):
        value = os.environ.get(var)
        if not value:
            continue
        kept = [
            entry.strip()
            for entry in value.split(",")
            if entry.strip() and entry.strip().count(":") < 2
        ]
        os.environ[var] = ",".join(kept)


def fetch_all_sources() -> list[RawFeedItem]:
    _sanitize_no_proxy()
    with httpx.Client(timeout=REQUEST_TIMEOUT, follow_redirects=True) as http:
        items: list[RawFeedItem] = []
        items.extend(fetch_github_trending(http))
        items.extend(fetch_hackernews_top(http))
        items.extend(fetch_reddit_hot(http))
        items.extend(fetch_arxiv_papers(http))
    # Cross-source dedupe, keep the highest-scored copy.
    by_id: dict[str, RawFeedItem] = {}
    for item in items:
        current = by_id.get(item.external_id)
        if current is None or item.score > current.score:
            by_id[item.external_id] = item
    return sorted(by_id.values(), key=lambda x: x.score, reverse=True)


# --------------------------------------------------------------------------
# State / feed.json helpers
# --------------------------------------------------------------------------

def _load_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def load_state(state_path: Path) -> dict[str, Any]:
    state = _load_json(state_path, {})
    if not isinstance(state, dict):
        state = {}
    state.setdefault("published_ids", [])
    return state


def load_feed(feed_path: Path) -> dict[str, Any]:
    """Load feed.json as {"generated_at": ..., "items": [...]}.

    Tolerates a bare list (older/hand-written files) and a missing file.
    """
    data = _load_json(feed_path, {})
    if isinstance(data, list):
        return {"generated_at": None, "items": [i for i in data if isinstance(i, dict)]}
    if isinstance(data, dict):
        items = data.get("items", [])
        return {
            "generated_at": data.get("generated_at"),
            "items": [i for i in items if isinstance(i, dict)] if isinstance(items, list) else [],
        }
    return {"generated_at": None, "items": []}


def feed_external_ids(feed_path: Path) -> set[str]:
    return {
        item["external_id"]
        for item in load_feed(feed_path)["items"]
        if item.get("external_id")
    }


# --------------------------------------------------------------------------
# Commands
# --------------------------------------------------------------------------

def cmd_fetch(args: argparse.Namespace) -> int:
    queue_path = Path(args.queue)
    state_path = Path(args.state)
    state = load_state(state_path)
    published_ids = set(state.get("published_ids", []))

    # Carry over last run's un-summarized backlog so nothing is lost.
    previous = _load_json(queue_path, {})
    backlog: list[dict[str, Any]] = []
    if isinstance(previous, dict):
        backlog = [
            item
            for item in previous.get("items", [])
            if isinstance(item, dict)
            and item.get("external_id")
            and item["external_id"] not in published_ids
        ]

    raw_items = fetch_all_sources()

    known_ids = (
        published_ids
        | {item["external_id"] for item in backlog}
        | feed_external_ids(Path(args.feed))
    )

    fresh = [item for item in raw_items if item.external_id not in known_ids]
    logger.info(
        "Fetched %d raw items -> %d new, %d carried in backlog",
        len(raw_items),
        len(fresh),
        len(backlog),
    )

    pending = backlog + [asdict(item) for item in fresh]
    pending.sort(key=lambda x: x.get("score", 0), reverse=True)

    queue = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "summarize_first_n": min(args.max_summaries, len(pending)),
        "total_pending": len(pending),
        "instructions": (
            "Summarize the first summarize_first_n items: exactly 3 English "
            "TL;DR bullets (tldr_bullets) AND exactly 3 Persian TL;DR bullets "
            "(tldr_bullets_fa, natural Persian, tech terms kept), 1-3 tags "
            "from ALLOWED_TAGS, one difficulty. Save as "
            "summarized.json, then run: python scraper/main.py publish "
            "--input summarized.json"
        ),
        "allowed_tags": ALLOWED_TAGS,
        "items": pending,
    }
    _write_json(queue_path, queue)
    logger.info(
        "Queue written to %s: %d pending, summarize first %d this run.",
        queue_path,
        len(pending),
        queue["summarize_first_n"],
    )
    return 0


def cmd_publish(args: argparse.Namespace) -> int:
    input_path = Path(args.input)
    payload = _load_json(input_path, None)
    if payload is None:
        logger.error("Could not read summarized file: %s", input_path)
        return 1
    raw_items = payload.get("items", []) if isinstance(payload, dict) else payload
    if not isinstance(raw_items, list):
        logger.error("Summarized file must be a list or an object with 'items'.")
        return 1

    rows: list[dict[str, Any]] = []
    errors = 0
    for idx, entry in enumerate(raw_items):
        try:
            rows.append(SummarizedItem.from_payload(entry).to_row())
        except Exception as exc:
            errors += 1
            logger.error("Invalid summarized item #%d: %s", idx, exc)
    if errors:
        logger.error("%d item(s) failed validation; nothing published.", errors)
        return 1
    if not rows:
        logger.info("No items to publish.")
        return 0

    feed_path = Path(args.feed)
    existing = load_feed(feed_path)["items"]
    by_id: dict[str, dict[str, Any]] = {
        item["external_id"]: item for item in existing if item.get("external_id")
    }
    for row in rows:  # fresh copy wins on re-publish
        by_id[row["external_id"]] = row
    merged = sorted(
        by_id.values(), key=lambda x: x.get("published_at", ""), reverse=True
    )[:MAX_FEED_ITEMS]
    feed = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "items": merged,
    }

    if args.dry_run:
        logger.info(
            "Dry run OK: %d row(s) validated; feed would hold %d item(s).",
            len(rows),
            len(merged),
        )
        print(json.dumps(feed, indent=2, ensure_ascii=False))
        return 0

    _write_json(feed_path, feed)

    state_path = Path(args.state)
    state = load_state(state_path)
    published = list(dict.fromkeys(state.get("published_ids", []) + [r["external_id"] for r in rows]))
    state["published_ids"] = published[-5000:]
    state["last_published_at"] = feed["generated_at"]
    _write_json(state_path, state)
    logger.info(
        "Published %d item(s); %s now holds %d item(s).",
        len(rows),
        feed_path,
        len(merged),
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="DevScroll feed ingestion")
    sub = parser.add_subparsers(dest="command")

    fetch = sub.add_parser("fetch", help="Fetch new items into a JSON queue")
    fetch.add_argument("--queue", default=str(DEFAULT_QUEUE))
    fetch.add_argument("--state", default=str(DEFAULT_STATE))
    fetch.add_argument("--max-summaries", type=int, default=MAX_SUMMARIES_PER_RUN)
    fetch.add_argument(
        "--feed",
        default=str(DEFAULT_FEED),
        help="feed.json to dedupe against (already-published items)",
    )
    fetch.set_defaults(func=cmd_fetch)

    publish = sub.add_parser("publish", help="Validate + merge summarized items into feed.json")
    publish.add_argument("--input", required=True, help="Summarized JSON file")
    publish.add_argument("--state", default=str(DEFAULT_STATE))
    publish.add_argument(
        "--feed",
        default=str(DEFAULT_FEED),
        help="feed.json to merge into (default: frontend/public/feed.json)",
    )
    publish.add_argument(
        "--dry-run", action="store_true", help="Validate only; write nothing"
    )
    publish.set_defaults(func=cmd_publish)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not hasattr(args, "func"):  # bare `python main.py` == fetch
        args = parser.parse_args(["fetch", *(argv or [])])
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
