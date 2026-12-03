import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const signToken = (role, id, extra = {}) => jwt.sign({ role, id, ...extra }, config.jwtSecret, { expiresIn: config.jwtExpires });

/** Express middleware: requires a valid JWT of the given role. Sets req.auth = { role, id }. */
export const requireAuth = (role) => (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  try {
    const p = jwt.verify(token, config.jwtSecret);
    if (p.role !== role) return res.status(403).json({ error: 'You do not have access to this area.' });
    req.auth = p; next();
  } catch { res.status(401).json({ error: 'Please log in again.' }); }
};

export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const bad = (msg, status = 400) => { throw new HttpError(status, msg); };
