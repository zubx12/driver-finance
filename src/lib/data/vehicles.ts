import { createClient } from '@/lib/supabase/client';

export interface DbVehicle {
  id: string;
  make: string;
  model: string;
  year: number;
  plate_number: string;
  status: 'Active' | 'Maintenance' | 'Inactive';
  created_at: string;
  updated_at: string;
}

/** Driver: get all active vehicles (for ride entry dropdown). */
export async function getActiveVehicles(): Promise<DbVehicle[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('vehicles')
    .select('*')
    .eq('status', 'Active')
    .order('make', { ascending: true });

  if (error) throw new Error(`getActiveVehicles: ${error.message}`);
  return data ?? [];
}
