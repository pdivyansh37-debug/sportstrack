/** Agreement between the app's angles and a reference measurement (e.g. protractor on a still frame). */
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

export function agreementStats(pairs) {
  const d = pairs.map((p) => p.app - p.ref);
  const n = d.length;
  if (!n) return null;
  const bias = mean(d);
  const sd = n > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - bias) ** 2, 0) / (n - 1)) : 0;
  const within = (deg) => Math.round((d.filter((x) => Math.abs(x) <= deg).length / n) * 100);
  return {
    n, bias, mae: mean(d.map(Math.abs)), rmse: Math.sqrt(mean(d.map((x) => x * x))),
    within5: within(5), within10: within(10), loaLow: bias - 1.96 * sd, loaHigh: bias + 1.96 * sd
  };
}

/** Suggested targets for coaching feedback. They are our own rule of thumb, not a published standard. */
export function verdict(stats, participants) {
  if (!stats) return 'Add measurements to see results.';
  if (participants < 20) return `Only ${participants} participant${participants === 1 ? '' : 's'} so far. Collect 20 to 30 before drawing conclusions.`;
  if (stats.mae <= 5 && Math.max(Math.abs(stats.loaLow), Math.abs(stats.loaHigh)) <= 10) return 'Within target: average error 5° or less and 95% of readings within 10°.';
  return 'Outside target. Review camera setup and the joint detection before relying on the angles.';
}
