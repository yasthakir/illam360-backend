import crypto from 'node:crypto';
import { Counter } from '../models/index.js';

export const tenDigits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());
export const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
export const list = (v) => (Array.isArray(v) ? v.map((x) => clean(x, 80)).filter(Boolean) : []);
export const randomToken = () => crypto.randomBytes(24).toString('hex');
export const fourDigits = () => String(crypto.randomInt(1000, 10000));
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** IL360-YYMM0001, resets every month. Uses an atomic counter so two bookings never get the same ID. */
export async function nextBookingId() {
  const t = new Date(Date.now() + 5.5 * 3600e3), ym = String(t.getUTCFullYear()).slice(2) + String(t.getUTCMonth() + 1).padStart(2, '0');
  const c = await Counter.findOneAndUpdate({ _id: 'booking-' + ym }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `IL360-${ym}${String(c.seq).padStart(4, '0')}`;
}

/** What the admin and partner tables show for a booking. */
export function bookingState(b) {
  if (b.status === 'done') return 'Done';
  if (b.status === 'cancelled') return 'Cancelled';
  const a = b.assignment;
  if (!a || !a.partner) return 'Not assigned';
  if (a.status === 'pending') return 'Waiting for partner';
  if (a.status === 'not_accepted') return 'Not accepted';
  return b.completion?.reviewSentAt ? 'Accepted · review sent' : 'Accepted';
}
