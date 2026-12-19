'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Shield, Car, Mail, Key, ArrowRight, AlertCircle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { homePath } from '@/lib/auth/roles';
import { LoginShell } from '@/components/auth/LoginShell';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    router.prefetch('/admin');
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const supabase = createClient();

    try {
      const result = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (result.error) {
        setError(
          result.error.message === 'Invalid login credentials'
            ? 'Incorrect email or password. Please check and try again.'
            : result.error.message
        );
        return;
      }

      const home = homePath(result.data.user);
      if (!home) {
        setError('Your account role is not recognized. Please contact an administrator.');
        await supabase.auth.signOut();
        return;
      }
      router.push(home);
      router.refresh();
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <LoginShell
      icon={Shield}
      headline="Fleet Operations & Admin Accounting"
      description="Manage fleet vehicles, daily rides, receipt-backed expenses, cash handovers, and monthly settlements."
      portalLabel="ADMIN PORTAL"
      formTitle="Admin Sign In"
      formSubtitle="Enter your administrator email and password."
    >
      <form onSubmit={handleLogin} className="space-y-6">
        <div className="space-y-2">
          <label htmlFor="admin-email" className="block text-sm font-medium text-ink">
            Email Address
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-ink-soft" strokeWidth={1.75} />
            <input
              id="admin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@company.com"
              required
              autoComplete="email"
              className="w-full h-12 pl-11 pr-4 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 focus:border-navy"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="admin-password" className="block text-sm font-medium text-ink">
            Password
          </label>
          <div className="relative">
            <Key className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-ink-soft" strokeWidth={1.75} />
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoComplete="current-password"
              className="w-full h-12 pl-11 pr-4 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-navy/25 focus:border-navy"
            />
          </div>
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
          {isLoading ? 'Authenticating...' : 'Sign In'}
          {!isLoading && <ArrowRight className="h-5 w-5" strokeWidth={1.75} />}
        </button>
      </form>

      <div className="mt-8 pt-6 border-t border-line space-y-4">
        <Link
          href="/login/driver"
          className="w-full h-12 rounded-lg border border-navy/25 bg-canvas text-navy font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-navy/5"
        >
          <Car className="h-5 w-5 text-gold" strokeWidth={1.75} />
          Driver Login
          <ArrowRight className="h-5 w-5 text-ink-soft" strokeWidth={1.75} />
        </Link>
        <p className="text-xs text-ink-soft text-center">
          Only authorized personnel may access this system.
        </p>
      </div>
    </LoginShell>
  );
}
