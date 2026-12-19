import { setVapidDetails, sendNotification } from 'web-push';
import { getServiceAdmin } from '@/lib/admin/fleetQueries';
import { riyadhToday } from '@/lib/dates';

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@driverfinance.internal';
  if (!publicKey || !privateKey) return false;
  setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export interface SendPushResult {
  sent: number;
  failed: number;
  expiredRemoved: number;
  configured: boolean;
}

/**
 * Sends a Web Push notification to all active browser subscriptions for `driverId`
 * and automatically cleans up any 404/410 expired endpoints.
 */
export async function sendPushToDriver(opts: {
  driverId: string;
  title: string;
  body: string;
  url?: string;
}): Promise<SendPushResult> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, expiredRemoved: 0, configured: false };
  }

  const admin = getServiceAdmin();
  const { data: subs, error } = await admin
    .from('driver_push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('driver_id', opts.driverId);

  if (error || !subs || subs.length === 0) {
    return { sent: 0, failed: 0, expiredRemoved: 0, configured: true };
  }

  const payload = JSON.stringify({
    title: opts.title,
    body: opts.body,
    url: opts.url || '/driver/add-ride',
  });

  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint as string,
            keys: {
              p256dh: sub.p256dh as string,
              auth: sub.auth as string,
            },
          },
          payload
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id as string);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await admin.from('driver_push_subscriptions').delete().in('id', expiredIds);
  }

  if (sent > 0) {
    await admin
      .from('drivers')
      .update({ last_reminded_at: riyadhToday() })
      .eq('id', opts.driverId);
  }

  return {
    sent,
    failed,
    expiredRemoved: expiredIds.length,
    configured: true,
  };
}

export { whatsappPhoneDigits } from '@/lib/push/whatsapp';
