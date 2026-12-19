import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';

export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminRequest())) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const { make, model, year, plate_number } = body;

    if (!make || !model || !year || !plate_number) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const supabase = getServiceAdmin();

    const { data, error } = await supabase
      .from('vehicles')
      .insert({
        make,
        model,
        year: parseInt(year, 10),
        plate_number,
        status: 'Active'
      })
      .select('id')
      .single();

    if (error) throw error;

    return NextResponse.json({ success: true, vehicleId: data.id });
  } catch (error: unknown) {
    console.error('Create vehicle error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create vehicle' },
      { status: 500 }
    );
  }
}