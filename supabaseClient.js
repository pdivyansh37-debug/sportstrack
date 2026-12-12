/**
 * Lightweight Supabase REST Client (Zero external SDK dependencies)
 * Syncs athlete profiles and biomechanical screening sessions to Supabase PostgreSQL.
 */

const DEFAULT_SUPABASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_SUPABASE_URL) ||
  'https://kvmwraoffopflettlbnm.supabase.co';

const DEFAULT_SUPABASE_ANON_KEY =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_SUPABASE_ANON_KEY) ||
  '';

export class SupabaseClient {
  constructor() {
    this.urlKey = 'acl_shield_supabase_url';
    this.anonKeyStorage = 'acl_shield_supabase_anon_key';
    this.url = this.loadUrl();
    this.anonKey = this.loadAnonKey();
  }

  loadUrl() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = window.localStorage.getItem(this.urlKey);
        if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
      }
    } catch (e) {}
    return DEFAULT_SUPABASE_URL;
  }

  loadAnonKey() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = window.localStorage.getItem(this.anonKeyStorage);
        if (saved && saved.trim()) return saved.trim();
      }
    } catch (e) {}
    return DEFAULT_SUPABASE_ANON_KEY;
  }

  configure(url, anonKey) {
    const cleanUrl = (url || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
    const cleanKey = (anonKey || '').trim();
    this.url = cleanUrl;
    this.anonKey = cleanKey;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(this.urlKey, cleanUrl);
        if (cleanKey) {
          window.localStorage.setItem(this.anonKeyStorage, cleanKey);
        } else {
          window.localStorage.removeItem(this.anonKeyStorage);
        }
      }
    } catch (e) {}
  }

  isConfigured() {
    return Boolean(this.url && this.anonKey && this.anonKey.length > 20);
  }

  headers(extra = {}) {
    return {
      apikey: this.anonKey,
      Authorization: `Bearer ${this.anonKey}`,
      'Content-Type': 'application/json',
      ...extra
    };
  }

  async testConnection() {
    if (!this.isConfigured()) {
      return { ok: false, message: 'Add your Supabase Anon Public Key first.' };
    }
    try {
      const res = await fetch(`${this.url}/rest/v1/athletes?select=id&limit=1`, {
        method: 'GET',
        headers: this.headers()
      });
      if (!res.ok) {
        const errText = await res.text();
        return { ok: false, message: `HTTP ${res.status}: ${errText.slice(0, 120)}` };
      }
      return { ok: true, message: 'Connected to Supabase PostgreSQL!' };
    } catch (err) {
      return { ok: false, message: err.message || 'Network error' };
    }
  }

  async upsertAthlete(athlete, userEmail = 'guest@aclshield.local') {
    if (!this.isConfigured() || !athlete) return false;
    try {
      const res = await fetch(`${this.url}/rest/v1/athletes`, {
        method: 'POST',
        headers: this.headers({ Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({
          id: athlete.id,
          user_email: userEmail,
          name: athlete.name,
          sport: athlete.sport || 'general',
          position: athlete.position || 'General',
          dominant_leg: athlete.dominantLeg || 'Right',
          injury_history: athlete.injuryHistory || 'None',
          notes: athlete.notes || ''
        })
      });
      return res.ok;
    } catch (e) {
      console.warn('Supabase athlete sync notice:', e);
      return false;
    }
  }

  async saveSession(athlete, sessionRecord, userEmail = 'guest@aclshield.local') {
    if (!this.isConfigured() || !athlete || !sessionRecord) return false;
    await this.upsertAthlete(athlete, userEmail);
    try {
      const res = await fetch(`${this.url}/rest/v1/sessions`, {
        method: 'POST',
        headers: this.headers({ Prefer: 'resolution=merge-duplicates' }),
        body: JSON.stringify({
          id: sessionRecord.sessionId,
          athlete_id: athlete.id,
          user_email: userEmail,
          clinic_name: sessionRecord.clinicName || 'ACL-Shield Movement Lab',
          mode: sessionRecord.mode || 'ACL-Shield',
          sport: sessionRecord.sport || athlete.sport || 'general',
          exercise: sessionRecord.exercise || 'Squat Assessment',
          duration_seconds: Number(sessionRecord.durationSeconds) || 0,
          total_reps: Number(sessionRecord.totalReps) || 0,
          max_risk_score: Number(sessionRecord.maxRiskScore) || 0,
          avg_risk_score: Number(sessionRecord.avgRiskScore) || 0,
          less_score: Number(sessionRecord.lessScore) || 0,
          jump_height_cm: Number(sessionRecord.jumpHeightCm) || 0,
          hang_time_ms: Number(sessionRecord.hangTimeMs) || 0,
          ground_contact_ms: Number(sessionRecord.groundContactMs) || 0,
          rsi: Number(sessionRecord.rsi) || 0,
          asymmetry_index: Number(sessionRecord.asymmetryIndex) || 0,
          max_valgus_collapse: Number(sessionRecord.maxValgusCollapse) || 0
        })
      });
      return res.ok;
    } catch (e) {
      console.warn('Supabase session sync notice:', e);
      return false;
    }
  }
}
