/**
 * Training setup: asks what the lifter is training for, which muscles to cover, and their
 * weight and height, then shows the resulting plan and applies it to the app.
 */
const GOALS = [
  { id: 'strength', label: 'Get stronger', note: 'Heavy compound lifts' },
  { id: 'hypertrophy', label: 'Build muscle', note: 'Volume and control' },
  { id: 'crossfit', label: 'Fitness and conditioning', note: 'Mixed, athletic work' },
  { id: 'mobility', label: 'Mobility and rehab', note: 'Light load, full range' }
];
const MUSCLES = ['Legs', 'Glutes', 'Back', 'Chest', 'Shoulders', 'Arms', 'Core'];
// What the camera can currently track, and which muscles each exercise covers.
const EXERCISES = {
  squat: { name: 'Squat', muscles: ['Legs', 'Glutes', 'Core'] },
  deadlift: { name: 'Deadlift', muscles: ['Back', 'Glutes', 'Legs'] },
  lunge: { name: 'Split squat or lunge', muscles: ['Legs', 'Glutes'] },
  single_leg_squat: { name: 'Single-leg squat', muscles: ['Legs', 'Glutes', 'Core'] },
  drop_jump: { name: 'Box jump', muscles: ['Legs'] },
  bicep_curl: { name: 'Bicep curl', muscles: ['Arms'] }
};
const LIMITS = { kg: [25, 300], cm: [100, 230] };

export const goalLabel = (id) => GOALS.find((g) => g.id === id)?.label || '';

export function recommendExercises(goal, muscles) {
  const wanted = new Set(muscles);
  return Object.entries(EXERCISES)
    .filter(([id]) => !(goal === 'mobility' && (id === 'drop_jump' || id === 'deadlift')))
    .map(([id, e]) => ({ id, name: e.name, hits: e.muscles.filter((m) => wanted.has(m)) }))
    .filter((e) => e.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length);
}

export class TrainingSetup {
  constructor({ athleteManager, onApply, onSaved }) {
    this.athletes = athleteManager;
    this.onApply = onApply;
    this.onSaved = onSaved;
    this.step = 1;
    this.root = document.createElement('div');
    this.root.className = 'modal-backdrop';
    this.root.innerHTML = `
      <div class="modal-card setup-card" role="dialog" aria-modal="true" aria-labelledby="setupTitle">
        <div class="modal-header"><h2 id="setupTitle">Set up your training</h2>
          <button type="button" class="modal-close-btn" data-act="close" aria-label="Close">&times;</button></div>
        <ol class="setup-steps"><li>Training type</li><li>Muscles</li><li>Body</li><li>Your plan</li></ol>
        <div class="modal-body setup-body">
          <section data-step="1"><h3>What are you training for?</h3><div class="choice-grid">
            ${GOALS.map((g) => `<label class="choice"><input type="radio" name="setupGoal" value="${g.id}"><span><strong>${g.label}</strong><small>${g.note}</small></span></label>`).join('')}
          </div></section>
          <section data-step="2"><h3>Which muscles do you want to cover?</h3>
            <div class="chip-row">${MUSCLES.map((m) => `<label class="chip"><input type="checkbox" name="setupMuscle" value="${m}"><span>${m}</span></label>`).join('')}
              <label class="chip"><input type="checkbox" id="setupAllMuscles"><span>Full body</span></label></div>
            <p class="setup-note">The camera can track legs, glutes, back, core and biceps today. Chest and shoulder exercises are not supported yet.</p></section>
          <section data-step="3"><h3>Your body measurements</h3><div class="field-row">
            <label class="field">Weight<span class="field-pair"><input id="setupWeight" type="number" inputmode="decimal" min="1" step="0.1" autocomplete="off">
              <select id="setupWeightUnit" aria-label="Weight unit"><option value="kg">kg</option><option value="lb">lb</option></select></span></label>
            <label class="field">Height<span class="field-pair"><span id="setupHeightCm"><input id="setupHeight" type="number" inputmode="decimal" min="1" step="0.1" autocomplete="off"></span>
              <span id="setupHeightFt" hidden><input id="setupFeet" type="number" min="1" max="8" aria-label="Feet" placeholder="ft"><input id="setupInches" type="number" min="0" max="11" aria-label="Inches" placeholder="in"></span>
              <select id="setupHeightUnit" aria-label="Height unit"><option value="cm">cm</option><option value="ft">ft / in</option></select></span></label></div>
            <p class="setup-note">Stored on your profile only. You can change it any time.</p></section>
          <section data-step="4"><h3>Your plan</h3><dl id="setupSummary" class="summary-list"></dl></section>
          <p id="setupError" class="setup-error" role="alert"></p>
        </div>
        <div class="modal-footer"><button type="button" class="btn-secondary" data-act="back">Back</button>
          <button type="button" class="btn-primary" data-act="next">Next</button></div>
      </div>`;
    document.body.appendChild(this.root);
    this.q = (s) => this.root.querySelector(s);
    this.root.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close' || e.target === this.root) this.close();
      if (act === 'back') this.go(this.step - 1);
      if (act === 'next') this.next();
    });
    this.q('#setupAllMuscles').addEventListener('change', (e) =>
      this.root.querySelectorAll('[name=setupMuscle]').forEach((c) => { c.checked = e.target.checked; }));
    this.q('#setupHeightUnit').addEventListener('change', (e) => {
      this.q('#setupHeightCm').hidden = e.target.value !== 'cm';
      this.q('#setupHeightFt').hidden = e.target.value !== 'ft';
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.root.classList.contains('active')) this.close(); });
  }

  /** Open for the active athlete; saved answers are pre-filled so this doubles as "edit plan". */
  open() {
    const a = this.athletes.getActiveAthlete();
    if (!a) return;
    const goal = this.root.querySelector(`[name=setupGoal][value="${a.goal}"]`);
    if (goal) goal.checked = true;
    this.root.querySelectorAll('[name=setupMuscle]').forEach((c) => { c.checked = (a.muscles || []).includes(c.value); });
    if (a.weightKg) { this.q('#setupWeightUnit').value = 'kg'; this.q('#setupWeight').value = a.weightKg; }
    if (a.heightCm) { this.q('#setupHeightUnit').value = 'cm'; this.q('#setupHeightCm').hidden = false; this.q('#setupHeightFt').hidden = true; this.q('#setupHeight').value = a.heightCm; }
    this.root.classList.add('active');
    this.go(a.setupDone ? 4 : 1);
  }

  maybeOpen() {
    const a = this.athletes.getActiveAthlete();
    if (a && !a.setupDone) this.open();
  }

  close() { this.root.classList.remove('active'); }

  read() {
    const goal = this.root.querySelector('[name=setupGoal]:checked')?.value || null;
    const muscles = [...this.root.querySelectorAll('[name=setupMuscle]:checked')].map((c) => c.value);
    const w = parseFloat(this.q('#setupWeight').value);
    const weightKg = this.q('#setupWeightUnit').value === 'lb' ? w * 0.45359237 : w;
    let heightCm;
    if (this.q('#setupHeightUnit').value === 'ft') {
      heightCm = ((parseFloat(this.q('#setupFeet').value) || 0) * 12 + (parseFloat(this.q('#setupInches').value) || 0)) * 2.54;
    } else heightCm = parseFloat(this.q('#setupHeight').value);
    return { goal, muscles, weightKg: +weightKg.toFixed(1), heightCm: +heightCm.toFixed(1) };
  }

  problem(step, d) {
    if (step === 1 && !d.goal) return 'Pick what you are training for.';
    if (step === 2 && !d.muscles.length) return 'Pick at least one muscle group, or Full body.';
    if (step === 3) {
      if (!(d.weightKg >= LIMITS.kg[0] && d.weightKg <= LIMITS.kg[1])) return `Enter a weight between ${LIMITS.kg[0]} and ${LIMITS.kg[1]} kg (about 55 to 660 lb).`;
      if (!(d.heightCm >= LIMITS.cm[0] && d.heightCm <= LIMITS.cm[1])) return `Enter a height between ${LIMITS.cm[0]} and ${LIMITS.cm[1]} cm (3 ft 4 in to 7 ft 6 in).`;
    }
    return '';
  }

  next() {
    const d = this.read();
    const err = this.problem(this.step, d);
    this.q('#setupError').textContent = err;
    if (err) return;
    if (this.step < 4) return this.go(this.step + 1);
    this.save(d);
  }

  go(n) {
    this.step = Math.max(1, Math.min(4, n));
    this.q('#setupError').textContent = '';
    this.root.querySelectorAll('[data-step]').forEach((s) => { s.hidden = Number(s.dataset.step) !== this.step; });
    this.root.querySelectorAll('.setup-steps li').forEach((li, i) => {
      li.classList.toggle('current', i + 1 === this.step);
      li.classList.toggle('done', i + 1 < this.step);
      li.toggleAttribute('aria-current', i + 1 === this.step);
    });
    this.q('[data-act=back]').hidden = this.step === 1;
    this.q('[data-act=next]').textContent = this.step === 4 ? 'Start training' : this.step === 3 ? 'See my plan' : 'Next';
    if (this.step === 4) this.renderSummary(this.read());
  }

  renderSummary(d) {
    const recs = recommendExercises(d.goal, d.muscles);
    const unsupported = d.muscles.filter((m) => !recs.some((r) => r.hits.includes(m)));
    const row = (k, v) => { const r = document.createDocumentFragment(); const dt = document.createElement('dt'); const dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; r.append(dt, dd); return r; };
    const lb = Math.round(d.weightKg / 0.45359237);
    const inches = Math.round(d.heightCm / 2.54);
    this.q('#setupSummary').replaceChildren(
      row('Training for', GOALS.find((g) => g.id === d.goal)?.label || ''),
      row('Muscles', d.muscles.join(', ')),
      row('Weight', `${d.weightKg} kg (${lb} lb)`),
      row('Height', `${d.heightCm} cm (${Math.floor(inches / 12)} ft ${inches % 12} in)`),
      row('Exercises to track', recs.length ? recs.map((r) => r.name).join(', ') : 'None of your muscle groups can be tracked yet'),
      ...(unsupported.length ? [row('Not tracked yet', unsupported.join(', '))] : [])
    );
  }

  save(d) {
    const a = this.athletes.getActiveAthlete();
    if (!a) return;
    const recs = recommendExercises(d.goal, d.muscles);
    this.athletes.updateAthlete(a.id, { sport: d.goal, goal: d.goal, muscles: d.muscles, weightKg: d.weightKg, heightCm: d.heightCm, setupDone: true });
    this.onSaved?.(this.athletes.getActiveAthlete());
    this.close();
    this.onApply?.({ goal: d.goal, exerciseId: recs[0]?.id || null });
  }
}
