/** Bound waits without treating an uncertain network outcome as a failed password change. */
export async function boundedPasswordStep<T>(work: PromiseLike<T>, message: string, ms = 15_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

export async function finishPasswordUpdate(
  update: () => PromiseLike<{ error: { message: string } | null }>,
  unlock: () => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<void> {
  const changed = await boundedPasswordStep(update(), 'The update is taking longer than expected. Check your connection. Your password may have changed; try signing in with the new password.');
  if (changed.error) throw new Error(changed.error.message);
  const gate = await boundedPasswordStep(unlock(), 'Your password was saved, but access could not be verified. Reload or sign in with the new password.');
  if (gate.error) throw new Error(`Your password was saved, but access could not be verified. ${gate.error.message}`);
  if (gate.data !== true) throw new Error('Access is still locked. Choose a different new password and try again.');
}
