import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchOverviewDashboard } from '@/lib/admin/adminPanelQueries';
import { OverviewClient } from '@/components/admin/screens/OverviewClient';

export const dynamic = 'force-dynamic';

export default async function AdminOverviewPage() {
  let initialData;
  if (await isAdminRequest()) {
    try {
      initialData = await fetchOverviewDashboard('this_month');
    } catch {
      // Client component renders Retry/fallback gracefully
    }
  }
  return <OverviewClient initialData={initialData} />;
}
