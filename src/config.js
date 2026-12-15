import 'dotenv/config';

const must = (k) => { if (!process.env[k]) { console.error(`Missing ${k} in server/.env (copy .env.example to .env)`); process.exit(1); } return process.env[k]; };
const configuredClientUrl = (process.env.CLIENT_URL || '').replace(/\/+$/, '');
const localClientUrl = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(configuredClientUrl);
const clientUrl = process.env.NODE_ENV === 'production' && (!configuredClientUrl || localClientUrl)
  ? 'https://www.illam360.com'
  : configuredClientUrl || 'http://localhost:5173';

export const config = {
  port: Number(process.env.PORT) || 5000,
  clientUrl,
  mongoUri: must('MONGODB_URI'),
  jwtSecret: must('JWT_SECRET'),
  jwtExpires: process.env.JWT_EXPIRES || '7d',
  admin: { email: (process.env.ADMIN_EMAIL || 'admin@illam360.in').toLowerCase(), password: process.env.ADMIN_PASSWORD || 'ChangeMe@123', name: process.env.ADMIN_NAME || 'ILLAM360 Admin' },
  smtp: { host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT) || 465, user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '', from: process.env.MAIL_FROM || process.env.SMTP_USER || 'ILLAM360' },
  adminNotify: process.env.ADMIN_NOTIFY_EMAIL || '',
};
