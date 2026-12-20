/** A server-masked phone must never be reinterpreted as a dialable number. */
export function isMaskedPhone(phone: string): boolean {
  return /[•*]/.test(phone);
}

export function maskedPhoneDisplay(phone: string, countryCode = '+91'): string {
  if (isMaskedPhone(phone)) return `${countryCode} ${phone}`;
  const digits = (phone || '').replace(/\D/g, '').slice(-10);
  if (digits.length < 5) return digits ? '••• ••' : '—';
  return `${countryCode} ${digits.slice(0, 2)}••• ••${digits.slice(-3)}`;
}