'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;

export function FleetPaginationBar({
  page,
  totalPages,
  total,
  limit,
  noun,
  disabled = false,
  onPageChange,
  onLimitChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  noun: string;
  disabled?: boolean;
  onPageChange: (nextPage: number) => void;
  onLimitChange: (nextLimit: number) => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-zinc-200 dark:border-zinc-800 px-5 py-3.5">
      <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <span>Show</span>
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {PAGE_SIZE_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              disabled={disabled}
              onClick={() => onLimitChange(opt)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                limit === opt
                  ? 'bg-navy text-white'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
        <span className="tabular-nums">
          · {total} {noun}
        </span>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between sm:justify-end gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={disabled || page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="gap-1.5 h-8"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <span className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 tabular-nums">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled || page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            className="gap-1.5 h-8"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
