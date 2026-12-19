import { Suspense } from 'react';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import {
  DEFAULT_ADMIN_PAGE_LIMIT,
  fetchCorrectionsData,
  fetchExpensesReviewPage,
  fetchHandoversPage,
} from '@/lib/admin/adminPanelQueries';
import { InboxClient } from '@/components/admin/screens/InboxClient';

export const dynamic = 'force-dynamic';

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const tab = typeof sp.tab === 'string' ? sp.tab : 'handovers';

  let initialHandovers;
  let initialExpenses;
  let initialCorrections;

  if (await isAdminRequest()) {
    try {
      if (tab === 'expenses') {
        initialExpenses = await fetchExpensesReviewPage({
          filter: 'unreviewed',
          page: 1,
          limit: DEFAULT_ADMIN_PAGE_LIMIT,
          includeVehicles: true,
        });
      } else if (tab === 'corrections') {
        initialCorrections = await fetchCorrectionsData({
          page: 1,
          limit: DEFAULT_ADMIN_PAGE_LIMIT,
        });
      } else {
        initialHandovers = await fetchHandoversPage({
          filter: 'submitted',
          page: 1,
          limit: DEFAULT_ADMIN_PAGE_LIMIT,
        });
      }
    } catch {
      // Client component handles error/retry gracefully if initial preload fails
    }
  }

  return (
    <Suspense fallback={null}>
      <InboxClient
        initialHandovers={initialHandovers}
        initialExpenses={initialExpenses}
        initialCorrections={initialCorrections}
      />
    </Suspense>
  );
}
