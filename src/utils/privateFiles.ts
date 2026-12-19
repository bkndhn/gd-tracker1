import { supabase } from '@/integrations/supabase/client';

/**
 * Private files are fetched with the signed-in session and shown from memory.
 * Nothing that works outside this browser tab (such as a shareable link) is created,
 * so access ends the moment the person's access ends.
 */
const cache = new Map<string, Promise<string>>();

export function privateFileUrl(bucket: string, path: string): Promise<string> {
  const key = `${bucket}/${path}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = supabase.storage.from(bucket).download(path).then(({ data, error }) => {
      if (error || !data) throw error ?? new Error('File unavailable');
      return URL.createObjectURL(data);
    });
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return pending;
}

export function clearPrivateFiles(): void {
  cache.forEach((pending) => { pending.then((u) => URL.revokeObjectURL(u)).catch(() => {}); });
  cache.clear();
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') clearPrivateFiles();
});
