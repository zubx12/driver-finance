'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Car, Shield, User, Key, ArrowRight, AlertCircle, Eye, EyeOff, HelpCircle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { homePath } from '@/lib/auth/roles';
import { LoginShell } from '@/components/auth/LoginShell';
import { InstallAppButton } from '@/components/driver/InstallAppButton';

const DOMAIN = 'driverfinance.internal';

export default function DriverLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Signing in…');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatusLabel('Signing in…');
    setError(null);

    const supabase = createClient();

    try {
      const cleanUsername = username.trim().toLowerCase().replace(/\s+/g, '_');
      const localPart = cleanUsername.includes('@') ? cleanUsername.split('@')[0] : cleanUsername;
      const email = `${localPart}@${DOMAIN}`;

      const result = await supabase.auth.signInWithPassword({ email, password });

      if (result.error) {
        setError(
          result.error.message === 'Invalid login credentials'
            ? 'Incorrect username or password. Please check and try again.'
            : result.error.message
        );
        setIsLoading(false);
        return;
      }

      const home = homePath(result.data.user);
      if (!home) {
        setError('Your account role is not recognized. Please contact an administrator.');
        await supabase.auth.signOut();
        setIsLoading(false);
        return;
      }

      // Keep loading state visible until the new portal unmounts the login screen.
      setStatusLabel('Opening app…');
      router.replace(home);
    } catch {
      setError('An unexpected error occurred. Please try again.');
      setIsLoading(false);
    }
  };

  return (
    <LoginShell
      icon={Car}
      headline="Driver App"
      description="Add daily rides, receipt photos, and office cash handovers."
      portalLabel="DRIVER LOGIN"
      formTitle="Driver Sign In"
      formSubtitle="Enter your username and password."
    >
      <form onSubmit={handleLogin} className="space-y-6">
        <div className="space-y-2">
          <label htmlFor="driver-username" className="block text-sm font-medium text-ink">
            Username
          </label>
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-ink-soft" strokeWidth={1.75} />
            <input
              id="driver-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ahmed"
              required
              autoComplete="username"
              className="w-full h-12 pl-11 pr-4 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 focus:border-navy"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="driver-password" className="block text-sm font-medium text-ink">
              Password
            </label>
            <button
              type="button"
              onClick={() => setShowForgotHelp((v) => !v)}
              className="text-xs font-semibold text-navy dark:text-gold hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          </div>
          <div className="relative">
            <Key className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-ink-soft" strokeWidth={1.75} />
            <input
              id="driver-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoComplete="current-password"
              className="w-full h-12 pl-11 pr-11 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 focus:border-navy"
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft hover:text-ink cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>

          {showForgotHelp && (
            <div className="flex items-start gap-2.5 rounded-lg border border-navy/20 bg-navy/5 p-3 text-xs text-ink">
              <HelpCircle className="h-4 w-4 text-navy dark:text-gold shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Contact your <strong>office admin</strong> and give them your{' '}
                <strong>name</strong> or <strong>Iqama ID</strong>. They can set a new password
                for you right away.
              </p>
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-center gap-3 p-3 bg-danger/10 border border-danger/25 rounded-lg text-danger text-sm">
            <AlertCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} />
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={isLoading}
          className="w-full h-12 rounded-lg font-semibold flex items-center justify-center gap-2 cursor-pointer bg-navy text-white hover:bg-navy-deep disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isLoading ? statusLabel : 'Sign In'}
          {!isLoading && <ArrowRight className="h-5 w-5" strokeWidth={1.75} />}
        </button>
      </form>

      <div className="mt-5">
        <InstallAppButton variant="card" />
      </div>

      <div className="mt-6 pt-5 border-t border-line space-y-4">
        <Link
          href="/login"
          className="w-full h-12 rounded-lg border border-line bg-canvas text-ink-soft font-medium text-sm flex items-center justify-center gap-2.5 hover:text-navy hover:border-navy/30"
        >
          <Shield className="h-5 w-5" strokeWidth={1.75} />
          Admin Login
        </Link>
        <p className="text-xs text-ink-soft text-center">
          Only authorized personnel may access this system.
        </p>
      </div>
    </LoginShell>
  );
}
