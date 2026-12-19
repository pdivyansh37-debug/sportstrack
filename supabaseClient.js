/**
 * Supabase client (REST, no SDK): email/password accounts + per-user storage of
 * athletes and sessions. Every row belongs to the signed-in user (see supabase_schema.sql).
 */
const ENV = (typeof import.meta !== 'undefined' && import.meta.env) || {};
const DEFAULT_URL = ENV.VITE_SUPABASE_URL || 'https://kvmwraoffopflettlbnm.supabase.co';
const DEFAULT_KEY = ENV.VITE_SUPABASE_ANON_KEY || '';
const KEYS = { url: 'acl_shield_supabase_url', key: 'acl_shield_supabase_anon_key', session: 'repshield_sb_session' };

const ls = {
  get: (k) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
  del: (k) => { try { window.localStorage.removeItem(k); } catch { /* storage unavailable */ } }
};

export class SupabaseClient {
  constructor() {
    this.url = (ls.get(KEYS.url) || DEFAULT_URL).trim().replace(/\/+$/, '');
    this.anonKey = (ls.get(KEYS.key) || DEFAULT_KEY).trim();
    try { this.session = JSON.parse(ls.get(KEYS.session) || 'null'); } catch { this.session = null; }
  }

  configure(url, anonKey) {
    this.url = (url || DEFAULT_URL).trim().replace(/\/+$/, '');
    this.anonKey = (anonKey || '').trim();
    ls.set(KEYS.url, this.url);
    if (this.anonKey) ls.set(KEYS.key, this.anonKey); else ls.del(KEYS.key);
  }

  isConfigured() { return Boolean(this.url && this.anonKey.length > 20); }
  isSignedIn() { return Boolean(this.session?.access_token); }
  getUserEmail() { return this.session?.user?.email || null; }

  /* ---------- Auth ---------- */
  async #auth(path, body) {
    try {
      const res = await fetch(`${this.url}/auth/v1/${path}`, {
        method: 'POST',
        headers: { apikey: this.anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = data.msg || data.error_description || data.message || `HTTP ${res.status}`;
        return { ok: false, invalid: res.status === 400 && /invalid/i.test(message), message };
      }
      return { ok: true, data };
    } catch (err) {
      return { ok: false, message: err.message || 'Network error' };
    }
  }

  #store(data) {
    if (!data?.access_token) return false;
    this.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user
    };
    ls.set(KEYS.session, JSON.stringify(this.session));
    return true;
  }

  async signUp(email, password, name = '', extra = {}) {
    if (!this.isConfigured()) return { ok: false, message: 'Cloud sync is not configured.' };
    const r = await this.#auth('signup', { email, password, data: { name, ...extra } });
    if (!r.ok) return r;
    const signedIn = this.#store(r.data);
    return { ok: true, needsConfirmation: !signedIn };
  }

  async signIn(email, password) {
    if (!this.isConfigured()) return { ok: false, message: 'Cloud sync is not configured.' };
    const r = await this.#auth('token?grant_type=password', { email, password });
    if (!r.ok) return r;
    this.#store(r.data);
    return { ok: true };
  }

  async signInWithIdToken(idToken, provider = 'google') {
    if (!this.isConfigured()) return { ok: false, message: 'Cloud sync is not configured.' };
    const r = await this.#auth('token?grant_type=id_token', { provider, id_token: idToken });
    if (!r.ok) return r;
    this.#store(r.data);
    return { ok: true };
  }

  /** The signed-in account in the shape the app uses, or null. */
  getUser() {
    const u = this.session?.user;
    if (!u) return null;
    const m = u.user_metadata || {};
    return {
      id: u.id, email: u.email, name: m.name || m.full_name || (u.email || '').split('@')[0],
      avatarUrl: m.avatar_url || m.picture || '', role: m.role || 'Lifter', sport: m.sport || 'strength',
      provider: u.app_metadata?.provider === 'google' ? 'google' : 'email', lastLogin: new Date().toISOString()
    };
  }

  async signOut() {
    if (this.isSignedIn()) {
      fetch(`${this.url}/auth/v1/logout`, { method: 'POST', headers: this.#headers() }).catch(() => {});
    }
    this.session = null;
    ls.del(KEYS.session);
  }

  async #token() {
    if (!this.session) return null;
    if (this.session.expires_at - 60 > Date.now() / 1000) return this.session.access_token;
    const r = await this.#auth('token?grant_type=refresh_token', { refresh_token: this.session.refresh_token });
    if (r.ok && this.#store(r.data)) return this.session.access_token;
    this.session = null;
    ls.del(KEYS.session);
    return null;
  }

  #headers(token = this.session?.access_token, extra = {}) {
    return { apikey: this.anonKey, Authorization: `Bearer ${token || this.anonKey}`, 'Content-Type': 'application/json', ...extra };
  }

  /* ---------- Data ---------- */
  async #rest(path, { method = 'GET', body, prefer } = {}) {
    const token = await this.#token();
    if (!token) throw new Error('Not signed in to cloud sync.');
    const res = await fetch(`${this.url}/rest/v1/${path}`, {
      method,
      headers: this.#headers(token, prefer ? { Prefer: prefer } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
    return method === 'GET' ? res.json() : null;
  }

  async testConnection() {
    if (!this.isConfigured()) return { ok: false, message: 'Add your Supabase anon key first.' };
    try {
      const res = await fetch(`${this.url}/rest/v1/athletes?select=id&limit=1`, { headers: this.#headers(null) });
      if (!res.ok) return { ok: false, message: `HTTP ${res.status}: ${(await res.text()).slice(0, 120)}` };
      return { ok: true, message: 'Connected to Supabase.' };
    } catch (err) {
      return { ok: false, message: err.message || 'Network error' };
    }
  }

  static athleteRow = (a) => ({
    id: a.id, name: a.name, sport: a.sport || 'general', position: a.position || 'General',
    dominant_leg: a.dominantLeg || 'Right', injury_history: a.injuryHistory || 'None', notes: a.notes || '',
    goal: a.goal || null, focus_muscles: a.muscles || [], weight_kg: a.weightKg || null, height_cm: a.heightCm || null
  });

  static sessionRow = (athleteId, s, payload) => ({
    id: s.sessionId, athlete_id: athleteId, clinic_name: s.clinicName || 'RepShield',
    mode: s.mode || 'Strength AI', sport: s.sport || 'general', exercise: s.exercise || 'Squat',
    duration_seconds: Math.round(Number(s.durationSeconds) || 0), total_reps: Number(s.totalReps) || 0,
    max_risk_score: Math.round(Number(s.maxRiskScore) || 0), avg_risk_score: Math.round(Number(s.avgRiskScore) || 0),
    less_score: Math.round(Number(s.lessScore) || 0), jump_height_cm: Number(s.jumpHeightCm) || 0,
    hang_time_ms: Math.round(Number(s.hangTimeMs) || 0), ground_contact_ms: Math.round(Number(s.groundContactMs) || 0),
    rsi: Number(s.rsi) || 0, asymmetry_index: Math.round(Number(s.asymmetryIndex) || 0),
    max_valgus_collapse: Number(s.maxValgusCollapse) || 0, payload: payload || {}
  });

  async #upsert(table, rows) {
    if (!rows.length) return;
    await this.#rest(`${table}?on_conflict=id`, { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' });
  }

  async saveSession(athlete, record, payload) {
    if (!this.isSignedIn() || !athlete || !record) return false;
    try {
      await this.#upsert('athletes', [SupabaseClient.athleteRow(athlete)]);
      await this.#upsert('sessions', [SupabaseClient.sessionRow(athlete.id, record, payload)]);
      return true;
    } catch (e) { console.warn('Cloud save failed:', e.message); return false; }
  }

  /** Upload everything stored locally (safe to repeat: rows are upserted by id). */
  async pushAll(athletes) {
    if (!this.isSignedIn()) return false;
    try {
      await this.#upsert('athletes', athletes.map(SupabaseClient.athleteRow));
      await this.#upsert('sessions', athletes.flatMap((a) => (a.sessions || []).map((s) => SupabaseClient.sessionRow(a.id, s))));
      return true;
    } catch (e) { console.warn('Cloud upload failed:', e.message); return false; }
  }

  async fetchAll() {
    try {
      const [athletes, sessions] = await Promise.all([
        this.#rest('athletes?select=*&order=created_at.asc'),
        this.#rest('sessions?select=*&order=created_at.desc&limit=500')
      ]);
      return { athletes, sessions };
    } catch (e) { console.warn('Cloud load failed:', e.message); return null; }
  }

  async syncAthlete(athlete) {
    if (!this.isSignedIn() || !athlete) return false;
    try { await this.#upsert('athletes', [SupabaseClient.athleteRow(athlete)]); return true; } catch { return false; }
  }

  async deleteAthlete(id) {
    if (!this.isSignedIn()) return false;
    try { await this.#rest(`athletes?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }); return true; } catch { return false; }
  }
}
