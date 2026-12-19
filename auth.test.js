import { describe, it, expect, beforeEach } from 'vitest';
import { AuthManager } from './auth.js';

const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

const cloud = (over = {}) => ({
  isConfigured: () => true, getUser: () => null, signOut: () => {},
  signIn: async () => ({ ok: true }), signUp: async () => ({ ok: true }), ...over
});

describe('AuthManager (cloud accounts)', () => {
  beforeEach(() => { Object.keys(store).forEach((k) => delete store[k]); });

  it('deletes password hashes left by the old local sign-in', () => {
    store.acl_shield_registered_users = '[{"passwordHash":"x"}]';
    new AuthManager();
    expect(store.acl_shield_registered_users).toBeUndefined();
  });
  it('refuses email accounts when cloud sync is not configured', async () => {
    const a = new AuthManager(); a.attach(cloud({ isConfigured: () => false }));
    await expect(a.signInWithCredentials('a@b.co', 'pw')).rejects.toThrow(/guest/);
  });
  it('reports wrong passwords plainly', async () => {
    const a = new AuthManager(); a.attach(cloud({ signIn: async () => ({ ok: false, invalid: true }) }));
    await expect(a.signInWithCredentials('a@b.co', 'bad')).rejects.toThrow('Wrong email or password.');
  });
  it('signs in and returns the cloud user', async () => {
    const user = { id: 'u1', name: 'Dev', provider: 'email' };
    let signed = false;
    const a = new AuthManager(); a.attach(cloud({ signIn: async () => { signed = true; return { ok: true }; }, getUser: () => (signed ? user : null) }));
    expect(await a.signInWithCredentials('A@B.co', 'secret123')).toEqual(user);
    expect(a.isLoggedIn()).toBe(true);
  });
  it('validates sign-up input and handles email confirmation', async () => {
    const a = new AuthManager(); a.attach(cloud({ signUp: async () => ({ ok: true, needsConfirmation: true }) }));
    await expect(a.signUp('D', 'a@b.co', 'longenough')).rejects.toThrow(/name/);
    await expect(a.signUp('Dev', 'a@b.co', 'short')).rejects.toThrow(/8 characters/);
    expect(await a.signUp('Dev', 'a@b.co', 'longenough')).toEqual({ needsConfirmation: true });
  });
  it('keeps guest mode local and clears it on sign-out', () => {
    const a = new AuthManager(); a.attach(cloud());
    expect(a.loginAsGuest().provider).toBe('guest');
    expect(new AuthManager().guest?.provider).toBe('guest');
    a.signOut();
    expect(a.isLoggedIn()).toBe(false);
  });
  it('rejects Google sign-in until a client ID is set', async () => {
    const a = new AuthManager(); a.attach(cloud());
    await expect(a.signInWithGooglePrompt()).rejects.toThrow(/not set up/);
  });
});
