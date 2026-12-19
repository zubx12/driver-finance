'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/ToastProvider';
import { readApiError } from '@/lib/http/apiError';

interface EligibilityCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  href?: string;
}

interface EligibilityResult {
  eligible: boolean;
  mode: 'hard' | 'archive';
  has_history: boolean;
  balance?: number;
  entity: {
    id: string;
    name: string;
    code: string;
    status: string;
    vehicle_label?: string | null;
  };
  checks: EligibilityCheck[];
}

export function DeleteEntityModal({
  type,
  entityId,
  entityName,
  confirmMatch,
  open,
  onOpenChange,
  onDeleted,
}: {
  type: 'driver' | 'vehicle';
  entityId: string;
  entityName: string;
  confirmMatch: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (mode: 'hard' | 'archive') => void;
}) {
  const toast = useToast();
  const [openCounter, setOpenCounter] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');

  const requestKey = open && entityId ? `${type}:${entityId}:${openCounter}` : '';
  const [fetchState, setFetchState] = useState<{
    key: string;
    data: EligibilityResult | null;
    error: string | null;
  }>({ key: '', data: null, error: null });

  const loading = Boolean(requestKey) && fetchState.key !== requestKey;
  const data = fetchState.key === requestKey ? fetchState.data : null;
  const loadError = fetchState.key === requestKey ? fetchState.error : null;

  useEffect(() => {
    if (!requestKey) return;
    let active = true;
    const controller = new AbortController();

    fetch(
      `/api/admin/delete-eligibility?type=${encodeURIComponent(type)}&id=${encodeURIComponent(entityId)}`,
      { signal: controller.signal }
    )
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(await readApiError(res, 'Could not check dues and clearance.'));
        }
        return (await res.json()) as EligibilityResult;
      })
      .then((res) => {
        if (active) setFetchState({ key: requestKey, data: res, error: null });
      })
      .catch((e) => {
        if (!active || (e instanceof DOMException && e.name === 'AbortError')) return;
        setFetchState({
          key: requestKey,
          data: null,
          error: e instanceof Error ? e.message : 'Could not check dues and clearance.',
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [requestKey, type, entityId]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setOpenCounter((c) => c + 1);
      setConfirmText('');
      setSubmitError(null);
    }
    onOpenChange(nextOpen);
  };

  const targetMatch = (confirmMatch || entityName).trim();
  const confirmed =
    confirmText.trim().toLowerCase() === targetMatch.toLowerCase() && targetMatch.length > 0;

  const handleDelete = async () => {
    if (!data?.eligible || !confirmed || deleting) return;
    setDeleting(true);
    setSubmitError(null);
    try {
      const endpoint =
        type === 'driver' ? '/api/admin/delete-driver' : '/api/admin/delete-vehicle';
      const payload = type === 'driver' ? { driverId: entityId } : { vehicleId: entityId };
      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, `Could not delete ${type}.`));
      }
      const out = (await res.json()) as { mode?: 'hard' | 'archive' };
      const mode = out.mode ?? data.mode;
      toast.success(
        type === 'driver' ? 'Driver Deleted' : 'Vehicle Deleted',
        mode === 'hard'
          ? `${entityName} was permanently removed.`
          : `${entityName} was cleared, removed from active lists, and historical ledgers were kept.`
      );
      onOpenChange(false);
      onDeleted(mode);
    } catch (e) {
      const msg = e instanceof Error ? e.message : `Could not delete ${type}.`;
      setSubmitError(msg);
      toast.error('Delete Blocked', msg);
    } finally {
      setDeleting(false);
    }
  };

  const titleLabel = type === 'driver' ? 'Delete Driver' : 'Delete Vehicle';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <Trash2 className="h-5 w-5 text-danger" />
            {titleLabel} · {entityName}
          </DialogTitle>
          <DialogDescription>
            {type === 'driver'
              ? 'Drivers can only be deleted once all cash dues, handovers, and pending requests are settled to SAR 0.'
              : 'Vehicles can only be deleted after the driver is unassigned and all handovers, expenses, vouchers, and draft payouts are cleared.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-ink-soft">
              <Loader2 className="h-4 w-4 animate-spin text-navy dark:text-gold" />
              Checking dues and pending items...
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
          )}

          {data && (
            <>
              <div className="space-y-2">
                {data.checks.map((c) => (
                  <div
                    key={c.key}
                    className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm ${
                      c.ok
                        ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/40 dark:bg-emerald-950/20'
                        : 'border-danger/30 bg-danger/5'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {c.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <CircleAlert className="h-4 w-4 text-danger shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-ink text-xs">{c.label}</p>
                        <p
                          className={`text-xs mt-0.5 ${
                            c.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-danger font-medium'
                          }`}
                        >
                          {c.detail}
                        </p>
                      </div>
                    </div>

                    {!c.ok && c.href && (
                      <Link
                        href={c.href}
                        onClick={() => onOpenChange(false)}
                        className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-navy dark:text-gold hover:bg-canvas"
                      >
                        Resolve <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                ))}
              </div>

              {data.eligible ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-line bg-canvas p-3 text-xs text-ink-soft leading-relaxed">
                    {data.mode === 'hard' ? (
                      <>
                        <span className="font-semibold text-ink">Permanent delete:</span> No rides,
                        expenses, handovers, or settlements exist. This record and login will be
                        permanently deleted.
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-ink">Clear &amp; remove:</span> All dues are
                        clear (SAR 0). The {type} will be removed from active lists, search, and
                        login access, while historical financial ledgers stay intact.
                      </>
                    )}
                    {type === 'driver' && data.entity.vehicle_label && (
                      <span className="block mt-1 text-ink">
                        Current vehicle <b>{data.entity.vehicle_label}</b> will be unassigned automatically.
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="confirm-delete-entity"
                      className="text-xs font-semibold text-ink block"
                    >
                      Type <span className="font-mono text-danger">{targetMatch}</span> to confirm:
                    </label>
                    <Input
                      id="confirm-delete-entity"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder={targetMatch}
                      className="h-10 rounded-lg"
                      autoComplete="off"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900/40 dark:bg-amber-950/20 p-3 text-xs text-amber-800 dark:text-amber-300">
                  Clear the highlighted item(s) above first. Once all dues are <b>SAR 0</b> and no
                  pending items remain, deletion unlocks automatically.
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!data?.eligible || !confirmed || deleting || loading}
            onClick={handleDelete}
            className="gap-1.5"
          >
            {deleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                {titleLabel}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
