import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient as createServerSupabase } from '@/lib/supabase/server';
import { getAppRole } from '@/lib/auth/roles';

export const DEFAULT_FLEET_PAGE_LIMIT = 10;

export interface DriverListItem {
  id: string;
  driver_code: string;
  name: string;
  username: string | null;
  status: string;
  vehicle_id: string | null;
  vehicles: { make: string; model: string; plate_number: string } | null;
}

export interface DriversPageResult {
  data: DriverListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface VehicleDriverSummary {
  id: string;
  name: string;
  username: string | null;
}

export interface VehicleCompSummary {
  compensation_type: string;
  commission_percentage: number | null;
  fixed_salary_amount: number | null;
}

export interface VehicleListItem {
  id: string;
  make: string;
  model: string;
  year: number;
  plate_number: string;
  status: string;
  drivers: VehicleDriverSummary[] | null;
  driver_compensation: VehicleCompSummary[];
}

export interface VehiclesPageResult {
  data: VehicleListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Verifies the caller is an admin and returns their user ID using local
 * ES256 JWT verification (~0ms) rather than a remote auth.getUser() network call.
 */
export async function getAdminAuth(): Promise<{ isAdmin: boolean; userId: string | null }> {
  const supabaseAuth = await createServerSupabase();
  const { data } = await supabaseAuth.auth.getClaims();
  const claims = data?.claims;
  if (!claims) return { isAdmin: false, userId: null };
  const user = {
    app_metadata: (claims.app_metadata ?? {}) as Record<string, unknown>,
  };
  return {
    isAdmin: getAppRole(user) === 'admin',
    userId: typeof claims.sub === 'string' ? claims.sub : null,
  };
}

/**
 * Verifies the caller is an admin using local ES256 JWT verification (~0ms)
 * rather than a remote auth.getUser() network round-trip on every request.
 */
export async function isAdminRequest(): Promise<boolean> {
  return (await getAdminAuth()).isAdmin;
}

export function getServiceAdmin() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

/** Clean PostgREST `.or()` metacharacters from free-text search. */
export function sanitizeSearch(raw: string): string {
  return raw.replace(/[,()*\\]/g, ' ').trim();
}

export async function fetchDriversPage(opts: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  assigned?: string;
}): Promise<DriversPageResult> {
  const admin = getServiceAdmin();
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.max(1, Math.min(200, opts.limit ?? DEFAULT_FLEET_PAGE_LIMIT));
  const search = sanitizeSearch(opts.search ?? '');
  const status = (opts.status ?? '').trim();
  const assigned = (opts.assigned ?? 'all').trim();

  let query = admin
    .from('drivers')
    .select(
      'id, driver_code, name, username, status, vehicle_id, vehicles(make, model, plate_number)',
      { count: 'exact' }
    )
    .is('deleted_at', null);

  if (search) {
    const { data: matchingVehicles } = await admin
      .from('vehicles')
      .select('id')
      .is('deleted_at', null)
      .or(`plate_number.ilike.%${search}%,make.ilike.%${search}%,model.ilike.%${search}%`)
      .limit(100);

    const matchedVehicleIds = (matchingVehicles ?? []).map((v) => v.id);
    const baseOr = `name.ilike.%${search}%,username.ilike.%${search}%,driver_code.ilike.%${search}%,phone.ilike.%${search}%,iqama_number.ilike.%${search}%`;
    query = query.or(
      matchedVehicleIds.length > 0 ? `${baseOr},vehicle_id.in.(${matchedVehicleIds.join(',')})` : baseOr
    );
  }

  if (status === 'current') {
    query = query.neq('status', 'Left');
  } else if (status && status !== 'all') {
    query = query.eq('status', status);
  }

  if (assigned === 'assigned') {
    query = query.not('vehicle_id', 'is', null);
  } else if (assigned === 'unassigned') {
    query = query.is('vehicle_id', null);
  }

  const from = (page - 1) * limit;
  const to = page * limit - 1;

  const { data, error, count } = await query.order('name').range(from, to);
  if (error) throw new Error(error.message);

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    data: (data ?? []) as unknown as DriverListItem[],
    total,
    page,
    limit,
    totalPages,
  };
}

export async function fetchVehiclesList(opts: {
  paginated?: boolean;
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
}): Promise<VehicleListItem[] | VehiclesPageResult> {
  const admin = getServiceAdmin();
  const isPaginated = Boolean(opts.paginated);
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.max(1, Math.min(100, opts.limit ?? DEFAULT_FLEET_PAGE_LIMIT));
  const search = sanitizeSearch(opts.search ?? '');
  const status = (opts.status ?? 'all').trim();

  let query = admin
    .from('vehicles')
    .select(
      'id, make, model, year, plate_number, status, drivers(id, name, username), driver_compensation(compensation_type, commission_percentage, fixed_salary_amount)',
      isPaginated ? { count: 'exact' } : undefined
    )
    .is('deleted_at', null)
    .is('driver_compensation.effective_to', null);

  if (search) {
    const { data: matchingDrivers } = await admin
      .from('drivers')
      .select('vehicle_id')
      .is('deleted_at', null)
      .not('vehicle_id', 'is', null)
      .or(`name.ilike.%${search}%,username.ilike.%${search}%,driver_code.ilike.%${search}%`)
      .limit(100);

    const matchedVehicleIds = Array.from(
      new Set((matchingDrivers ?? []).map((d) => d.vehicle_id).filter((v): v is string => Boolean(v)))
    );

    const baseOr = `plate_number.ilike.%${search}%,make.ilike.%${search}%,model.ilike.%${search}%`;
    query = query.or(
      matchedVehicleIds.length > 0 ? `${baseOr},id.in.(${matchedVehicleIds.join(',')})` : baseOr
    );
  }

  if (status === 'Unassigned') {
    const { data: assignedDrivers } = await admin
      .from('drivers')
      .select('vehicle_id')
      .is('deleted_at', null)
      .not('vehicle_id', 'is', null);
    const assignedIds = Array.from(
      new Set((assignedDrivers ?? []).map((d) => d.vehicle_id).filter((v): v is string => Boolean(v)))
    );
    if (assignedIds.length > 0) {
      query = query.not('id', 'in', `(${assignedIds.join(',')})`);
    }
  } else if (status === 'Active' || status === 'Inactive') {
    query = query.eq('status', status);
  }

  query = query.order('make').order('plate_number');

  if (isPaginated) {
    const from = (page - 1) * limit;
    const to = page * limit - 1;
    query = query.range(from, to);
  }

  const { data, error, count } = await query;
  if (error) throw new Error(error.message);

  if (!isPaginated) {
    return (data ?? []) as unknown as VehicleListItem[];
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    data: (data ?? []) as unknown as VehicleListItem[],
    total,
    page,
    limit,
    totalPages,
  };
}
