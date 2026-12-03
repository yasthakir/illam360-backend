import nodemailer from 'nodemailer';
import { config } from './config.js';

const { smtp } = config;
const transporter = smtp.user && smtp.pass
  ? nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  })
  : null;
if (!transporter) console.warn('[mail] SMTP_USER / SMTP_PASS not set. Email delivery is disabled.');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const shell = (title, body) => `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e3e8ef;border-radius:12px;overflow:hidden">
<div style="background:#142D4E;color:#fff;padding:16px 20px;font-size:20px;font-weight:700">ILLAM<span style="color:#F39A28">360</span><div style="font-size:12px;font-weight:400;opacity:.85">Your Home. Our Responsibility.</div></div>
<div style="padding:20px;color:#142D4E;line-height:1.55"><h2 style="margin:0 0 12px;font-size:18px">${esc(title)}</h2>${body}</div>
<div style="background:#f3f6fb;padding:12px 20px;font-size:12px;color:#5b6b80">Tirunelveli · ILLAM360 home services</div></div>`;
export const button = (href, label) => `<p><a href="${esc(href)}" style="background:#F39A28;color:#fff;text-decoration:none;padding:11px 20px;border-radius:999px;font-weight:700;display:inline-block">${esc(label)}</a></p>`;

export async function verifySmtp() {
  if (!transporter) return false;
  try {
    await transporter.verify();
    console.info('[mail] SMTP connection verified.');
    return true;
  } catch (error) {
    console.error('[mail] SMTP connection verification failed:', error.message);
    return false;
  }
}

/** Returns true when the mail was handed to the SMTP server. */
export async function sendMail({ to, subject, title, html }) {
  if (!to) return false;
  const body = shell(title || subject, html);
  if (!transporter) return false;
  try {
    await transporter.sendMail({ from: smtp.from, to, subject, html: body });
    return true;
  } catch (error) {
    console.error('[mail] SMTP send failed:', error.message);
    return false;
  }
}
