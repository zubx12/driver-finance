'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useRealtimeAdmin, type AdminRealtimeState } from './use-realtime-admin';

const AdminRealtimeContext = createContext<AdminRealtimeState | null>(null);

/** Shares one Supabase Realtime admin channel between the header bell and Admin pages. */
export function AdminRealtimeProvider({ children }: { children: ReactNode }) {
  const value = useRealtimeAdmin();
  return <AdminRealtimeContext.Provider value={value}>{children}</AdminRealtimeContext.Provider>;
}

export function useAdminRealtime(): AdminRealtimeState {
  const ctx = useContext(AdminRealtimeContext);
  if (!ctx) {
    throw new Error('useAdminRealtime must be used inside AdminRealtimeProvider');
  }
  return ctx;
}
