import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Admin, Partner } from '../models/index.js';
import { signToken, ah, bad } from '../middleware/auth.js';
import { tenDigits, clean } from '../utils/helpers.js';

const r = Router();

r.post('/admin/login', ah(async (req, res) => {
  const email = clean(req.body.email, 120).toLowerCase(), password = String(req.body.password || '');
  const a = await Admin.findOne({ email });
  if (!a || !(await bcrypt.compare(password, a.passwordHash))) bad('Wrong email or password.', 401);
  res.json({ token: signToken('admin', a.id), user: { name: a.name, email: a.email } });
}));

// Partner login: loginId = mobile number, password = last 4 digits of the mobile number (given when the admin accepts the request)
r.post('/partner/login', ah(async (req, res) => {
  const phone = tenDigits(req.body.phone), password = String(req.body.password || '');
  const p = await Partner.findOne({ phone });
  if (!p || !(await bcrypt.compare(password, p.passwordHash))) bad('Wrong mobile number or password.', 401);
  if (!p.active) bad('This account is switched off. Please contact ILLAM360.', 403);
  res.json({ token: signToken('partner', p.id), user: { name: p.name, phone: p.phone } });
}));

export default r;
