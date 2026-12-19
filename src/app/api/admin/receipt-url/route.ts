import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getAppRole } from '@/lib/auth/roles';

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const supabaseAuth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (s) =>
          s.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
      },
    }
  );

  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user || getAppRole(user) !== 'admin') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }

  const rawPath = request.nextUrl.searchParams.get('path') ?? '';
  const cleanPath = rawPath.trim().replace(/^\/+/, '').replace(/^receipts\//, '');
  if (!cleanPath || cleanPath.includes('..') || cleanPath.endsWith('/admin-entry')) {
    return NextResponse.json({ message: 'Invalid receipt path' }, { status: 400 });
  }

  const admin = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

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
