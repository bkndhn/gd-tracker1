import { supabase } from '@/integrations/supabase/client';

/**
 * Ends the sign-in on this device only (other devices stay signed in).
 * If the server cannot be reached, the saved session is still removed here.
 */
export async function endSessionOnThisDevice(): Promise<void> {
  let failed = false;
  try {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    failed = !!error;
  } catch {
    failed = true;
  }
  if (!failed) {
    const { data } = await supabase.auth.getSession();
    failed = !!data.session;
  }
  if (failed) {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('sb-') && k.includes('auth-token'))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      // storage unavailable
    }
    window.location.reload();
  }
}
