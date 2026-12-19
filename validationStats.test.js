import { describe, it, expect } from 'vitest';
import { agreementStats, verdict } from './validationStats.js';

describe('agreementStats', () => {
  it('is null with no data', () => expect(agreementStats([])).toBeNull());
  it('computes bias, MAE and tolerance shares', () => {
    const s = agreementStats([{ ref: 90, app: 92 }, { ref: 100, app: 97 }, { ref: 80, app: 91 }]);
    expect(s.bias).toBeCloseTo(10 / 3, 5);
    expect(s.mae).toBeCloseTo(16 / 3, 5);
    expect(s.within5).toBe(67);
    expect(s.within10).toBe(67);
  });
  it('asks for more participants before judging', () => {
    expect(verdict(agreementStats([{ ref: 90, app: 91 }]), 1)).toMatch(/20 to 30/);
  });
});
