import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface LoginShellProps {
  icon: LucideIcon;
  headline: string;
  description: string;
  portalLabel: string;
  formTitle: string;
  formSubtitle: string;
  children: ReactNode;
}

/** Full-screen 50/50 Navy & White corporate split layout for Admin and Driver sign-in pages. */
export function LoginShell({
  icon: Icon,
  headline,
  description,
  portalLabel,
  formTitle,
  formSubtitle,
  children,
}: LoginShellProps) {
  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-2 bg-surface">
      {/* Left Side - Full-Height Corporate Navy Branding */}
      <div className="bg-navy-deep px-8 py-8 sm:px-12 lg:px-16 lg:py-14 flex flex-col justify-between text-white">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 bg-navy border border-gold/40 rounded-xl flex items-center justify-center shrink-0">
            <Icon className="h-7 w-7 text-gold" strokeWidth={1.75} />
          </div>
          <span className="text-xl font-bold tracking-tight">Driver Finance</span>
        </div>

        <div className="my-8 lg:my-0 max-w-md">
          <div className="h-0.5 w-10 bg-gold mb-6" />
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight mb-4">
            {headline}
          </h1>
          <p className="text-slate-300 text-base leading-relaxed">
            {description}
          </p>
        </div>

        <div className="hidden lg:flex items-center justify-between text-xs text-slate-400 border-t border-white/10 pt-6">
          <span>CORPORATE PORTAL</span>
          <span>{portalLabel}</span>
        </div>
      </div>

      {/* Right Side - Clean White Form Area */}
      <div className="bg-surface flex items-center justify-center px-6 py-10 sm:px-12 lg:px-16">
        <div className="w-full max-w-[420px]">
          <div className="mb-8">
            <h2 className="text-3xl font-bold text-ink">{formTitle}</h2>
            <p className="text-sm text-ink-soft mt-1.5">{formSubtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
