import { NextRequest, NextResponse } from 'next/server';
import { getServiceAdmin, isAdminRequest } from '@/lib/admin/fleetQueries';

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const rawPath = request.nextUrl.searchParams.get('path') ?? '';
  const cleanPath = rawPath.trim().replace(/^\/+/, '').replace(/^receipts\//, '');
  if (!cleanPath || cleanPath.includes('..') || cleanPath.endsWith('/admin-entry')) {
    return NextResponse.json({ message: 'Invalid receipt path' }, { status: 400 });
  }

  const admin = getServiceAdmin();

  const { data, error } = await admin.storage
    .from('receipts')
    .createSignedUrl(cleanPath, 300);

  if (error || !data?.signedUrl) {
    return NextResponse.json(
      { message: error?.message ?? 'Receipt file not found in storage' },
      { status: 404 }
    );
  }

  return NextResponse.json({ signedUrl: data.signedUrl });
}
