import { Suspense } from 'react';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import {
  DEFAULT_ADMIN_PAGE_LIMIT,
  fetchDailyEntriesPage,
  fetchReportsOptions,
} from '@/lib/admin/adminPanelQueries';
import { ReportsClient } from '@/components/admin/screens/ReportsClient';

export const dynamic = 'force-dynamic';

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const tab = typeof sp.tab === 'string' ? sp.tab : 'monthly';

  let initialOptions;
  let initialDaily;

  if (await isAdminRequest()) {
    try {
      if (tab === 'daily') {
        initialDaily = await fetchDailyEntriesPage({
          filter: 'All',
          page: 1,
          limit: DEFAULT_ADMIN_PAGE_LIMIT,
        });
      } else {
        initialOptions = await fetchReportsOptions();
      }
    } catch {
      // Client handles error/fallback gracefully
    }
  }

  return (
    <Suspense fallback={null}>
      <ReportsClient initialOptions={initialOptions} initialDaily={initialDaily} />
    </Suspense>
  );
}
