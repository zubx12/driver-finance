import { Suspense } from 'react';
import { isAdminRequest } from '@/lib/admin/fleetQueries';
import { DEFAULT_ADMIN_PAGE_LIMIT, fetchAuditLogPage } from '@/lib/admin/adminPanelQueries';
import { AuditClient } from '@/components/admin/screens/AuditClient';

export const dynamic = 'force-dynamic';

export default async function AdminAuditLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const table = typeof sp.table === 'string' ? sp.table : '';
  const record = typeof sp.record === 'string' ? sp.record : '';

  let initialData;
  if (await isAdminRequest()) {
    try {
      initialData = await fetchAuditLogPage({
        table,
        record,
        page: 1,
        limit: DEFAULT_ADMIN_PAGE_LIMIT,
      });
    } catch {
      // Client handles error/retry gracefully
    }
  }

  return (
    <Suspense fallback={<div className="text-center text-zinc-400 py-12 text-sm">Loading audit log...</div>}>
      <AuditClient initialData={initialData} initialTable={table} initialRecord={record} />
    </Suspense>
  );
}
