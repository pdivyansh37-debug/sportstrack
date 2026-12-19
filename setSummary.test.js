import { describe, it, expect } from 'vitest';
import { summarizeSet } from './setSummary.js';

const rep = (n, risk, depth = 90, sec = 3) => ({ repNumber: n, peakRisk: risk, minDepthDeg: depth, durationSec: sec });

describe('summarizeSet', () => {
  it('returns null for an empty set', () => expect(summarizeSet([])).toBeNull());
  it('counts flagged reps and picks best and worst', () => {
    const s = summarizeSet([rep(1, 10), rep(2, 50), rep(3, 20)]);
    expect(s).toMatchObject({ total: 3, flagged: 1, bestRep: 1, worstRep: 2, avgDepth: 90, trend: 'short' });
  });
  it('detects form fading late in a set', () => {
    expect(summarizeSet([rep(1, 10), rep(2, 12), rep(3, 40), rep(4, 45)]).trend).toBe('faded');
    expect(summarizeSet([rep(1, 20), rep(2, 22), rep(3, 21), rep(4, 20)]).trend).toBe('held');
  });
});
