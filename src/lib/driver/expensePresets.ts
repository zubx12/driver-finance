import {
  Fuel,
  Sparkles,
  Wrench,
  Utensils,
  ParkingCircle,
  MoreHorizontal,
  Wallet,
  CreditCard,
  UserCheck,
} from 'lucide-react';

export interface QuickExpenseCategory {
  id: string;
  label: string;
  category: string;
  allocation: 'Current Vehicle' | 'Driver' | 'Other / Company';
  icon: typeof Fuel;
}

export const QUICK_EXPENSE_CATEGORIES: QuickExpenseCategory[] = [
  { id: 'fuel', label: 'Fuel', category: 'Fuel', allocation: 'Current Vehicle', icon: Fuel },
  { id: 'wash', label: 'Car Wash', category: 'Car Wash', allocation: 'Current Vehicle', icon: Sparkles },
  { id: 'repair', label: 'Repair', category: 'Maintenance', allocation: 'Current Vehicle', icon: Wrench },
  { id: 'parking', label: 'Parking', category: 'Parking', allocation: 'Current Vehicle', icon: ParkingCircle },
  { id: 'food', label: 'Food', category: 'Driver Meal', allocation: 'Driver', icon: Utensils },
  { id: 'other', label: 'Other', category: 'Other Vehicle Expense', allocation: 'Current Vehicle', icon: MoreHorizontal },
];

export interface ExpensePayOption {
  value: 'Cash' | 'Own Money' | 'Company Card';
  label: string;
  sub: string;
  icon: typeof Wallet;
}

export const EXPENSE_PAY_OPTIONS: ExpensePayOption[] = [
  { value: 'Cash', label: 'Cash', sub: 'Ride cash', icon: Wallet },
  { value: 'Own Money', label: 'My Money', sub: 'Office repays', icon: UserCheck },
  { value: 'Company Card', label: 'Company', sub: 'Company card', icon: CreditCard },
];
