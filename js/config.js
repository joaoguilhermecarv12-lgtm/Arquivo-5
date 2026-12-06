const ENV = (typeof window !== 'undefined' && window.__ENV__) || {};

export const SUPABASE_URL = (ENV.SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (ENV.SUPABASE_ANON_KEY || '').trim();
export const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
export const PORTRAIT_BUCKET = 'portraits';
export const IDLE_LOCK_MS = 15 * 60 * 1000;
export const MAX_ATTEMPTS = 5;
export const LOCKOUT_MS = 60 * 1000;

export const isConfigured = /^https:\/\/.+/.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;

let clientPromise = null;

export function getSupabase() {
  if (!isConfigured) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import(SUPABASE_ESM).then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      })
    );
  }
  return clientPromise;
}
