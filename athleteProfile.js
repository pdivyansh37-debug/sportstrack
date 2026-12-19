/**
 * Athlete Profile & Longitudinal Session History Manager
 * Manages athlete data, injury history, and multi-session recovery trends using localStorage.
 */

export class AthleteProfileManager {
  constructor() {
    this.storageKey = 'acl_shield_athletes';
    this.activeAthleteKey = 'acl_shield_active_athlete_id';
    this.athletes = this.loadAthletes();
    this.activeAthleteId = this.loadActiveAthleteId();
    
    // Ensure default athlete exists
    if (this.athletes.length === 0) {
      const defaultAthlete = {
        id: 'athlete_default',
        name: 'Demo Athlete / Patient',
        sport: 'basketball',
        position: 'Guard / Wing',
        dominantLeg: 'Right',
        injuryHistory: 'None (Preventative Screening)',
        notes: 'Pre-season baseline biomechanical assessment',
        createdAt: new Date().toLocaleDateString(),
        sessions: []
      };
      this.athletes.push(defaultAthlete);
      this.activeAthleteId = defaultAthlete.id;
      this.save();
    }
  }

  loadAthletes() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const data = localStorage.getItem(this.storageKey);
        return data ? JSON.parse(data) : [];
      }
      return [];
    } catch (e) {
      return [];
    }
  }

  loadActiveAthleteId() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return localStorage.getItem(this.activeAthleteKey) || (this.athletes[0] ? this.athletes[0].id : null);
      }
    } catch (e) {}
    return this.athletes[0] ? this.athletes[0].id : null;
  }

  save() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(this.storageKey, JSON.stringify(this.athletes));
        if (this.activeAthleteId) {
          localStorage.setItem(this.activeAthleteKey, this.activeAthleteId);
        }
      }
    } catch (e) {
      console.warn('Failed to save athlete data', e);
    }
  }

  getActiveAthlete() {
    return this.athletes.find(a => a.id === this.activeAthleteId) || this.athletes[0];
  }

  setActiveAthlete(id) {
    this.activeAthleteId = id;
    this.save();
  }

  updateAthlete(id, athleteData) {
    const athlete = this.athletes.find(a => a.id === id);
    if (!athlete) return null;
    if (athleteData.name !== undefined) athlete.name = athleteData.name;
    if (athleteData.sport !== undefined) athlete.sport = athleteData.sport;
    if (athleteData.position !== undefined) athlete.position = athleteData.position;
    if (athleteData.dominantLeg !== undefined) athlete.dominantLeg = athleteData.dominantLeg;
    if (athleteData.injuryHistory !== undefined) athlete.injuryHistory = athleteData.injuryHistory;
    if (athleteData.notes !== undefined) athlete.notes = athleteData.notes;
    for (const k of ['goal', 'muscles', 'weightKg', 'heightCm', 'setupDone']) {
      if (athleteData[k] !== undefined) athlete[k] = athleteData[k];
    }
    this.save();
    return athlete;
  }

  createAthlete(athleteData) {
    const newAthlete = {
      id: 'athlete_' + Date.now(),
      name: athleteData.name || 'New Athlete',
      sport: athleteData.sport || 'general',
      position: athleteData.position || 'General',
      dominantLeg: athleteData.dominantLeg || 'Right',
      injuryHistory: athleteData.injuryHistory || 'None',
      notes: athleteData.notes || '',
      createdAt: new Date().toLocaleDateString(),
      sessions: []
    };
    this.athletes.push(newAthlete);
    this.activeAthleteId = newAthlete.id;
    this.save();
    return newAthlete;
  }

  saveSessionToActiveAthlete(sessionSummary) {
    const athlete = this.getActiveAthlete();
    if (!athlete) return;

    if (!athlete.sessions) {
      athlete.sessions = [];
    }

    const sessionRecord = {
      sessionId: 'sess_' + Date.now(),
      date: new Date().toLocaleDateString(),
      time: new Date().toLocaleTimeString(),
      mode: sessionSummary.mode || 'Strength AI',
      sport: sessionSummary.sport || athlete.sport,
      exercise: sessionSummary.exercise || 'Squat Assessment',
      durationSeconds: sessionSummary.durationSeconds || 0,
      totalReps: sessionSummary.totalReps || 0,
      maxRiskScore: sessionSummary.maxRiskScore || 0,
      avgRiskScore: sessionSummary.avgRiskScore || 0,
      lessScore: sessionSummary.lessScore || 0,
      jumpHeightCm: sessionSummary.jumpHeightCm || 0,
      asymmetryIndex: sessionSummary.asymmetryIndex || 0,
      maxValgusCollapse: sessionSummary.maxValgusCollapse || 0
    };

    athlete.sessions.unshift(sessionRecord);
    // Keep last 30 sessions per athlete
    if (athlete.sessions.length > 30) {
      athlete.sessions = athlete.sessions.slice(0, 30);
    }

    this.save();
    return sessionRecord;
  }

  /** Merge athletes/sessions loaded from the cloud. Returns true if anything was added. */
  mergeCloud(data) {
    if (!data) return false;
    let changed = false;
    for (const row of data.athletes || []) {
      if (this.athletes.some((a) => a.id === row.id)) continue;
      this.athletes.push({
        id: row.id, name: row.name, sport: row.sport, position: row.position,
        dominantLeg: row.dominant_leg, injuryHistory: row.injury_history, notes: row.notes || '',
        goal: row.goal || undefined, muscles: row.focus_muscles || [], weightKg: row.weight_kg ? Number(row.weight_kg) : undefined,
        heightCm: row.height_cm ? Number(row.height_cm) : undefined, setupDone: Boolean(row.goal),
        createdAt: new Date(row.created_at).toLocaleDateString(), sessions: []
      });
      changed = true;
    }
    for (const s of data.sessions || []) {
      const athlete = this.athletes.find((a) => a.id === s.athlete_id);
      if (!athlete || (athlete.sessions || []).some((x) => x.sessionId === s.id)) continue;
      const when = new Date(s.created_at);
      (athlete.sessions = athlete.sessions || []).push({
        sessionId: s.id, date: when.toLocaleDateString(), time: when.toLocaleTimeString(), mode: s.mode, sport: s.sport,
        exercise: s.exercise, durationSeconds: s.duration_seconds, totalReps: s.total_reps, maxRiskScore: s.max_risk_score,
        avgRiskScore: s.avg_risk_score, lessScore: s.less_score, jumpHeightCm: Number(s.jump_height_cm),
        asymmetryIndex: s.asymmetry_index, maxValgusCollapse: Number(s.max_valgus_collapse), _ts: when.getTime()
      });
      changed = true;
    }
    this.athletes.forEach((a) => a.sessions && a.sessions.sort((x, y) => (y._ts || 0) - (x._ts || 0)));
    if (changed) this.save();
    return changed;
  }

  deleteAthlete(id) {
    if (this.athletes.length <= 1) {
      alert('Cannot delete the only remaining profile.');
      return false;
    }
    this.athletes = this.athletes.filter(a => a.id !== id);
    if (this.activeAthleteId === id) {
      this.activeAthleteId = this.athletes[0].id;
    }
    this.save();
    return true;
  }

  ensureAthleteForUser(user) {
    if (!user || !user.name) return this.getActiveAthlete();
    let athlete = this.athletes.find(a => a.name.toLowerCase() === user.name.toLowerCase() || a.id === 'user_' + user.id);
    if (!athlete) {
      athlete = {
        id: 'user_' + user.id,
        name: user.name,
        sport: user.sport || 'basketball',
        position: user.role || 'Athlete',
        dominantLeg: 'Right',
        injuryHistory: 'None (Preventative Screening)',
        notes: `Account profile for ${user.email || user.name}`,
        createdAt: new Date().toLocaleDateString(),
        sessions: []
      };
      this.athletes.unshift(athlete);
    }
    this.activeAthleteId = athlete.id;
    this.save();
    return athlete;
  }
}

