import { DriversClient } from '@/components/admin/DriversClient';
import {
  DEFAULT_FLEET_PAGE_LIMIT,
  fetchDriversPage,
  isAdminRequest,
} from '@/lib/admin/fleetQueries';

export const dynamic = 'force-dynamic';

export default async function AdminDriversPage() {
  let initialData = null;
  try {
    if (await isAdminRequest()) {
      initialData = await fetchDriversPage({
        page: 1,
        limit: DEFAULT_FLEET_PAGE_LIMIT,
        status: 'current',
        assigned: 'all',
      });
    }
  } catch {
    initialData = null;
  }

  return <DriversClient initialData={initialData} />;
}
