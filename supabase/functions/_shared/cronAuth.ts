// Cron fonksiyonları için ortak yardımcılar: sabit-zamanlı bearer karşılaştırma.

async function digest(value: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(value);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

/** Constant-time check of `Authorization: Bearer <secret>`. Both sides are
 * hashed first so the comparison length never depends on the secret. */
export async function isValidCronAuth(authHeader: string, secret: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(authHeader), digest(`Bearer ${secret}`)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
