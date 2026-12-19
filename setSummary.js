/** Set summary: what happened across the reps of the current set. */
const HIGH_RISK = 45; // same cut-off the rep log uses for a flagged rep
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const spread = (a) => (a.length < 2 ? 0 : Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2))));

export function summarizeSet(reps = []) {
  const n = reps.length;
  if (!n) return null;
  const risk = reps.map((r) => Number(r.peakRisk) || 0);
  const depths = reps.map((r) => Number(r.minDepthDeg)).filter((d) => d > 0);
  const secs = reps.map((r) => Number(r.durationSec)).filter((d) => d > 0);
  let best = 0, worst = 0;
  risk.forEach((v, i) => { if (v < risk[best]) best = i; if (v > risk[worst]) worst = i; });
  const half = Math.floor(n / 2);
  const drift = n < 4 ? null : mean(risk.slice(n - half)) - mean(risk.slice(0, half));
  return {
    total: n,
    flagged: risk.filter((v) => v > HIGH_RISK).length,
    avgRisk: Math.round(mean(risk)),
    avgDepth: depths.length ? Math.round(mean(depths)) : null,
    avgTempo: secs.length ? +mean(secs).toFixed(1) : null,
    tempoSpread: secs.length > 1 ? +spread(secs).toFixed(1) : null,
    bestRep: reps[best].repNumber,
    worstRep: reps[worst].repNumber,
    trend: drift === null ? 'short' : drift > 8 ? 'faded' : 'held'
  };
}

const TREND = {
  short: 'Too few reps to tell whether form faded. Aim for four or more.',
  held: 'Form held steady from the first reps to the last.',
  faded: 'Form got worse late in the set. Consider fewer reps or more rest.'
};

export class SetSummaryModal {
  constructor(getReps) {
    this.getReps = getReps;
    this.root = document.createElement('div');
    this.root.className = 'modal-backdrop';
    this.root.innerHTML = `<div class="modal-card setup-card" role="dialog" aria-modal="true" aria-labelledby="setSumTitle">
      <div class="modal-header"><h2 id="setSumTitle">Set summary</h2><button type="button" class="modal-close-btn" aria-label="Close">&times;</button></div>
      <div class="modal-body" id="setSumBody"></div></div>`;
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => { if (e.target === this.root || e.target.closest('.modal-close-btn')) this.close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  open() {
    const reps = this.getReps() || [];
    const s = summarizeSet(reps);
    const body = this.root.querySelector('#setSumBody');
    const el = (tag, text, cls) => { const x = document.createElement(tag); x.textContent = text; if (cls) x.className = cls; return x; };
    if (!s) {
      body.replaceChildren(el('p', 'No reps recorded yet. Start a set and come back to see how it went.', 'setup-note'));
    } else {
      const stat = (label, value) => { const d = el('div', '', 'stat'); d.append(el('strong', String(value)), el('span', label)); return d; };
      const grid = el('div', '', 'stat-grid');
      grid.append(
        stat('Reps', s.total), stat('Flagged reps', `${s.flagged} of ${s.total}`), stat('Average risk', `${s.avgRisk}%`),
        stat('Average depth', s.avgDepth === null ? 'n/a' : `${s.avgDepth}°`),
        stat('Tempo', s.avgTempo === null ? 'n/a' : `${s.avgTempo}s${s.tempoSpread ? ` (±${s.tempoSpread})` : ''}`),
        stat('Best / worst rep', `#${s.bestRep} / #${s.worstRep}`)
      );
      const table = document.createElement('table');
      table.className = 'rep-table';
      table.innerHTML = '<thead><tr><th>Rep</th><th>Time</th><th>Depth</th><th>Grade</th><th>Risk</th></tr></thead>';
      const tb = document.createElement('tbody');
      [...reps].sort((a, b) => a.repNumber - b.repNumber).forEach((r) => {
        const tr = document.createElement('tr');
        if ((Number(r.peakRisk) || 0) > HIGH_RISK) tr.className = 'flag';
        [`#${r.repNumber}`, `${r.durationSec}s`, r.minDepthDeg ? `${r.minDepthDeg}°` : 'n/a', r.grade || '', `${r.peakRisk || 0}%`]
          .forEach((t) => tr.append(el('td', t)));
        tb.append(tr);
      });
      table.append(tb);
      body.replaceChildren(grid, el('p', TREND[s.trend], 'setup-note'), table);
    }
    this.root.classList.add('active');
  }

  close() { this.root.classList.remove('active'); }
}
