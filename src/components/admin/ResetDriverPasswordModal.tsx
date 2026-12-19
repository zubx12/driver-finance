'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Sparkles,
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
import { generateEasyDriverPassword, validateDriverPassword } from '@/lib/auth/password';

export function ResetDriverPasswordModal({
  driverId,
  driverName,
  username,
  open,
  onOpenChange,
}: {
  driverId: string;
  driverName: string;
  username: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPassword, setSavedPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setPassword('');
      setShowPassword(true);
      setError(null);
      setSavedPassword(null);
      setCopied(false);
    }
    onOpenChange(next);
  };

  const hasLength = password.length >= 8;
  const hasDigit = /\d/.test(password);
  const isValid = hasLength && hasDigit;

  const handleGenerate = () => {
    setPassword(generateEasyDriverPassword());
    setShowPassword(true);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const errMsg = validateDriverPassword(password);
    if (errMsg) {
      setError(errMsg);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/reset-driver-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driverId, newPassword: password }),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, 'Could not reset driver password.'));
      }
      setSavedPassword(password);
      toast.success(
        'Password Reset',
        username ? `New password saved for @${username}` : `New password saved for ${driverName}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reset driver password.';
      setError(msg);
      toast.error('Reset Failed', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!savedPassword) return;
    const text = username
      ? `Driver App Login\nUsername: ${username}\nPassword: ${savedPassword}`
      : `Driver App Password for ${driverName}: ${savedPassword}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Copied', 'Login details copied to clipboard');
    } catch {
      toast.error('Copy Failed', 'Please select and copy the password manually.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <KeyRound className="h-5 w-5 text-navy dark:text-gold" />
            Reset Password · {driverName}
          </DialogTitle>
          <DialogDescription>
            {username ? (
              <>
                Set a new sign-in password for <strong className="text-ink">@{username}</strong>.
              </>
            ) : (
              'Set a new sign-in password for this driver.'
            )}
          </DialogDescription>
        </DialogHeader>

        {savedPassword ? (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/40 dark:bg-emerald-950/20 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Password updated successfully
              </div>
              <div className="rounded-lg bg-surface border border-line px-3 py-2 text-xs space-y-1">
                {username && (
                  <p className="text-ink-soft">
                    Username: <strong className="font-mono text-ink">{username}</strong>
                  </p>
                )}
                <p className="text-ink-soft">
                  New Password: <strong className="font-mono text-ink">{savedPassword}</strong>
                </p>
              </div>
              <p className="text-xs text-ink-soft">
                Share these login details with the driver. The password is not saved here after you close this window.
              </p>
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCopy}
                className="gap-1.5"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy Login Details'}
              </Button>
              <Button type="button" onClick={() => onOpenChange(false)} className="bg-navy text-white">
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="reset-driver-pw" className="text-xs font-semibold text-ink">
                  New Password *
                </label>
                <button
                  type="button"
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-navy dark:text-gold hover:underline cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate Easy Password
                </button>
              </div>

              <div className="relative">
                <Input
                  id="reset-driver-pw"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Min 8 chars, include a number"
                  className="h-10 pr-10 font-mono"
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft hover:text-ink cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex flex-wrap gap-3 text-xs pt-1">
                <span className={hasLength ? 'text-emerald-600 font-semibold' : 'text-ink-soft'}>
                  {hasLength ? '✓' : '•'} 8+ characters
                </span>
                <span className={hasDigit ? 'text-emerald-600 font-semibold' : 'text-ink-soft'}>
                  {hasDigit ? '✓' : '•'} At least 1 number
                </span>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!isValid || saving}
                className="gap-1.5 bg-navy hover:bg-navy-deep text-white"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" />
                    Save New Password
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
