"""DevScroll — Lightweight Telegram Bot Launcher."""

from __future__ import annotations

import logging
import os
import sys

from dotenv import load_dotenv
from telegram import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    MenuButtonWebApp,
    Update,
    WebAppInfo,
)
from telegram.ext import Application, CommandHandler, ContextTypes

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("devscroll.bot")


def _get_webapp_url() -> str:
    url = os.getenv("WEBAPP_URL", "").strip()
    if not url.startswith("https://"):
        raise ValueError("WEBAPP_URL must be a valid HTTPS URL (required by Telegram).")
    return url


async def post_init(application: Application) -> None:
    webapp_url = _get_webapp_url()
    await application.bot.set_chat_menu_button(
        menu_button=MenuButtonWebApp(
            text="DevScroll",
            web_app=WebAppInfo(url=webapp_url),
        )
    )
    logger.info("Configured Telegram MenuButtonWebApp -> %s", webapp_url)


async def start_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message:
        return

    webapp_url = _get_webapp_url()
    keyboard = InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(
                    text="Launch DevScroll Feed",
                    web_app=WebAppInfo(url=webapp_url),
                )
            ]
        ]
    )

    first_name = update.effective_user.first_name if update.effective_user else "dev"
    text = (
        f"Hey {first_name} — welcome to *DevScroll*.\n\n"
        "High-signal engineering discovery in a vertical Reels-style feed:\n"
        "• *GitHub, Hacker News & Reddit* curated every 10 minutes\n"
        "• *3-bullet Muse TL;DRs* for zero-fluff scanning\n"
        "• *Adaptive ranking* with 15% serendipity exploration\n\n"
        "Tap below or use the *DevScroll* menu button anytime."
    )
    await update.message.reply_text(
        text=text,
        parse_mode="Markdown",
        reply_markup=keyboard,
    )


async def help_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message:
        return
    await update.message.reply_text(
        "Use /start or tap the DevScroll button in the bottom-left menu to open the Mini App."
    )


def main() -> int:
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    if not token:
        logger.error("Missing TELEGRAM_BOT_TOKEN environment variable.")
        return 1

    try:
        _get_webapp_url()
    except ValueError as exc:
        logger.error("%s", exc)
        return 1

    app = Application.builder().token(token).post_init(post_init).build()
    app.add_handler(CommandHandler("start", start_command))
    app.add_handler(CommandHandler("help", help_command))

    logger.info("DevScroll bot polling started...")
    app.run_polling(allowed_updates=Update.ALL_TYPES)
    return 0


if __name__ == "__main__":
    sys.exit(main())
