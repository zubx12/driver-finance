import { describe, expect, it } from 'vitest';
import {
  applyLedgerPrintConfig,
  buildDailyLedger,
  buildVoucherLedger,
  DEFAULT_LEDGER_PRINT_CONFIG,
  driverRangeCsv,
  formatLedgerDate,
  formatRangeLabel,
  groupRangeEntriesByDriver,
  vehicleRangeCsv,
  vouchersRangeCsv,
  type DriverRangeRecords,
  type RangeExpense,
  type RangeRide,
  type VehicleRangeRecords,
} from './dailyLedger';

const sampleRides: RangeRide[] = [
  {
    id: 'r2',
    ride_date: '2026-11-11',
    amount: 350,
    payment_method: 'Voucher',
    payment_status: 'Outstanding',
    payer_name: 'Arif',
    driver_name: 'Qaiser',
    driver_code: 'DRV-00002',
    vehicle_plate: '8125 RXA',
    reference: 'jed-mak',
  },
  {
    id: 'r1',
    ride_date: '2026-11-10',
    amount: 450,
    payment_method: 'Cash',
    payment_status: null,
    payer_name: null,
    driver_name: 'Qaiser',
    driver_code: 'DRV-00002',
    vehicle_plate: '8125 RXA',
    reference: 'mak-taif',
  },
  {
    id: 'r3',
    ride_date: '2026-11-12',
    amount: 500,
    payment_method: 'Voucher',
    payment_status: 'Collected',
    payer_name: 'Mehboob',
    driver_name: 'Qaiser',
    driver_code: 'DRV-00002',
    vehicle_plate: '8125 RXA',
    reference: 'jed-mad',
  },
  {
    id: 'r4',
    ride_date: '2026-11-12',
    amount: 200,
    payment_method: 'Card',
    payment_status: null,
    payer_name: null,
    driver_name: 'Qaiser',
    driver_code: 'DRV-00002',
    vehicle_plate: '8125 RXA',
    reference: 'airport-card',
  },
];

const sampleExpenses: RangeExpense[] = [
  {
    id: 'e1',
    expense_date: '2026-11-11',
    amount: 120,
    category: 'Fuel',
    payment_method: 'Cash',
    paid_by: 'driver',
    allocation: 'Vehicle',
    vehicle_plate: '8125 RXA',
    driver_name: 'Qaiser',
    description: 'Diesel full tank',
    receipt_image_url: 'receipts/diesel.jpg',
  },
];

describe('rangeReports helpers', () => {
  it('formats ledger dates cleanly as DD/MM/YYYY and readable range labels', () => {
    expect(formatLedgerDate('2026-11-01')).toBe('01/11/2026');
    expect(formatRangeLabel('2026-11-01', '2026-11-30')).toBe('01 Nov 2026 – 30 Nov 2026');
    expect(formatRangeLabel('2026-11-05', '2026-11-05')).toBe('05 Nov 2026');
  });

  it('builds chronological daily ledger with dynamic per-payer voucher columns and totals', () => {
    const ledger = buildDailyLedger(sampleRides, sampleExpenses, 'vehicle');

    expect(ledger.payerColumns).toEqual(['Arif', 'Mehboob']);
    expect(ledger.hasOtherRevenue).toBe(true);
    expect(ledger.rows.map((r) => [r.sr, r.date, r.kind, r.description])).toEqual([
      [1, '2026-11-10', 'ride', 'mak-taif'],
      [2, '2026-11-11', 'ride', 'jed-mak'],
      [3, '2026-11-11', 'expense', 'Fuel — Diesel full tank'],
      [4, '2026-11-12', 'ride', 'jed-mad'],
      [5, '2026-11-12', 'ride', 'airport-card'],
    ]);

    expect(ledger.rows[1].vouchersByPayer).toEqual({ Arif: 350, Mehboob: 0 });
    expect(ledger.rows[1].remarks).toBe('Voucher · Outstanding');
    expect(ledger.rows[2].remarks).toBe('Paid by Driver');
    expect(ledger.rows[3].vouchersByPayer).toEqual({ Arif: 0, Mehboob: 500 });
    expect(ledger.rows[4].otherRevenue).toBe(200);
    expect(ledger.rows[2].subtitle).toBe('Qaiser');

    const driverLedger = buildDailyLedger(sampleRides, sampleExpenses, 'driver');
    expect(driverLedger.rows[0].subtitle).toBeNull();
    expect(driverLedger.rows[2].subtitle).toBeNull();

    expect(ledger.totals).toEqual({
      cashRevenue: 450,
      otherRevenue: 200,
      vouchersByPayer: { Arif: 350, Mehboob: 500 },
      voucherTotal: 850,
      expenseAmount: 120,
      totalRevenue: 1500,
      netRevenue: 1380,
    });
  });

  it('builds CSV rows matching the dynamic voucher columns and totals for drivers and vehicles', () => {
    const driverRecords: DriverRangeRecords = {
      start: '2026-11-10',
      end: '2026-11-12',
      summary: {
        rides_count: 4,
        cash_rides: 1,
        voucher_rides: 2,
        total_revenue: 1500,
        cash_revenue: 450,
        voucher_revenue: 850,
        other_revenue: 200,
        vouchers_outstanding: 350,
        expenses_total: 120,
        expenses_paid_by_driver: 120,
        handovers_confirmed: 0,
      },
      rides: sampleRides,
      expenses: sampleExpenses,
    };

    const csv = driverRangeCsv('Qaiser (DRV-00002)', { start: '2026-11-10', end: '2026-11-12' }, driverRecords);
    expect(csv[0]).toEqual(['Driver Ledger — Qaiser (DRV-00002)']);
    expect(csv[9]).toEqual([
      'Sr.',
      'Date',
      'Description',
      'Cash Revenue',
      'Arif Voucher',
      'Mehboob Voucher',
      'Card / Transfer',
      'Expense Amount',
      'Remarks',
    ]);
    expect(csv[csv.length - 1]).toEqual(['', '', 'TOTAL', 450, 350, 500, 200, 120, 'Net SAR 1380']);

    const vehicleRecords: VehicleRangeRecords = {
      start: '2026-11-10',
      end: '2026-11-12',
      vehicle: {
        id: 'v1',
        make: 'Hyundai',
        model: 'Staria',
        year: 2024,
        plate_number: '8125 RXA',
        status: 'Active',
      },
      summary: {
        rides_count: 4,
        cash_rides: 1,
        voucher_rides: 2,
        total_revenue: 1500,
        cash_revenue: 450,
        voucher_revenue: 850,
        other_revenue: 200,
        vouchers_outstanding: 350,
        expenses_total: 120,
        net_revenue: 1380,
      },
      rides: sampleRides,
      expenses: sampleExpenses,
    };

    const vCsv = vehicleRangeCsv('8125 RXA', { start: '2026-11-10', end: '2026-11-12' }, vehicleRecords);
    expect(vCsv[0]).toEqual(['Vehicle Ledger — 8125 RXA']);
    expect(vCsv[7]).toEqual(['Net Revenue (SAR)', 1380]);
  });

  it('builds voucher-only ledger totals by payer and collected/outstanding status', () => {
    const vModel = buildVoucherLedger(sampleRides);
    expect(vModel.totals).toEqual({
      count: 2,
      total: 850,
      collected: 500,
      outstanding: 350,
    });
    expect(vModel.byPayer.map((p) => [p.payer, p.total, p.collected, p.outstanding])).toEqual([
      ['Mehboob', 500, 500, 0],
      ['Arif', 350, 0, 350],
    ]);

    const csv = vouchersRangeCsv(
      'Driver Vouchers — Qaiser',
      { start: '2026-11-10', end: '2026-11-12' },
      sampleRides
    );
    expect(csv[0]).toEqual(['Driver Vouchers — Qaiser']);
    expect(csv[8][2]).toBe('Arif');
    expect(csv[csv.length - 1][6]).toBe(850);
  });

  it('surfaces ride route in description and payer name + reference in subtitle', () => {
    const ridesWithRoute: RangeRide[] = [
      {
        id: 'r-route',
        ride_date: '2026-12-16',
        amount: 500,
        payment_method: 'Voucher',
        payment_status: 'Outstanding',
        payer_name: 'Al-Noor Travel',
        reference: '345',
        route: 'Jeddah → Makkah',
        notes: '2 bags',
      },
    ];
    const ledger = buildDailyLedger(ridesWithRoute, [], 'driver');
    expect(ledger.payerColumns).toEqual(['Al-Noor Travel']);
    expect(ledger.rows[0].description).toBe('Jeddah → Makkah');
    expect(ledger.rows[0].subtitle).toBe('Al-Noor Travel · Ref: 345 · 2 bags');

    const vouchers = buildVoucherLedger(ridesWithRoute);
    expect(vouchers.rows[0].reference).toBe('Jeddah → Makkah · 345');
  });

  it('groups mid-period driver switches, omits per-row driver subtitles, and filters print checkpoints', () => {
    const multiDriverRides: RangeRide[] = [
      {
        id: 'd1-r1',
        ride_date: '2026-12-02',
        amount: 400,
        payment_method: 'Cash',
        driver_name: 'Ali',
        driver_code: 'DRV-001',
      },
      {
        id: 'd2-r1',
        ride_date: '2026-12-18',
        amount: 600,
        payment_method: 'Voucher',
        payment_status: 'Outstanding',
        payer_name: 'Meboob',
        driver_name: 'Zubair',
        driver_code: 'DRV-002',
      },
    ];
    const groups = groupRangeEntriesByDriver(multiDriverRides, []);
    expect(groups.map((g) => [g.driverName, g.from, g.to, g.rides.length])).toEqual([
      ['Ali', '2026-12-02', '2026-12-02', 1],
      ['Zubair', '2026-12-18', '2026-12-18', 1],
    ]);

    const shortLedger = buildDailyLedger(multiDriverRides, [], 'vehicle', {
      omitDriverSubtitle: true,
      shortVoucherLabels: true,
    });
    expect(shortLedger.rows[0].subtitle).toBeNull();
    expect(shortLedger.rows[1].remarks).toBe('V · Outstanding');

    const onlyAliCash = applyLedgerPrintConfig(multiDriverRides, [], {
      ...DEFAULT_LEDGER_PRINT_CONFIG,
      includeVouchers: false,
      selectedDrivers: ['Ali'],
    });
    expect(onlyAliCash.rides).toHaveLength(1);
    expect(onlyAliCash.summary.cash_revenue).toBe(400);
    expect(onlyAliCash.summary.voucher_revenue).toBe(0);
  });
});
