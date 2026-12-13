import WebApp from '@twa-dev/sdk';

export interface TelegramUserContext {
  telegramId: number;
  username: string | null;
  firstName: string;
  isTelegram: boolean;
}

const MOCK_USER: TelegramUserContext = {
  telegramId: 999000111,
  username: 'dev_preview',
  firstName: 'Developer',
  isTelegram: false,
};

let initialized = false;

export function initTelegramApp(): TelegramUserContext {
  const isTelegram =
    typeof window !== 'undefined' &&
    Boolean(window.Telegram?.WebApp?.initData);

  if (isTelegram && !initialized) {
    initialized = true;
    try {
      WebApp.ready();
      WebApp.expand();
      WebApp.setHeaderColor('#09090b');
      WebApp.setBackgroundColor('#09090b');
    } catch {
      // Ignore unsupported WebApp methods on older Telegram clients
    }
  }

  if (isTelegram && WebApp.initDataUnsafe?.user) {
    const user = WebApp.initDataUnsafe.user;
    return {
      telegramId: user.id,
      username: user.username ?? null,
      firstName: user.first_name || 'Developer',
      isTelegram: true,
    };
  }

  return MOCK_USER;
}

export function hapticImpact(
  style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft' = 'light'
): void {
  try {
    if (window.Telegram?.WebApp?.initData) {
      WebApp.HapticFeedback.impactOccurred(style);
    }
  } catch {
    // No-op in browser fallback
  }
}

export function hapticNotification(
  type: 'success' | 'warning' | 'error' = 'success'
): void {
  try {
    if (window.Telegram?.WebApp?.initData) {
      WebApp.HapticFeedback.notificationOccurred(type);
    }
  } catch {
    // No-op in browser fallback
  }
}

export function openExternalUrl(url: string): void {
  try {
    if (window.Telegram?.WebApp?.initData) {
      WebApp.openLink(url, { try_instant_view: false });
      return;
    }
  } catch {
    // Fallback to browser tab
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function shareLink(url: string, title: string): void {
  try {
    if (window.Telegram?.WebApp?.initData) {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`;
      WebApp.openTelegramLink(shareUrl);
      return;
    }
  } catch {
    // Fallback to navigator.share or clipboard
  }

  if (navigator.share) {
    navigator.share({ title, url }).catch(() => {});
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(url).catch(() => {});
  }
}
