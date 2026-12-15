import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { connect, ensureSeed } from './db.js';
import { verifySmtp } from './mailer.js';
import auth from './routes/auth.js';
import publicRoutes from './routes/public.js';
import admin from './routes/admin.js';
import partner from './routes/partner.js';

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: [config.clientUrl, 'https://illam360.com', 'https://www.illam360.com'], credentials: false }));
app.use(express.json({ limit: '100kb' }));

const limiter = (max, windowMin = 15) => rateLimit({ windowMs: windowMin * 60e3, max, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again in a few minutes.' } });
app.get('/api/health', (_q, res) => res.json({ ok: true }));
app.use('/api/auth', limiter(20), auth);
app.use('/api/admin', admin);
app.use('/api/partner', partner);
app.use('/api', limiter(300), publicRoutes);

app.use('/api', (_q, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: 'Some details are not valid. Please check and try again.' });
  if (err.code === 11000) return res.status(409).json({ error: 'This record already exists.' });
  console.error(err); res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

await connect();
await ensureSeed();
await verifySmtp();
app.listen(config.port, () => console.log(`[api] http://localhost:${config.port}`));
