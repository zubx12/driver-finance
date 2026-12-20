'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Bell, BellOff, BellRing, CheckCircle2, Loader2 } from 'lucide-react';
import { useToast } from '@/components/ui/ToastProvider';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const subscribeNothing = () => () => {};

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function waitForActiveWorker(reg: ServiceWorkerRegistration): Promise<void> {
  if (reg.active?.state === 'activated') return;
  const target = reg.installing ?? reg.waiting ?? reg.active;
  if (!target) {
    throw new Error('Notification service could not start on this device.');
  }
  if (target.state === 'activated') return;

  await withTimeout(
    new Promise<void>((resolve, reject) => {
      const onChange = () => {
        if (target.state === 'activated') {
          target.removeEventListener('statechange', onChange);
          resolve();
        } else if (target.state === 'redundant') {
          target.removeEventListener('statechange', onChange);
          reject(new Error('Notification service failed to activate.'));
        }
      };
      target.addEventListener('statechange', onChange);
    }),
    10_000,
    'Notification setup timed out. Please refresh and try again.'
  );
}

const SW_SCOPE = '/driver';

async function getPushRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  return (
    (await navigator.serviceWorker.getRegistration(SW_SCOPE)) ??
    (await navigator.serviceWorker.getRegistration('/driver/'))
  );
}

function getPushSupportSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
  );
}

export function PushReminderOptIn({ variant = 'profile' }: { variant?: 'home' | 'profile' }) {
  const toast = useToast();
  const supported = useSyncExternalStore(subscribeNothing, getPushSupportSnapshot, () => false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    const perm = Notification.permission;

    getPushRegistration()
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => {
        if (!active) return;
        setPermission(perm);
        setSubscribed(Boolean(sub));
      })
      .catch(() => {
        if (active) setPermission(perm);
      });

    return () => {
      active = false;
    };
  }, [supported]);

  if (!supported || dismissed) return null;

  // On Home, only show a subtle prompt if notifications aren't enabled yet and not permanently denied.
  if (variant === 'home' && (subscribed || permission === 'denied')) {
    return null;
  }

  const enablePush = async () => {
    if (busy) return;
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) return;

    setBusy(true);
    try {
      const result = await withTimeout(
        Notification.requestPermission(),
        15_000,
        'Permission prompt timed out. Tap the lock/bell icon in your browser bar to allow notifications.'
      );
      setPermission(result);
      if (result !== 'granted') {
        toast.error(
          'Notifications Blocked',
          'Allow notifications in browser settings to receive missing-ride alerts.'
        );
        return;
      }

      const reg = await withTimeout(
        navigator.serviceWorker.register('/push-sw.js', { scope: SW_SCOPE }),
        10_000,
        'Could not register notification worker.'
      );
      await waitForActiveWorker(reg);

      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await withTimeout(
          reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey),
          }),
          12_000,
          'Push service did not respond. Check internet connection and try again.'
        ));

      const res = await fetch('/api/driver/push-subscription', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || 'Could not save reminder subscription.');
      }

      setSubscribed(true);
      toast.success(
        'Phone Reminders Enabled',
        'You will get a reminder on your phone if rides are missing.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      toast.error(
        'Could Not Enable Reminders',
        msg || 'Make sure you are connected to the internet and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const disablePush = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const reg = await getPushRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/driver/push-subscription', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setSubscribed(false);
      toast.info('Reminders Turned Off', 'You can turn phone reminders back on anytime.');
    } finally {
      setBusy(false);
    }
  };

  if (variant === 'home') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-navy/20 bg-navy/5 dark:border-gold/30 dark:bg-gold/10 px-3.5 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-navy text-gold flex items-center justify-center shrink-0">
            <BellRing className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">Get Ride Reminders</p>
            <p className="text-[11px] text-ink-soft">Alert on phone if you forget to log rides</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={enablePush}
            className="rounded-lg bg-navy px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
          >
            {busy ? '…' : 'Turn On'}
          </button>
          <button
            type="button"
            aria-label="Hide reminder prompt"
            onClick={() => setDismissed(true)}
            className="px-1.5 py-1 text-xs font-semibold text-ink-soft cursor-pointer"
          >
            Later
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface rounded-2xl border border-line p-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
            subscribed
              ? 'bg-success/10 text-success'
              : permission === 'denied'
                ? 'bg-danger/10 text-danger'
                : 'bg-navy/10 text-navy dark:text-gold'
          }`}
        >
          {subscribed ? (
            <CheckCircle2 className="h-5 w-5" />
          ) : permission === 'denied' ? (
            <BellOff className="h-5 w-5" />
          ) : (
            <Bell className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0">
          <p className="font-bold text-sm text-ink">Phone Ride Reminders</p>
          <p className="text-xs text-ink-soft">
            {subscribed
              ? 'Active — alerts when rides are missing'
              : permission === 'denied'
                ? 'Blocked in phone browser settings'
                : 'Tap Turn On to get lock-screen reminders'}
          </p>
        </div>
      </div>

      {permission !== 'denied' && (
        <button
          type="button"
          disabled={busy}
          onClick={subscribed ? disablePush : enablePush}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60 ${
            subscribed
              ? 'border border-line bg-canvas text-ink-soft'
              : 'bg-navy text-white'
          }`}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : subscribed ? (
            'Turn Off'
          ) : (
            'Turn On'
          )}
        </button>
      )}
    </div>
  );
}
