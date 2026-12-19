import { VehiclesClient } from '@/components/admin/VehiclesClient';
import {
  DEFAULT_FLEET_PAGE_LIMIT,
  fetchVehiclesList,
  isAdminRequest,
  type VehiclesPageResult,
} from '@/lib/admin/fleetQueries';

export const dynamic = 'force-dynamic';

export default async function AdminVehiclesPage() {
  let initialData: VehiclesPageResult | null = null;
  try {
    if (await isAdminRequest()) {
      initialData = (await fetchVehiclesList({
        paginated: true,
        page: 1,
        limit: DEFAULT_FLEET_PAGE_LIMIT,
        status: 'all',
      })) as VehiclesPageResult;
    }
  } catch {
    initialData = null;
  }

  return <VehiclesClient initialData={initialData} />;
}
