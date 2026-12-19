'use client';

import { TabHub } from '@/components/admin/TabHub';
import MonthlyReportsScreen from '@/components/admin/screens/MonthlyReportsScreen';
import DailyEntriesScreen from '@/components/admin/screens/DailyEntriesScreen';
import type { DailyEntriesPageResult, ReportsOptionsData } from '@/lib/admin/adminPanelTypes';

export function ReportsClient({
  initialOptions,
  initialDaily,
}: {
  initialOptions?: ReportsOptionsData;
  initialDaily?: DailyEntriesPageResult;
}) {
  return (
    <TabHub
      label="Reports"
      tabs={[
        {
          key: 'monthly',
          label: 'Monthly reports',
          render: () => <MonthlyReportsScreen initialOptions={initialOptions} />,
        },
        {
          key: 'daily',
          label: 'Daily entries',
          render: () => <DailyEntriesScreen initialData={initialDaily} />,
        },
      ]}
    />
  );
}
