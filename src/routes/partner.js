import { Router } from 'express';
import { Partner, Booking, Support } from '../models/index.js';
import { requireAuth, ah, bad } from '../middleware/auth.js';
import { clean, bookingState, randomToken } from '../utils/helpers.js';
import { sendMail, esc, button } from '../mailer.js';
import { sendSheet, fmtDate } from '../utils/excel.js';
import { config } from '../config.js';

const r = Router();
r.use(requireAuth('partner'));

const me = async (req) => { const p = await Partner.findById(req.auth.id); if (!p || !p.active) bad('Account not available.', 403); return p; };
const myBooking = async (req) => {
  const b = await Booking.findOne({ _id: req.params.id, 'assignment.partner': req.auth.id });
  if (!b) bad('Offer not found.', 404); return b;
};
const offerRow = (b) => ({
  id: b.id, bookingId: b.bookingId, assignedAt: b.assignment.assignedAt, service: b.serviceName, area: b.area, address: b.address, landmark: b.landmark, problem: b.problem,
  date: b.date, time: b.time, customerName: b.name, customerPhone: b.phone, customerEmail: b.email,
  response: b.assignment.status,                        // pending | accepted | not_accepted
  reviewSent: !!b.completion?.reviewSentAt, reviewed: !!b.completion?.code, done: b.status === 'done', state: bookingState(b),
});

r.get('/dashboard', ah(async (req, res) => {
  const p = await me(req);
  const [pending, active, done] = await Promise.all([
    Booking.countDocuments({ 'assignment.partner': p._id, 'assignment.status': 'pending', status: 'assigned' }),
    Booking.countDocuments({ 'assignment.partner': p._id, 'assignment.status': 'accepted', status: 'assigned' }),
    Booking.countDocuments({ 'assignment.partner': p._id, status: 'done' }),
  ]);
  res.json({ partner: { name: p.name, phone: p.phone, email: p.email, address: p.address, area: p.area, areas: p.areas, experienceYears: p.experienceYears }, stats: { pending, active, done },
    services: p.services.map((s) => ({ slug: s.slug, name: s.name, accepted: s.accepted, acceptedAt: s.acceptedAt })) });
}));

/** Partner accepts (or withdraws from) each service separately. Only accepted services make the partner appear in the admin's Assign list. */
r.post('/services/:slug/accept', ah(async (req, res) => {
  const p = await me(req), s = p.services.find((x) => x.slug === req.params.slug);
  if (!s) bad('This service is not in your approved list.', 404);
  s.accepted = req.body.accepted !== false; s.acceptedAt = s.accepted ? new Date() : undefined; await p.save();
  res.json({ ok: true, accepted: s.accepted });
}));

r.get('/offers', ah(async (req, res) => {
  await me(req);
  res.json((await Booking.find({ 'assignment.partner': req.auth.id, status: { $ne: 'cancelled' } }).sort('-assignment.assignedAt')).map(offerRow));
}));

/** "Will you agree?" Yes / No. */
r.post('/offers/:id/respond', ah(async (req, res) => {
  const b = await myBooking(req);
  if (b.assignment.status !== 'pending' || b.status !== 'assigned') bad('You have already answered this offer.', 409);
  const agree = req.body.agree === true;
  b.assignment.status = agree ? 'accepted' : 'not_accepted'; b.assignment.respondedAt = new Date(); await b.save();
  if (agree) sendMail({ to: b.email, subject: `Technician assigned for ${b.bookingId}`, title: 'Your technician is confirmed', html: `<p>Hi ${esc(b.name)},</p><p><b>${esc(b.assignment.partnerName)}</b> (${esc(b.assignment.partnerPhone)}) will do your <b>${esc(b.serviceName)}</b> on ${esc(b.date)} · ${esc(b.time)}.</p><p>Booking ID: ${esc(b.bookingId)}</p>` });
  res.json(offerRow(b));
}));

/** "Completed" button: emails the review page to the customer. Safe to press again (the same link is reused). */
r.post('/offers/:id/complete', ah(async (req, res) => {
  const b = await myBooking(req);
  if (b.assignment.status !== 'accepted') bad('Accept the offer first.', 409);
  if (b.status === 'done') bad('This job is already done.', 409);
  if (!b.completion?.reviewToken) {
    b.completion.reviewToken = randomToken(); b.completion.reviewSentAt = new Date(); await b.save();
    const link = `${config.clientUrl}/review/${b.completion.reviewToken}`;
    sendMail({ to: b.email, subject: `Please review your service (${b.bookingId})`, title: 'How was your service?', html: `<p>Hi ${esc(b.name)},</p><p>${esc(b.assignment.partnerName)} has marked your <b>${esc(b.serviceName)}</b> service as completed. Please share your review. After you submit it you will see a <b>4-digit number</b>. Tell that number to the technician to close the job.</p>${button(link, 'Write review')}<p style="font-size:12px;color:#5b6b80">If the button does not work, open: ${esc(link)}</p>` });
  }
  res.json(offerRow(b));
}));

/** Technician types the 4-digit number the customer saw after submitting the review. */
r.post('/offers/:id/verify', ah(async (req, res) => {
  const b = await myBooking(req);
  if (b.status === 'done') bad('This job is already done.', 409);
  if (!b.completion?.reviewToken) bad('Press Completed first so the review link goes to the customer.', 409);
  if (!b.completion.code) bad('The customer has not submitted the review yet.', 409);
  if (String(req.body.code || '').trim() !== b.completion.code) bad('Wrong number. Please ask the customer again.', 400);
  b.status = 'done'; b.completion.doneAt = new Date(); await b.save();
  res.json(offerRow(b));
}));

/* ---------- Support ---------- */
r.get('/support', ah(async (req, res) => {
  await me(req);
  res.json((await Support.find({ partner: req.auth.id }).sort('-createdAt')).map((s) => ({ id: s.id, createdAt: s.createdAt, subject: s.subject, message: s.message, reply: s.reply, status: s.status })));
}));
r.post('/support', ah(async (req, res) => {
  const p = await me(req), subject = clean(req.body.subject, 120), message = clean(req.body.message, 1000);
  if (!subject || !message) bad('Please enter a subject and a message.');
  await Support.create({ partner: p._id, partnerName: p.name, partnerPhone: p.phone, subject, message });
  res.status(201).json({ ok: true });
}));

/* ---------- Excel downloads ---------- */
r.get('/export/:type', ah(async (req, res) => {
  const p = await me(req);
  if (req.params.type === 'services') {
    return sendSheet(res, 'my-services', 'My services', [['Service', 'service', 30], ['Status', 'status', 14], ['Accepted on', 'at', 20], ['Home area', 'area', 20], ['Address', 'address', 36], ['Work areas', 'areas', 50]].map(([header, key, width]) => ({ header, key, width })),
      p.services.map((s) => ({ service: s.name, status: s.accepted ? 'Accepted' : 'Not accepted yet', at: fmtDate(s.acceptedAt), area: p.area, address: p.address, areas: (p.areas || []).join(', ') })));
  }
  if (req.params.type === 'offers') {
    const rows = await Booking.find({ 'assignment.partner': p._id, status: { $ne: 'cancelled' } }).sort('-assignment.assignedAt');
    return sendSheet(res, 'my-offers', 'Offers', [['Booking', 'id', 16], ['Offered on', 'at', 20], ['Service', 'service', 26], ['Customer', 'name', 22], ['Mobile', 'phone', 14], ['Area', 'area', 18], ['Address', 'address', 36], ['Landmark', 'landmark', 18], ['Problem', 'problem', 36], ['Date', 'date', 12], ['Time', 'time', 22], ['Status', 'state', 22]].map(([header, key, width]) => ({ header, key, width })),
      rows.map((b) => ({ id: b.bookingId, at: fmtDate(b.assignment.assignedAt), service: b.serviceName, name: b.name, phone: b.phone, area: b.area, address: b.address, landmark: b.landmark, problem: b.problem, date: b.date, time: b.time, state: bookingState(b) })));
  }
  bad('Unknown export.', 404);
}));

export default r;
