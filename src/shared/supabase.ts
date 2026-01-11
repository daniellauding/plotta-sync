/**
 * Supabase client for Plotta Sync
 * Uses the same Supabase instance as the Plotta web app
 */

import { createClient, SupabaseClient, Session } from '@supabase/supabase-js';
import Store from 'electron-store';

// Get credentials from environment or stored config
const store = new Store<{
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  authTokens?: {
    access_token: string;
    refresh_token: string;
  };
}>({
  encryptionKey: 'plotta-sync-encryption-key-v1', // In production, use a better key
});

// Plotta's Supabase instance - hardcoded for MVP, same as web app
const DEFAULT_SUPABASE_URL = 'https://dvdhbhgarkhkywrncorj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR2ZGhiaGdhcmtoa3l3cm5jb3JqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjMyMjIxOTgsImV4cCI6MjA3ODc5ODE5OH0.AayYVl7nZ0zi6HxaKvj2nqxy-BLDBasvcnSaIasAJUQ';

const SUPABASE_URL = process.env.SUPABASE_URL || store.get('supabaseUrl') || DEFAULT_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || store.get('supabaseAnonKey') || DEFAULT_SUPABASE_ANON_KEY;

let supabaseClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabaseClient) {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      throw new Error('Supabase credentials not configured. Please set up the app first.');
    }

    supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false, // We'll handle persistence ourselves
        autoRefreshToken: true,
      },
    });
  }
  return supabaseClient;
}

export function setSupabaseCredentials(url: string, anonKey: string): void {
  store.set('supabaseUrl', url);
  store.set('supabaseAnonKey', anonKey);
  // Reset client to use new credentials
  supabaseClient = null;
}

export async function restoreSession(): Promise<Session | null> {
  const tokens = store.get('authTokens');
  if (!tokens) return null;

  try {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.setSession({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });

    if (error) {
      console.error('Failed to restore session:', error);
      store.delete('authTokens');
      return null;
    }

    return data.session;
  } catch (error) {
    console.error('Session restore error:', error);
    return null;
  }
}

export function saveSession(session: Session): void {
  store.set('authTokens', {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
}

export function clearSession(): void {
  store.delete('authTokens');
}

export async function signInWithMagicLink(email: string): Promise<{ error: Error | null }> {
  try {
    const client = getSupabaseClient();
    const { error } = await client.auth.signInWithOtp({
      email,
      options: {
        // The user will click a link that opens in browser
        // We'll handle the callback via a custom protocol
        emailRedirectTo: 'plotta-sync://auth/callback',
      },
    });

    if (error) {
      return { error };
    }

    return { error: null };
  } catch (error) {
    return { error: error as Error };
  }
}

export async function signOut(): Promise<void> {
  try {
    const client = getSupabaseClient();
    await client.auth.signOut();
  } catch (error) {
    console.error('Sign out error:', error);
  } finally {
    clearSession();
  }
}

export { store };
