import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Member, Partner, Booking, Review, Complaint, Support, Area, Service } from '../models/index.js';
import { Enquiry } from '../models/enquiry.js';
import { requireAuth, ah, bad } from '../middleware/auth.js';
import { clean, bookingState, tenDigits } from '../utils/helpers.js';
import { sendMail, esc, button } from '../mailer.js';
import { sendSheet, fmtDate } from '../utils/excel.js';
import { config } from '../config.js';

const r = Router();
r.use(requireAuth('admin'));

/* ---------- Dashboard ---------- */
r.get('/dashboard', ah(async (_q, res) => {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const [pendingMembers, partners, bookings, todays, unassigned, waiting, done, pendingReviews, openComplaints, openSupport, paid] = await Promise.all([
    Member.countDocuments({ status: 'pending' }), Partner.countDocuments({ active: true }), Booking.countDocuments(), Booking.countDocuments({ date: today }),
    Booking.countDocuments({ status: 'new' }), Booking.countDocuments({ 'assignment.status': 'pending', status: 'assigned' }), Booking.countDocuments({ status: 'done' }),
    Review.countDocuments({ status: 'pending' }), Complaint.countDocuments({ status: 'open' }), Support.countDocuments({ status: 'open' }),
    Booking.aggregate([{ $match: { 'payment.amount': { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$payment.amount' } } }]),
  ]);
  const recent = await Booking.find().sort('-createdAt').limit(6);
  res.json({ pendingMembers, partners, bookings, todays, unassigned, waiting, done, pendingReviews, openComplaints: openComplaints + openSupport, revenue: paid[0]?.total || 0,
    recent: recent.map((b) => ({ bookingId: b.bookingId, service: b.serviceName, area: b.area, name: b.name, state: bookingState(b) })) });
}));

/* ---------- Member requests ---------- */
const memberRow = (m) => ({
  id: m.id, createdAt: m.createdAt, name: m.name, phone: m.phone, email: m.email, age: m.age, gender: m.gender, address: m.address, area: m.area,
  experienceYears: m.experienceYears, experienceDetails: m.experienceDetails, previousWork: m.previousWork, skills: m.skills, serviceAreas: m.serviceAreas,
  languages: m.languages, availability: m.availability, ownTools: m.ownTools, about: m.about, status: m.status,
});
r.get('/members', ah(async (req, res) => {
  const q = req.query.status ? { status: String(req.query.status) } : {};
  res.json((await Member.find(q).sort('-createdAt')).map(memberRow));
}));
r.post('/members/:id/accept', ah(async (req, res) => {
  const m = await Member.findById(req.params.id);
  if (!m) bad('Request not found.', 404);
  if (m.status === 'accepted') bad('This request is already accepted.', 409);
  if (await Partner.findOne({ phone: m.phone })) bad('A partner with this mobile number already exists.', 409);
  const names = Object.fromEntries((await Service.find()).map((s) => [s.slug, s.name]));
  const password = m.phone.slice(-4);   // rule: password = last 4 digits of the phone number
  const p = await Partner.create({
    member: m._id, name: m.name, phone: m.phone, email: m.email, passwordHash: await bcrypt.hash(password, 10), address: m.address, area: m.area,
    experienceYears: m.experienceYears, areas: m.serviceAreas, services: m.skills.map((slug) => ({ slug, name: names[slug] || slug, accepted: false })),
  });
  m.status = 'accepted'; m.partner = p._id; m.decidedAt = new Date(); await m.save();
  const emailSent = await sendMail({ to: m.email, subject: 'Welcome to ILLAM360: your partner login', title: 'Your request is accepted', html: `<p>Hi ${esc(m.name)}, welcome to ILLAM360!</p><p><b>Login ID:</b> ${esc(m.phone)}<br><b>Password:</b> ${esc(password)} (last 4 digits of your mobile number)</p>${button(config.clientUrl + '/partner', 'Open partner login')}<p>After login, accept the services you want to do.</p>` });
  res.json({ ok: true, emailSent });
}));
r.post('/members/:id/reject', ah(async (req, res) => {
  const m = await Member.findById(req.params.id);
  if (!m) bad('Request not found.', 404);
  if (m.status === 'accepted') bad('This request is already accepted.', 409);
  m.status = 'rejected'; m.decidedAt = new Date(); await m.save(); res.json({ ok: true });
}));

/* ---------- Bookings and assignment ---------- */
const bookingRow = (b) => ({
  id: b.id, bookingId: b.bookingId, createdAt: b.createdAt, service: b.serviceName, serviceSlug: b.service, area: b.area, address: b.address, landmark: b.landmark, problem: b.problem,
  date: b.date, time: b.time, name: b.name, phone: b.phone, email: b.email, status: b.status, state: bookingState(b),
  assignment: b.assignment?.partner ? { partnerName: b.assignment.partnerName, partnerPhone: b.assignment.partnerPhone, status: b.assignment.status } : null,
  payment: b.payment?.amount ? b.payment : null,
});
r.get('/bookings', ah(async (_q, res) => res.json((await Booking.find().sort('-createdAt')).map(bookingRow))));

/** Partners who accepted this service AND work in the customer's area. */
const candidatesFor = (b) => Partner.find({ active: true, areas: b.area, services: { $elemMatch: { slug: b.service, accepted: true } } }).sort('name');
r.get('/bookings/:id/candidates', ah(async (req, res) => {
  const b = await Booking.findById(req.params.id);
  if (!b) bad('Booking not found.', 404);
  res.json((await candidatesFor(b)).map((p) => ({ id: p.id, name: p.name, phone: p.phone, area: p.area, experienceYears: p.experienceYears })));
}));
r.post('/bookings/:id/assign', ah(async (req, res) => {
  const b = await Booking.findById(req.params.id);
  if (!b) bad('Booking not found.', 404);
  if (['done', 'cancelled'].includes(b.status)) bad('This booking is closed.', 409);
  if (b.assignment?.status === 'accepted') bad('A partner has already accepted this booking.', 409);
  const p = (await candidatesFor(b)).find((x) => x.id === req.body.partnerId);
  if (!p) bad('This partner does not do this service in this area.');
  const history = b.assignment?.partner ? [...(b.assignment.history || []), { partnerName: b.assignment.partnerName, status: b.assignment.status, at: new Date() }] : [];
  b.assignment = { partner: p._id, partnerName: p.name, partnerPhone: p.phone, status: 'pending', assignedAt: new Date(), history };
  b.status = 'assigned'; await b.save();
  res.json(bookingRow(b));
}));
r.post('/bookings/:id/cancel', ah(async (req, res) => {
  const b = await Booking.findById(req.params.id);
  if (!b) bad('Booking not found.', 404);
  if (b.status === 'done') bad('A finished booking cannot be cancelled.', 409);
  b.status = 'cancelled'; await b.save(); res.json(bookingRow(b));
}));

/* ---------- Reviews ---------- */
r.get('/reviews', ah(async (_q, res) => res.json((await Review.find().sort('-createdAt')).map((x) => ({ id: x.id, createdAt: x.createdAt, bookingId: x.bookingId, customerName: x.customerName, area: x.area, service: x.service, partnerName: x.partnerName, rating: x.rating, text: x.text, status: x.status })))));
r.post('/reviews/:id/decision', ah(async (req, res) => {
  const status = req.body.status;
  if (!['accepted', 'rejected', 'pending'].includes(status)) bad('Invalid decision.');
  const x = await Review.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!x) bad('Review not found.', 404);
  res.json({ ok: true, status: x.status });
}));

/* ---------- Complaints, partner support, website enquiries ---------- */
r.get('/complaints', ah(async (_q, res) => res.json((await Complaint.find().sort('-createdAt')).map((c) => ({ id: c.id, createdAt: c.createdAt, bookingId: c.bookingId, name: c.name, phone: c.phone, email: c.email, subject: c.subject, message: c.message, status: c.status, adminNote: c.adminNote })))));
r.post('/complaints/:id/resolve', ah(async (req, res) => {
  const c = await Complaint.findByIdAndUpdate(req.params.id, { status: 'resolved', adminNote: clean(req.body.note, 500) }, { new: true });
  if (!c) bad('Complaint not found.', 404); res.json({ ok: true });
}));
r.get('/support', ah(async (_q, res) => res.json((await Support.find().sort('-createdAt')).map((s) => ({ id: s.id, createdAt: s.createdAt, partnerName: s.partnerName, partnerPhone: s.partnerPhone, subject: s.subject, message: s.message, reply: s.reply, status: s.status })))));
r.post('/support/:id/reply', ah(async (req, res) => {
  const reply = clean(req.body.reply, 1000); if (!reply) bad('Please type a reply.');
  const s = await Support.findByIdAndUpdate(req.params.id, { reply, status: 'answered' }, { new: true });
  if (!s) bad('Message not found.', 404); res.json({ ok: true });
}));
r.get('/enquiries', ah(async (_q, res) => res.json((await Enquiry.find().sort('-createdAt')).map((e) => ({ id: e.id, createdAt: e.createdAt, name: e.name, phone: e.phone, message: e.message })))));

/* ---------- Partners ---------- */
r.get('/partners', ah(async (_q, res) => {
  const [ps, jobs] = await Promise.all([Partner.find().sort('-createdAt'), Booking.aggregate([{ $match: { 'assignment.partner': { $ne: null } } }, { $group: { _id: '$assignment.partner', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } }])]);
  const jm = Object.fromEntries(jobs.map((j) => [String(j._id), j]));
  res.json(ps.map((p) => ({ id: p.id, createdAt: p.createdAt, name: p.name, phone: p.phone, email: p.email, address: p.address, area: p.area, areas: p.areas, experienceYears: p.experienceYears,
    services: p.services.map((s) => ({ name: s.name, accepted: s.accepted })), active: p.active, jobs: jm[p.id]?.total || 0, done: jm[p.id]?.done || 0 })));
}));
r.post('/partners/:id/active', ah(async (req, res) => {
  const p = await Partner.findByIdAndUpdate(req.params.id, { active: !!req.body.active }, { new: true });
  if (!p) bad('Partner not found.', 404); res.json({ ok: true, active: p.active });
}));
r.post('/partners/:id/reset-password', ah(async (req, res) => {
  const p = await Partner.findById(req.params.id);
  if (!p) bad('Partner not found.', 404);
  const password = p.phone.slice(-4);
  p.passwordHash = await bcrypt.hash(password, 10); await p.save();
  const emailSent = await sendMail({ to: p.email, subject: 'Your ILLAM360 partner password was reset', title: 'Your partner password was reset', html: `<p>Hi ${esc(p.name)}, your partner password has been reset.</p><p><b>Login ID:</b> ${esc(p.phone)}<br><b>Password:</b> ${esc(password)}</p>${button(config.clientUrl + '/partner', 'Open partner login')}` });
  res.json({ ok: true, emailSent });
}));

/* ---------- Payments ---------- */
r.get('/payments', ah(async (_q, res) => {
  const rows = await Booking.find({ status: 'done' }).sort('-completion.doneAt');
  res.json(rows.map((b) => ({ id: b.id, bookingId: b.bookingId, doneAt: b.completion?.doneAt, service: b.serviceName, name: b.name, phone: b.phone, area: b.area, partnerName: b.assignment?.partnerName, payment: b.payment?.amount ? b.payment : null })));
}));
r.post('/payments/:id', ah(async (req, res) => {
  const b = await Booking.findById(req.params.id);
  if (!b) bad('Booking not found.', 404);
  if (b.status !== 'done') bad('Payment can be recorded only after the job is done.', 409);
  const amount = Number(req.body.amount);
  if (!(amount > 0)) bad('Enter the amount received.');
  b.payment = { amount, method: clean(req.body.method, 30) || 'cash', note: clean(req.body.note, 200), receivedAt: new Date() }; await b.save();
  res.json({ ok: true });
}));

/* ---------- Service locations (areas) ---------- */
r.get('/areas', ah(async (_q, res) => res.json((await Area.find().sort('name')).map((a) => ({ id: a.id, name: a.name, note: a.note, active: a.active })))));
r.post('/areas', ah(async (req, res) => {
  const name = clean(req.body.name, 80); if (name.length < 2) bad('Enter the area name.');
  if (await Area.findOne({ name: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') })) bad('This area is already added.', 409);
  const a = await Area.create({ name, note: clean(req.body.note, 120), active: true }); res.status(201).json({ id: a.id, name: a.name, note: a.note, active: a.active });
}));
r.patch('/areas/:id', ah(async (req, res) => {
  const patch = {}; if (typeof req.body.active === 'boolean') patch.active = req.body.active; if (req.body.name != null) patch.name = clean(req.body.name, 80); if (req.body.note != null) patch.note = clean(req.body.note, 120);
  const a = await Area.findByIdAndUpdate(req.params.id, patch, { new: true }); if (!a) bad('Area not found.', 404); res.json({ ok: true });
}));
r.delete('/areas/:id', ah(async (req, res) => { await Area.findByIdAndDelete(req.params.id); res.json({ ok: true }); }));

/* ---------- Excel downloads ---------- */
r.get('/export/:type', ah(async (req, res) => {
  const t = req.params.type, j = (a) => (a || []).join(', ');
  if (t === 'members') {
    const rows = await Member.find().sort('-createdAt');
    return sendSheet(res, 'member-requests', 'Member requests', [
      ['Date', 'date', 20], ['Name', 'name', 22], ['Mobile', 'phone', 14], ['Email', 'email', 28], ['Age', 'age', 7], ['Gender', 'gender', 10], ['Address', 'address', 36], ['Home area', 'area', 18],
      ['Experience (yrs)', 'exp', 14], ['Experience details', 'details', 40], ['Previous work', 'prev', 24], ['Services', 'skills', 36], ['Work areas', 'areas', 36], ['Languages', 'languages', 16], ['Availability', 'availability', 16], ['Own tools', 'tools', 12], ['Status', 'status', 12],
    ].map(([header, key, width]) => ({ header, key, width })), rows.map((m) => ({ date: fmtDate(m.createdAt), name: m.name, phone: m.phone, email: m.email, age: m.age, gender: m.gender, address: m.address, area: m.area, exp: m.experienceYears, details: m.experienceDetails, prev: m.previousWork, skills: j(m.skills), areas: j(m.serviceAreas), languages: m.languages, availability: m.availability, tools: m.ownTools, status: m.status })));
  }
  if (t === 'bookings') {
    const rows = await Booking.find().sort('-createdAt');
    return sendSheet(res, 'bookings', 'Bookings', [
      ['Booking ID', 'id', 16], ['Booked on', 'at', 20], ['Customer', 'name', 22], ['Mobile', 'phone', 14], ['Email', 'email', 28], ['Service', 'service', 26], ['Area', 'area', 18], ['Address', 'address', 36], ['Landmark', 'landmark', 18], ['Problem', 'problem', 36], ['Date', 'date', 12], ['Time', 'time', 22], ['Status', 'state', 22], ['Partner', 'partner', 20], ['Partner mobile', 'pphone', 14], ['Paid (INR)', 'paid', 12],
    ].map(([header, key, width]) => ({ header, key, width })), rows.map((b) => ({ id: b.bookingId, at: fmtDate(b.createdAt), name: b.name, phone: b.phone, email: b.email, service: b.serviceName, area: b.area, address: b.address, landmark: b.landmark, problem: b.problem, date: b.date, time: b.time, state: bookingState(b), partner: b.assignment?.partnerName, pphone: b.assignment?.partnerPhone, paid: b.payment?.amount })));
  }
  if (t === 'partners') {
    const rows = await Partner.find().sort('name');
    return sendSheet(res, 'partners', 'Partners', [['Name', 'name', 22], ['Mobile', 'phone', 14], ['Email', 'email', 28], ['Address', 'address', 36], ['Area', 'area', 18], ['Experience (yrs)', 'exp', 14], ['Accepted services', 'acc', 40], ['Pending services', 'pen', 40], ['Work areas', 'areas', 40], ['Active', 'active', 8]]
      .map(([header, key, width]) => ({ header, key, width })), rows.map((p) => ({ name: p.name, phone: p.phone, email: p.email, address: p.address, area: p.area, exp: p.experienceYears, acc: j(p.services.filter((s) => s.accepted).map((s) => s.name)), pen: j(p.services.filter((s) => !s.accepted).map((s) => s.name)), areas: j(p.areas), active: p.active ? 'Yes' : 'No' })));
  }
  if (t === 'reviews') {
    const rows = await Review.find().sort('-createdAt');
    return sendSheet(res, 'reviews', 'Reviews', [['Date', 'at', 20], ['Booking', 'id', 16], ['Customer', 'name', 20], ['Service', 'service', 24], ['Area', 'area', 18], ['Partner', 'partner', 20], ['Rating', 'rating', 8], ['Review', 'text', 50], ['Status', 'status', 12]]
      .map(([header, key, width]) => ({ header, key, width })), rows.map((x) => ({ at: fmtDate(x.createdAt), id: x.bookingId, name: x.customerName, service: x.service, area: x.area, partner: x.partnerName, rating: x.rating, text: x.text, status: x.status })));
  }
  if (t === 'complaints') {
    const rows = await Complaint.find().sort('-createdAt');
    return sendSheet(res, 'complaints', 'Complaints', [['Date', 'at', 20], ['Booking', 'id', 16], ['Name', 'name', 20], ['Mobile', 'phone', 14], ['Email', 'email', 26], ['Subject', 'subject', 26], ['Message', 'message', 50], ['Status', 'status', 12]]
      .map(([header, key, width]) => ({ header, key, width })), rows.map((c) => ({ at: fmtDate(c.createdAt), id: c.bookingId, name: c.name, phone: c.phone, email: c.email, subject: c.subject, message: c.message, status: c.status })));
  }
  if (t === 'payments') {
    const rows = await Booking.find({ status: 'done' }).sort('-completion.doneAt');
    return sendSheet(res, 'payments', 'Payments', [['Booking', 'id', 16], ['Completed', 'at', 20], ['Customer', 'name', 22], ['Mobile', 'phone', 14], ['Service', 'service', 26], ['Area', 'area', 18], ['Partner', 'partner', 20], ['Amount (INR)', 'amount', 14], ['Method', 'method', 12], ['Received on', 'rec', 20]]
      .map(([header, key, width]) => ({ header, key, width })), rows.map((b) => ({ id: b.bookingId, at: fmtDate(b.completion?.doneAt), name: b.name, phone: b.phone, service: b.serviceName, area: b.area, partner: b.assignment?.partnerName, amount: b.payment?.amount, method: b.payment?.method, rec: fmtDate(b.payment?.receivedAt) })));
  }
  bad('Unknown export.', 404);
}));

export default r;
