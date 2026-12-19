'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, MoreVertical, Share, Smartphone } from 'lucide-react';
import { useToast } from '@/components/ui/ToastProvider';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const subscribeStandalone = (cb: () => void) => {
  if (typeof window === 'undefined') return () => {};
  const mq = window.matchMedia('(display-mode: standalone)');
  mq.addEventListener('change', cb);
  window.addEventListener('appinstalled', cb);
  return () => {
    mq.removeEventListener('change', cb);
    window.removeEventListener('appinstalled', cb);
  };
};

const getStandaloneSnapshot = () => {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean(nav.standalone)
  );
};

export function InstallAppButton({ variant = 'card' }: { variant?: 'card' | 'compact' }) {
  const toast = useToast();
  const isInstalled = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [platformHint, setPlatformHint] = useState<'ios' | 'android'>('android');

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setJustInstalled(true);
      setShowSteps(false);
      toast.success('App Installed', 'Driver Finance icon is now on your home screen.');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [toast]);

  if (isInstalled || justInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
          setJustInstalled(true);
          toast.success('Installing App…', 'Driver Finance icon is being added to your phone.');
        }
      } catch {
        setShowSteps(true);
      }
      return;
    }

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    setPlatformHint(/iPad|iPhone|iPod/i.test(ua) ? 'ios' : 'android');
    setShowSteps((prev) => !prev);
  };

  return (
    <div
      className={
        variant === 'card'
          ? 'rounded-2xl border border-navy/20 bg-navy/5 dark:border-gold/30 dark:bg-gold/10 p-3.5 space-y-2.5'
          : 'space-y-2'
      }
    >
      <button
        type="button"
        onClick={handleInstallClick}
        className={
          variant === 'card'
            ? 'w-full flex items-center justify-between gap-3 text-left cursor-pointer'
            : 'w-full h-12 rounded-xl border border-navy/30 bg-navy/5 dark:border-gold/30 dark:bg-gold/10 px-4 flex items-center justify-center gap-2 text-sm font-bold text-navy dark:text-gold hover:bg-navy/10 cursor-pointer'
        }
      >
        {variant === 'card' ? (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-navy text-gold flex items-center justify-center shrink-0">
                <Smartphone className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink">Install Driver App</p>
                <p className="text-xs text-ink-soft">
                  {deferredPrompt
                    ? 'Tap to add icon to your phone home screen'
                    : 'Open faster like a normal app & work offline'}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-xs font-bold text-white shrink-0">
              <Download className="h-3.5 w-3.5 text-gold" />
              Install
            </span>
          </>
        ) : (
          <>
            <Download className="h-4 w-4" />
            <span>Install Driver App on Phone</span>
          </>
        )}
      </button>

      {showSteps && (
        <div className="rounded-xl border border-line bg-surface p-3 text-xs text-ink space-y-1.5">
          {platformHint === 'ios' ? (
            <>
              <p className="font-bold text-navy dark:text-gold">How to install on iPhone:</p>
              <p className="flex items-center gap-1.5 text-ink-soft">
                <Share className="h-3.5 w-3.5 text-navy dark:text-gold shrink-0" />
                1. Tap the <strong>Share</strong> icon at the bottom of Safari.
              </p>
              <p className="text-ink-soft pl-5">
                2. Tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </p>
            </>
          ) : (
            <>
              <p className="font-bold text-navy dark:text-gold">How to install on Android:</p>
              <p className="flex items-center gap-1.5 text-ink-soft">
                <MoreVertical className="h-3.5 w-3.5 text-navy dark:text-gold shrink-0" />
                1. Tap the <strong>⋮</strong> menu button at the top-right of Chrome.
              </p>
              <p className="text-ink-soft pl-5">
                2. Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
