import type { ReactNode } from 'react';
import { DriverLayoutShell } from '@/components/driver/DriverLayoutShell';
import { loadDriverBootServer } from '@/lib/driver/bootServer';

export default async function DriverLayout({ children }: { children: ReactNode }) {
  const serverBoot = await loadDriverBootServer();

  return (
    <DriverLayoutShell
      initialUserId={serverBoot?.userId ?? null}
      initialBoot={serverBoot?.boot ?? null}
    >
      {children}
    </DriverLayoutShell>
  );
}
