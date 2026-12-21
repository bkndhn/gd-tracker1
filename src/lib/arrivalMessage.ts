/** WhatsApp numbers are stored with country code and no plus sign; a bare 10-digit number is treated as Indian. */
export function toWhatsAppPhone(raw: string | null | undefined): string | null {
  const digits = (raw || '').replace(/\D/g, '').replace(/^0+/, '');
  const full = digits.length === 10 ? `91${digits}` : digits;
  return /^[1-9][0-9]{9,14}$/.test(full) ? full : null;
}

/** Message drafted for a customer whose item has now arrived at the shop they visited. */
export function arrivalDraft(o: { category?: string | null; size?: string | null; shop?: string | null }): string {
  const item = [o.category?.trim(), o.size?.trim() ? `size ${o.size.trim()}` : ''].filter(Boolean).join(' in ') || 'the item you asked about';
  const item2 = o.category?.trim() ? `The ${item}` : item.charAt(0).toUpperCase() + item.slice(1);
  return `Hello! Good news from ${o.shop?.trim() || 'our shop'}. ${item2} you asked about is now in stock. Reply to this message and we will keep one aside for you.`;
}
