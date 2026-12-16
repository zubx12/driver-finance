import { redirect } from 'next/navigation';

export default function DriverExpensesRedirect() {
  redirect('/driver/history?tab=expenses');
}
