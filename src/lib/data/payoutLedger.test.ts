import { describe, expect, it } from 'vitest';

function computeTwoWayBalance(input: {
  opening: number;
  cashCollected: number;
  vouchersCollectedByDriver: number;
  expensesPaidByDriver: number;
  earnedPay: number;
  handoversConfirmed: number;
  payoutsPaidToDriver: number;
}) {
  return (
    Math.round(
      (input.opening +
        input.cashCollected +
        input.vouchersCollectedByDriver -
        input.expensesPaidByDriver -
        input.earnedPay -
        input.handoversConfirmed +
        input.payoutsPaidToDriver) *
        100
    ) / 100
  );
}

describe('driver two-way payout ledger equation', () => {
  it('clears a negative company-owes-driver balance cleanly to zero when paid out', () => {
    // 500 cash + 0 driver vouchers - 100 driver expenses - 315 earned pay - 400 handed over = -315
    const beforePayout = computeTwoWayBalance({
      opening: 0,
      cashCollected: 500,
      vouchersCollectedByDriver: 0,
      expensesPaidByDriver: 100,
      earnedPay: 315,
      handoversConfirmed: 400,
      payoutsPaidToDriver: 0,
    });
    expect(beforePayout).toBe(-315);

    const afterPayout = computeTwoWayBalance({
      opening: 0,
      cashCollected: 500,
      vouchersCollectedByDriver: 0,
      expensesPaidByDriver: 100,
      earnedPay: 315,
      handoversConfirmed: 400,
      payoutsPaidToDriver: 315,
    });
    expect(afterPayout).toBe(0);
  });

  it('tracks mid-month advance as positive driver balance offset by future earned pay', () => {
    const afterAdvance = computeTwoWayBalance({
      opening: 0,
      cashCollected: 0,
      vouchersCollectedByDriver: 0,
      expensesPaidByDriver: 0,
      earnedPay: 0,
      handoversConfirmed: 0,
      payoutsPaidToDriver: 500,
    });
    expect(afterAdvance).toBe(500);

    const atMonthEnd = computeTwoWayBalance({
      opening: 0,
      cashCollected: 0,
      vouchersCollectedByDriver: 0,
      expensesPaidByDriver: 0,
      earnedPay: 1200,
      handoversConfirmed: 0,
      payoutsPaidToDriver: 500,
    });
    expect(atMonthEnd).toBe(-700);
  });
});
