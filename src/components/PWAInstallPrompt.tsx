import React, { useEffect, useRef, useState } from 'react';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { Button } from '@/components/ui/button';
import { X, Download, Share, PlusSquare, MoreVertical, Smartphone, Monitor, CheckCircle2, Sparkles } from 'lucide-react';
import { AppLogo } from '@/components/AppLogo';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';

export const PWAInstallPrompt: React.FC = () => {
  const {
    isInstalled,
    isIOS,
    isAndroid,
    hasNativePrompt,
    promptInstall,
    initialPromptVisible,
    dismissInitialPrompt,
    installModalOpen,
    setInstallModalOpen,
  } = usePWAInstall();

  // Active guide tab: default to detected platform
  const defaultTab = isIOS ? 'ios' : isAndroid ? 'android' : 'android';
  const [activeTab, setActiveTab] = useState<string>(defaultTab);

  // Slide the banner away while the page is scrolled down; bring it back on scroll up or at the top.
  const [scrolledAway, setScrolledAway] = useState(false);
  const lastTop = useRef(new WeakMap<object, number>());
  useEffect(() => {
    const onScroll = (e: Event) => {
      const t = e.target as any;
      const el: HTMLElement | null = t === document || t === window ? null : t;
      const top = el ? el.scrollTop : window.scrollY;
      const key = el ?? document;
      const prev = lastTop.current.get(key) ?? 0;
      lastTop.current.set(key, top);
      if (top < 16) setScrolledAway(false);
      else if (top - prev > 6) setScrolledAway(true);
      else if (prev - top > 6) setScrolledAway(false);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true } as any);
  }, []);

  if (isInstalled) return null;

  return (
    <>
      {/* Top install bar: stays until installed, slides away while scrolling down */}
      {initialPromptVisible && (
        <div
          data-testid="install-banner"
          aria-hidden={scrolledAway}
          className={`fixed top-0 inset-x-0 z-50 pt-[env(safe-area-inset-top)] bg-card/95 backdrop-blur-xl border-b border-border shadow-md transition-transform duration-300 ease-out motion-reduce:transition-none ${scrolledAway ? '-translate-y-full pointer-events-none' : 'translate-y-0'}`}
        >
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-3 py-2">
            <AppLogo variant="icon" size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">Install Lost Sale Insights</p>
              <p className="truncate text-xs text-muted-foreground">Add it to your home screen for one-tap access</p>
            </div>
            <Button
              onClick={() => promptInstall()}
              tabIndex={scrolledAway ? -1 : 0}
              className="h-11 shrink-0 gap-1.5 rounded-full px-4 text-sm font-semibold"
            >
              <Download className="h-4 w-4" />
              Install
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={dismissInitialPrompt}
              tabIndex={scrolledAway ? -1 : 0}
              className="h-11 w-11 shrink-0 rounded-full text-muted-foreground"
              aria-label="Hide install bar for now"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>
      )}

      {/* Universal Step-by-Step Installation Modal */}
      <Dialog open={installModalOpen} onOpenChange={setInstallModalOpen}>
        <DialogContent className="max-w-sm rounded-2xl p-5 sm:max-w-md">
          <DialogHeader className="text-left space-y-2">
            <div className="flex items-center justify-between">
              <AppLogo variant="icon" size="lg" animated />
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20">
                <Sparkles className="h-3 w-3" /> PWA Ready
              </span>
            </div>
            <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
              Install Lost Sale Insights
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Install as a standalone app on your device for instant offline access and real-time push alerts.
            </DialogDescription>
          </DialogHeader>

          {/* Quick One-Click Install if browser prompt is ready */}
          {hasNativePrompt && (
            <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-between gap-2 my-1">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-primary">Direct Installation Available</p>
                <p className="text-[11px] text-muted-foreground truncate">Click to install with 1 tap</p>
              </div>
              <Button
                size="sm"
                onClick={() => promptInstall()}
                className="h-8 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm shrink-0"
              >
                Install Now
              </Button>
            </div>
          )}

          {/* Platform Tabs */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full mt-2">
            <TabsList className="grid w-full grid-cols-3 h-8 p-0.5 rounded-lg bg-muted/60">
              <TabsTrigger value="android" className="text-[11px] rounded-md gap-1 h-7">
                <Smartphone className="h-3 w-3" /> Android
              </TabsTrigger>
              <TabsTrigger value="ios" className="text-[11px] rounded-md gap-1 h-7">
                <Share className="h-3 w-3" /> iPhone / iPad
              </TabsTrigger>
              <TabsTrigger value="desktop" className="text-[11px] rounded-md gap-1 h-7">
                <Monitor className="h-3 w-3" /> PC / Mac
              </TabsTrigger>
            </TabsList>

            {/* Android / Chrome Guide */}
            <TabsContent value="android" className="space-y-2.5 mt-3">
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  1
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Tap the <span className="font-semibold inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-background border text-foreground"><MoreVertical className="h-3 w-3" /> 3 dots menu</span> at top-right in Chrome.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  2
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Tap <span className="font-semibold text-primary inline-flex items-center gap-1 px-1 py-0.2 rounded bg-background border"><Download className="h-3 w-3" /> Install app</span> (or <span className="font-medium text-foreground">Add to Home screen</span>).
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  3
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Tap <span className="font-semibold text-primary">Install</span> to confirm. The app icon will appear directly on your home screen and app drawer!
                </div>
              </div>
            </TabsContent>

            {/* iPhone / iPad Guide */}
            <TabsContent value="ios" className="space-y-2.5 mt-3">
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  1
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Open in <span className="font-semibold text-foreground">Safari</span> and tap the <span className="font-semibold inline-flex items-center gap-1 px-1 py-0.2 rounded bg-background border text-primary"><Share className="h-3 w-3" /> Share</span> icon at the bottom.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  2
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Scroll down the share sheet and tap <span className="font-semibold inline-flex items-center gap-1 px-1 py-0.2 rounded bg-background border text-foreground"><PlusSquare className="h-3 w-3" /> Add to Home Screen</span>.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  3
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Tap <span className="font-semibold text-primary">Add</span> in the top right corner. The app will open full-screen like a native iOS app.
                </div>
              </div>
            </TabsContent>

            {/* Desktop / PC Guide */}
            <TabsContent value="desktop" className="space-y-2.5 mt-3">
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  1
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  In Chrome or Edge, look at the right end of the address bar for the <span className="font-semibold inline-flex items-center gap-1 px-1 py-0.2 rounded bg-background border text-primary"><Download className="h-3 w-3" /> Install icon</span>.
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-bold">
                  2
                </span>
                <div className="text-xs text-foreground leading-relaxed">
                  Alternatively, click browser menu (⋮) → <span className="font-semibold text-primary">Install Lost Sale Insights</span>.
                </div>
              </div>
            </TabsContent>
          </Tabs>

          <Button
            onClick={() => setInstallModalOpen(false)}
            className="w-full rounded-xl mt-3 font-medium h-9 text-xs"
          >
            Got It
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
};
