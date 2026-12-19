/**
 * RepShield authentication.
 * Accounts live in Supabase (email/password and Google). Nothing about a password is stored
 * in the browser. Guest mode is local-only: no account, no cloud sync.
 */
const GUEST_KEY = 'acl_shield_auth_user';
const GOOGLE_ID_KEY = 'acl_shield_google_client_id';
const OLD_USERS_KEY = 'acl_shield_registered_users'; // password hashes from the old local sign-in
const PLACEHOLDER_GOOGLE_ID = 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ls = {
  get: (k) => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set: (k, v) => { try { globalThis.localStorage?.setItem(k, v); } catch { /* storage unavailable */ } },
  del: (k) => { try { globalThis.localStorage?.removeItem(k); } catch { /* storage unavailable */ } }
};

export class AuthManager {
  constructor() {
    this.cloud = null;
    this.listeners = [];
    ls.del(OLD_USERS_KEY);
    try { const g = JSON.parse(ls.get(GUEST_KEY) || 'null'); this.guest = g?.provider === 'guest' ? g : null; } catch { this.guest = null; }
    this.googleClientId = (ls.get(GOOGLE_ID_KEY) || '').trim();
  }

  /** Connect the Supabase client that owns the account session. */
  attach(cloudClient) { this.cloud = cloudClient; }

  onAuthChange(callback) { if (typeof callback === 'function') this.listeners.push(callback); }

  notifyListeners(event, user) {
    this.listeners.forEach((cb) => { try { cb(event, user); } catch (err) { console.error('Auth listener error:', err); } });
  }

  getCurrentUser() { return this.cloud?.getUser?.() || this.guest; }
  isLoggedIn() { return Boolean(this.getCurrentUser()); }

  /* ---------- Email and password ---------- */
  #requireCloud() {
    if (!this.cloud?.isConfigured()) {
      throw new Error('Accounts need cloud sync, which is not set up here. Use "Continue as guest" instead.');
    }
  }

  async signInWithCredentials(email, password) {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) throw new Error('Enter a valid email address.');
    if (!password) throw new Error('Enter your password.');
    this.#requireCloud();
    const r = await this.cloud.signIn(cleanEmail, password);
    if (!r.ok) throw new Error(r.invalid ? 'Wrong email or password.' : (r.message || 'Could not sign in.'));
    this.guest = null; ls.del(GUEST_KEY);
    const user = this.getCurrentUser();
    this.notifyListeners('login', user);
    return user;
  }

  async signUp(name, email, password, role = 'Lifter', sport = 'strength') {
    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanName.length < 2) throw new Error('Enter your name.');
    if (!EMAIL_RE.test(cleanEmail)) throw new Error('Enter a valid email address.');
    if ((password || '').length < 8) throw new Error('Use a password with at least 8 characters.');
    this.#requireCloud();
    const r = await this.cloud.signUp(cleanEmail, password, cleanName, { role, sport });
    if (!r.ok) throw new Error(r.message || 'Could not create the account.');
    if (r.needsConfirmation) return { needsConfirmation: true };
    this.guest = null; ls.del(GUEST_KEY);
    const user = this.getCurrentUser();
    this.notifyListeners('login', user);
    return user;
  }

  loginAsGuest() {
    this.guest = { id: `guest_${Date.now()}`, name: 'Guest', email: '', role: 'Lifter', sport: 'strength', avatarUrl: '', provider: 'guest', lastLogin: new Date().toISOString() };
    ls.set(GUEST_KEY, JSON.stringify(this.guest));
    this.notifyListeners('login', this.guest);
    return this.guest;
  }

  signOut() {
    const prev = this.getCurrentUser();
    this.cloud?.signOut();
    this.guest = null;
    ls.del(GUEST_KEY);
    try { globalThis.google?.accounts?.id?.disableAutoSelect(); } catch { /* not loaded */ }
    this.notifyListeners('logout', prev);
  }

  /* ---------- Google (verified by Supabase, not in the browser) ---------- */
  loadGoogleClientId() { return (ls.get(GOOGLE_ID_KEY) || '').trim(); }
  getGoogleClientId() { return this.googleClientId; }
  setGoogleClientId(id) {
    this.googleClientId = (id || '').trim();
    if (this.googleClientId) ls.set(GOOGLE_ID_KEY, this.googleClientId); else ls.del(GOOGLE_ID_KEY);
  }
  isGoogleConfigured() {
    return this.googleClientId.endsWith('.apps.googleusercontent.com') && this.googleClientId !== PLACEHOLDER_GOOGLE_ID;
  }

  initGoogleIdentity(mountId = 'googleSignInBtnMount') {
    const gis = globalThis.google?.accounts?.id;
    if (!gis || !this.isGoogleConfigured()) return false;
    try {
      gis.initialize({
        client_id: this.googleClientId,
        callback: (response) => this.handleGoogleCredentialResponse(response).catch((err) => this.notifyListeners('error', err)),
        auto_select: false,
        cancel_on_tap_outside: true
      });
      const mount = document.getElementById(mountId);
      if (mount) {
        mount.replaceChildren();
        gis.renderButton(mount, { theme: 'filled_black', size: 'large', type: 'standard', shape: 'pill', text: 'signin_with', width: mount.offsetWidth || 280 });
      }
      return true;
    } catch (err) {
      console.warn('Google sign-in setup failed:', err);
      return false;
    }
  }

  async handleGoogleCredentialResponse(response) {
    if (!response?.credential) throw new Error('Google did not return a sign-in token.');
    this.#requireCloud();
    const r = await this.cloud.signInWithIdToken(response.credential);
    if (!r.ok) throw new Error(r.message || 'Google sign-in failed. Check that the Google provider is enabled in Supabase.');
    this.guest = null; ls.del(GUEST_KEY);
    const user = this.getCurrentUser();
    this.notifyListeners('login', user);
    return user;
  }

  async signInWithGooglePrompt() {
    if (!this.isGoogleConfigured() || !globalThis.google?.accounts?.id) {
      throw new Error('Google sign-in is not set up yet. Add a Google client ID in Settings, or sign in with email.');
    }
    globalThis.google.accounts.id.prompt();
    return { status: 'prompted' };
  }
}
