import { describe, it, expect } from 'vitest';
import { formatAmount, formatPercent, formatSar, formatSignedAmount, formatSignedSar } from './format';

describe('format helpers', () => {
  it('omits trailing .00 for zero and whole numbers', () => {
    expect(formatAmount(0)).toBe('0');
    expect(formatAmount(-0)).toBe('0');
    expect(formatAmount(500)).toBe('500');
    expect(formatAmount(1250)).toBe('1,250');
    expect(formatAmount('10000.00')).toBe('10,000');
    expect(formatSar(0)).toBe('SAR 0');
    expect(formatSar(1500)).toBe('SAR 1,500');
  });

  it('preserves real fractional decimals cleanly to 2 places', () => {
    expect(formatAmount(12.5)).toBe('12.50');
    expect(formatAmount(33.333)).toBe('33.33');
    expect(formatAmount(99.999)).toBe('100');
    expect(formatSar(245.5)).toBe('SAR 245.50');
  });

  it('handles negative, signed, and non-finite values', () => {
    expect(formatSignedAmount(-500)).toBe('−500');
    expect(formatSignedAmount(0)).toBe('0');
    expect(formatSar(-200)).toBe('−SAR 200');
    expect(formatSignedSar(1000)).toBe('+SAR 1,000');
    expect(formatSignedSar(-250.5)).toBe('−SAR 250.50');
    expect(formatSignedSar(0)).toBe('SAR 0');
    expect(formatAmount(null)).toBe('0');
    expect(formatAmount(undefined)).toBe('0');
    expect(formatAmount(Number.NaN)).toBe('0');
  });

  it('formats percentages without redundant .0', () => {
    expect(formatPercent(35)).toBe('35%');
    expect(formatPercent(32.5)).toBe('32.5%');
    expect(formatPercent(0)).toBe('0%');
  });
});
