import { useState, useEffect, useCallback } from 'react';

const DISMISS_KEY = 'pwa-install-dismissed-session';
const INSTALLED_KEY = 'pwa-installed-flag';

const readFlag = (store: 'local' | 'session', key: string) => {
  try { return (store === 'local' ? localStorage : sessionStorage).getItem(key) === '1'; } catch { return false; }
};
const writeFlag = (store: 'local' | 'session', key: string, on: boolean) => {
  try {
    const s = store === 'local' ? localStorage : sessionStorage;
    if (on) s.setItem(key, '1'); else s.removeItem(key);
  } catch { /* storage disabled */ }
};

// Module-level cache so the beforeinstallprompt event is never lost across component re-mounts
let globalDeferredPrompt: any = null;
const promptListeners = new Set<(prompt: any) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e;
    // The browser only offers install when the app is NOT installed, so an
    // earlier install on this device has been removed: ask again.
    writeFlag('local', INSTALLED_KEY, false);
    promptListeners.forEach((fn) => fn(e));
  });

  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null;
    writeFlag('local', INSTALLED_KEY, true);
    promptListeners.forEach((fn) => fn(null));
  });
}

/** True when this device installed the app earlier and the browser has not offered install again since. */
export const wasInstalledOnDevice = () => readFlag('local', INSTALLED_KEY);

export const isPWAStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    // @ts-ignore - iOS Safari standalone check
    window.navigator.standalone === true);

export const isDeviceIOS = () =>
  typeof navigator !== 'undefined' &&
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !/crios|fxios|edgios/i.test(navigator.userAgent);

/** Closing the banner hides it for this browser session only; it returns next visit until the app is installed. */
export const wasPWADismissedRecently = () => readFlag('session', DISMISS_KEY);

export const markPWADismissed = () => writeFlag('session', DISMISS_KEY, true);

export const isDeviceAndroid = () =>
  typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

export const isMobileDevice = () =>
  typeof navigator !== 'undefined' &&
  /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);

export const usePWAInstall = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(globalDeferredPrompt);
  const [isInstalled, setIsInstalled] = useState<boolean>(isPWAStandalone() || (wasInstalledOnDevice() && !globalDeferredPrompt));
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [initialPromptVisible, setInitialPromptVisible] = useState(false);

  const isIOS = isDeviceIOS();
  const isAndroid = isDeviceAndroid();
  const isMobile = isMobileDevice();

  useEffect(() => {
    const installedNow = () => isPWAStandalone() || (wasInstalledOnDevice() && !globalDeferredPrompt);
    setIsInstalled(installedNow());

    const updatePrompt = (prompt: any) => {
      setDeferredPrompt(prompt);
      setIsInstalled(installedNow());
      if (!prompt) { setInitialPromptVisible(false); return; }
      if (!isPWAStandalone() && !wasPWADismissedRecently()) {
        setInitialPromptVisible(true);
      }
    };

    promptListeners.add(updatePrompt);

    // Show install banner on mobile or when prompt is available
    if (!installedNow() && !wasPWADismissedRecently()) {
      if (globalDeferredPrompt) {
        setInitialPromptVisible(true);
      } else {
        // Show banner after brief delay on mobile devices even before native event
        const t = setTimeout(() => {
          if (!installedNow() && !wasPWADismissedRecently()) {
            setInitialPromptVisible(true);
          }
        }, isMobile ? 2500 : 5000);
        return () => {
          clearTimeout(t);
          promptListeners.delete(updatePrompt);
        };
      }
    }

    return () => {
      promptListeners.delete(updatePrompt);
    };
  }, [isIOS, isMobile]);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (isInstalled) return false;

    // 1. If native beforeinstallprompt is ready, invoke it directly
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          globalDeferredPrompt = null;
          setDeferredPrompt(null);
          setInitialPromptVisible(false);
          setInstallModalOpen(false);
          writeFlag('local', INSTALLED_KEY, true);
          setIsInstalled(true);
          return true;
        }
      } catch (err) {
        console.warn('Native prompt install failed, falling back to guide:', err);
      }
    }

    // 2. If native prompt is unavailable or was dismissed, open the visual step-by-step modal
    setInstallModalOpen(true);
    return true;
  }, [deferredPrompt, isInstalled]);

  const dismissInitialPrompt = useCallback(() => {
    setInitialPromptVisible(false);
    markPWADismissed();
  }, []);

  return {
    canInstall: !isInstalled,
    isInstalled,
    isIOS,
    isAndroid,
    isMobile,
    hasNativePrompt: !!deferredPrompt,
    promptInstall,
    initialPromptVisible,
    dismissInitialPrompt,
    installModalOpen,
    setInstallModalOpen,
    // Backward compatibility for existing references
    iosModalOpen: installModalOpen,
    setIosModalOpen: setInstallModalOpen,
  };
};
