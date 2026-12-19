import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { fetchOutstandingVouchers } from '@/lib/admin/adminPanelQueries';
import OutstandingScreen from '@/components/admin/screens/OutstandingScreen';

export const dynamic = 'force-dynamic';

export default async function VouchersPage() {
  let initialData;
  if (await isAdminRequest()) {
    try {
      initialData = await fetchOutstandingVouchers({ status: 'outstanding' });
    } catch {
      // Client falls back to API fetch cleanly
    }
  }
  return <OutstandingScreen initialData={initialData} />;
}
