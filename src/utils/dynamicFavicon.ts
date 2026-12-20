import type { ThemePalette } from '@/hooks/useClientTheme';

/** Keep the generated brand logo consistent, including when the app theme changes. */
export function updateDynamicFavicon(_palette: ThemePalette): void {
  if (typeof document === 'undefined') return;
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) {
    icon.href = '/favicon.svg';
    icon.type = 'image/svg+xml';
  }
}
