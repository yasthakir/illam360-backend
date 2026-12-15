import { Router } from 'express';
import { Service, Area, Member, Partner, Booking, Review, Complaint } from '../models/index.js';
import { Enquiry } from '../models/enquiry.js';
import { ah, bad } from '../middleware/auth.js';
import { clean, list, tenDigits, isEmail, nextBookingId, randomToken, fourDigits, todayIST, bookingState } from '../utils/helpers.js';
import { sendMail, esc, button } from '../mailer.js';
import { config } from '../config.js';

const r = Router();
const notifyAdmin = (subject, html) => config.adminNotify && sendMail({ to: config.adminNotify, subject, html });

r.get('/services', ah(async (_q, res) => res.json(await Service.find({ active: true }).sort('order').select('slug name -_id'))));
r.get('/areas', ah(async (_q, res) => res.json((await Area.find({ active: true }).sort('name').select('name note')).map((a) => ({ id: a.id, name: a.name, note: a.note })))));
r.get('/reviews', ah(async (_q, res) => {
  const rows = await Review.find({ status: 'accepted' }).sort('-createdAt').limit(40);
  res.json(rows.map((x) => ({ id: x.id, name: String(x.customerName || '').split(' ')[0], area: x.area, service: x.service, rating: x.rating, text: x.text })));
}));

/* ---------- Be a Member (job application) ---------- */
r.post('/members', ah(async (req, res) => {
  const b = req.body, phone = tenDigits(b.phone), email = clean(b.email, 120).toLowerCase();
  const skills = list(b.skills), serviceAreas = list(b.serviceAreas);
  if (clean(b.name).length < 2) bad('Please enter your full name.');
  if (phone.length !== 10) bad('Please enter a 10-digit mobile number.');
  if (!isEmail(email)) bad('Please enter a valid email address.');
  if (!clean(b.address) || !clean(b.area)) bad('Please enter your address and area.');
  if (b.experienceYears === '' || b.experienceYears == null || Number.isNaN(Number(b.experienceYears))) bad('Please enter your years of experience (0 if you are a fresher).');
  if (!clean(b.experienceDetails, 1000)) bad('Please describe your work experience.');
  if (!skills.length) bad('Please choose at least one service you can do.');
  if (!serviceAreas.length) bad('Please choose at least one area where you can work.');
  const valid = new Set((await Service.find({ active: true })).map((s) => s.slug));
  if (skills.some((s) => !valid.has(s))) bad('One of the selected services is not available.');
  if (await Partner.findOne({ phone })) bad('This mobile number is already registered as a partner. Please log in.', 409);
  if (await Member.findOne({ phone, status: 'pending' })) bad('We already have a pending request for this mobile number.', 409);
  const m = await Member.create({
    name: clean(b.name, 80), phone, email, age: Number(b.age) || undefined, gender: clean(b.gender, 20), address: clean(b.address, 400), area: clean(b.area, 80),
    experienceYears: Number(b.experienceYears), experienceDetails: clean(b.experienceDetails, 1000), previousWork: clean(b.previousWork, 300),
    skills, serviceAreas, languages: clean(b.languages, 100), availability: clean(b.availability, 100), ownTools: clean(b.ownTools, 100), about: clean(b.about, 600),
  });
  sendMail({ to: email, subject: 'We received your ILLAM360 membership request', title: 'Request received', html: `<p>Hi ${esc(m.name)},</p><p>Thank you for applying to join ILLAM360. Our team will review your details and contact you soon. If your application is accepted, we will email your partner login details.</p>` });
  notifyAdmin('New member request', `<p>${esc(m.name)} (${esc(phone)}) applied to join.</p>`);
  res.status(201).json({ ok: true });
}));

/* ---------- Book a service ---------- */
r.post('/bookings', ah(async (req, res) => {
  const b = req.body, phone = tenDigits(b.phone), email = clean(b.email, 120).toLowerCase();
  const service = await Service.findOne({ slug: clean(b.service, 80), active: true });
  const area = await Area.findOne({ name: clean(b.area, 80), active: true });
  if (!service) bad('Please select a service.');
  if (!area) bad('Please select your area.');
  if (clean(b.problem, 1000).length < 3) bad('Please describe the problem.');
  if (!clean(b.address)) bad('Please enter your address.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean(b.date)) || b.date < todayIST()) bad('Please choose today or a future date.');
  if (clean(b.name).length < 2) bad('Please enter your name.');
  if (phone.length !== 10) bad('Please enter a 10-digit mobile number.');
  if (!isEmail(email)) bad('Please enter a valid email address. We send your booking updates there.');
  const bk = await Booking.create({
    bookingId: await nextBookingId(), service: service.slug, serviceName: service.name, area: area.name, address: clean(b.address, 400), landmark: clean(b.landmark, 120),
    problem: clean(b.problem, 1000), date: b.date, time: clean(b.time, 60) || 'Morning (9 am to 12 pm)', name: clean(b.name, 80), phone, email,
  });
  sendMail({ to: email, subject: `Booking received ${bk.bookingId}`, title: 'Booking received', html: `<p>Hi ${esc(bk.name)}, your booking is received.</p><p><b>Booking ID:</b> ${esc(bk.bookingId)}<br><b>Service:</b> ${esc(bk.serviceName)}<br><b>Area:</b> ${esc(bk.area)}<br><b>Date:</b> ${esc(bk.date)} · ${esc(bk.time)}</p><p>We will assign a technician and keep you updated by email.</p>` });
  notifyAdmin(`New booking ${bk.bookingId}`, `<p>${esc(bk.serviceName)} · ${esc(bk.area)} · ${esc(bk.name)} ${esc(bk.phone)}</p>`);
  res.status(201).json({ bookingId: bk.bookingId });
}));

/* ---------- Review page (opened from the email link) ---------- */
const byToken = async (token) => {
  const bk = token.length >= 20 ? await Booking.findOne({ 'completion.reviewToken': token }) : null;
  if (!bk) bad('This review link is not valid.', 404);
  return bk;
};
r.get('/review/:token', ah(async (req, res) => {
  const bk = await byToken(req.params.token);
  res.json({ bookingId: bk.bookingId, service: bk.serviceName, area: bk.area, partnerName: bk.assignment?.partnerName, submitted: !!bk.completion.code });
}));
r.post('/review/:token', ah(async (req, res) => {
  const bk = await byToken(req.params.token);
  if (bk.completion.code) bad('You have already submitted this review. Thank you.', 409);
  const rating = Number(req.body.rating);
  if (!(rating >= 1 && rating <= 5)) bad('Please choose a star rating.');
  const text = clean(req.body.text, 1000);
  if (text.length < 3) bad('Please write a short review.');
  await Review.create({ booking: bk._id, bookingId: bk.bookingId, customerName: bk.name, area: bk.area, service: bk.serviceName, partnerName: bk.assignment?.partnerName, rating, text });
  const c = req.body.complaint;
  if (c && clean(c.message, 1000)) await Complaint.create({ bookingId: bk.bookingId, name: bk.name, phone: bk.phone, email: bk.email, subject: clean(c.subject, 120) || 'Complaint from review page', message: clean(c.message, 1000) });
  bk.completion.code = fourDigits(); bk.completion.reviewedAt = new Date(); await bk.save();
  // This 4-digit number is told to the partner, who types it in "New Offers" to close the job.
  res.json({ ok: true, code: bk.completion.code });
}));

/* ---------- Customer panel (no password: booking is found by the phone + email used while booking) ---------- */
const mine = async (phoneIn, emailIn) => {
  const phone = tenDigits(phoneIn), email = clean(emailIn, 120).toLowerCase();
  if (phone.length !== 10 || !isEmail(email)) bad('Enter the mobile number and email you used while booking.');
  return Booking.find({ phone, email }).sort('-createdAt').limit(50);
};
r.post('/customer/bookings', ah(async (req, res) => {
  const rows = await mine(req.body.phone, req.body.email);
  if (!rows.length) bad('No booking found for this mobile number and email.', 404);
  res.json(rows.map((b) => ({
    bookingId: b.bookingId, service: b.serviceName, area: b.area, date: b.date, time: b.time, address: b.address, problem: b.problem, createdAt: b.createdAt, state: bookingState(b),
    partnerName: b.assignment?.status === 'accepted' ? b.assignment.partnerName : null, partnerPhone: b.assignment?.status === 'accepted' ? b.assignment.partnerPhone : null,
    reviewLink: b.completion?.reviewSentAt && !b.completion.code ? `${config.clientUrl}/review/${b.completion.reviewToken}` : null,
    reviewed: !!b.completion?.code, code: b.status !== 'done' && b.completion?.code ? b.completion.code : null,
  })));
}));
r.post('/customer/complaint', ah(async (req, res) => {
  const rows = await mine(req.body.phone, req.body.email);
  const bk = rows.find((b) => b.bookingId === clean(req.body.bookingId, 30).toUpperCase());
  if (!bk) bad('Booking not found.', 404);
  if (!clean(req.body.message, 1000)) bad('Please describe the complaint.');
  await Complaint.create({ bookingId: bk.bookingId, name: bk.name, phone: bk.phone, email: bk.email, subject: clean(req.body.subject, 120) || 'Complaint', message: clean(req.body.message, 1000) });
  res.status(201).json({ ok: true });
}));

r.post('/contact', ah(async (req, res) => {
  const name = clean(req.body.name, 80), message = clean(req.body.message, 1000), phone = tenDigits(req.body.phone);
  if (!name || phone.length !== 10 || !message) bad('Please enter your name, a 10-digit mobile number and a message.');
  await Enquiry.create({ name, phone, message });
  notifyAdmin('New website enquiry', `<p>${esc(name)} (${esc(phone)})</p><p>${esc(message)}</p>`);
  res.status(201).json({ ok: true });
}));

export default r;
