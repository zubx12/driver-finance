'use client';

import { TabHub } from '@/components/admin/TabHub';
import { useAdminCounts } from '@/lib/data/adminCounts';
import HandoversScreen from '@/components/admin/screens/HandoversScreen';
import ExpenseReviewScreen from '@/components/admin/screens/ExpenseReviewScreen';
import CorrectionsScreen from '@/components/admin/screens/CorrectionsScreen';
import type {
  CorrectionsDataResult,
  ExpenseReviewPageResult,
  HandoversPageResult,
} from '@/lib/admin/adminPanelTypes';

export interface InboxInitialProps {
  initialHandovers?: HandoversPageResult;
  initialExpenses?: ExpenseReviewPageResult;
  initialCorrections?: CorrectionsDataResult;
}

export function InboxClient({
  initialHandovers,
  initialExpenses,
  initialCorrections,
}: InboxInitialProps) {
  const counts = useAdminCounts();
  return (
    <TabHub
      label="Inbox"
      tabs={[
        {
          key: 'handovers',
          label: 'Cash handovers',
          count: counts?.handovers,
          render: () => <HandoversScreen initialData={initialHandovers} />,
        },
        {
          key: 'expenses',
          label: 'Expense review',
          count: counts?.expenses,
          render: () => <ExpenseReviewScreen initialData={initialExpenses} />,
        },
        {
          key: 'corrections',
          label: 'Corrections',
          count: counts?.corrections,
          render: () => <CorrectionsScreen initialData={initialCorrections} />,
        },
      ]}
    />
  );
}
