import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const opts = { timestamps: true };

export const Service = model('Service', new Schema({
  slug: { type: String, unique: true, required: true }, name: { type: String, required: true }, active: { type: Boolean, default: true }, order: Number,
}, opts));

export const Area = model('Area', new Schema({
  name: { type: String, unique: true, required: true, trim: true }, active: { type: Boolean, default: true }, note: { type: String, default: '' },
}, opts));

export const Admin = model('Admin', new Schema({
  name: String, email: { type: String, unique: true, lowercase: true, required: true }, passwordHash: { type: String, required: true },
}, opts));

/** Job application from the "Be a Member" page. */
export const Member = model('Member', new Schema({
  name: { type: String, required: true }, phone: { type: String, required: true, index: true }, email: { type: String, required: true, lowercase: true },
  age: Number, gender: String, address: String, area: String,
  experienceYears: Number, experienceDetails: String, previousWork: String,
  skills: [String], serviceAreas: [String], languages: String, availability: String, ownTools: String, about: String,
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', index: true },
  partner: { type: Schema.Types.ObjectId, ref: 'Partner' }, decidedAt: Date,
}, opts));

/** Created when the admin accepts a member request. loginId = phone, password = last 4 digits of phone. */
export const Partner = model('Partner', new Schema({
  member: { type: Schema.Types.ObjectId, ref: 'Member' },
  name: String, phone: { type: String, unique: true, required: true }, email: String, passwordHash: { type: String, required: true },
  address: String, area: String, experienceYears: Number, areas: [String],
  services: [{ _id: false, slug: String, name: String, accepted: { type: Boolean, default: false }, acceptedAt: Date }],
  active: { type: Boolean, default: true },
}, opts));

const assignment = new Schema({
  partner: { type: Schema.Types.ObjectId, ref: 'Partner' }, partnerName: String, partnerPhone: String,
  status: { type: String, enum: ['pending', 'accepted', 'not_accepted'], default: 'pending' },
  assignedAt: Date, respondedAt: Date, history: [{ _id: false, partnerName: String, status: String, at: Date }],
}, { _id: false });

export const Booking = model('Booking', new Schema({
  bookingId: { type: String, unique: true, index: true },
  service: String, serviceName: String, area: String, address: String, landmark: String, problem: String, date: String, time: String,
  name: String, phone: String, email: String,
  assignment: { type: assignment, default: undefined },
  completion: { reviewToken: { type: String, index: true, sparse: true }, reviewSentAt: Date, code: String, reviewedAt: Date, doneAt: Date },
  status: { type: String, enum: ['new', 'assigned', 'done', 'cancelled'], default: 'new', index: true },
  payment: { amount: Number, method: String, note: String, receivedAt: Date },
}, opts));

export const Review = model('Review', new Schema({
  booking: { type: Schema.Types.ObjectId, ref: 'Booking' }, bookingId: String, customerName: String, area: String, service: String, partnerName: String,
  rating: { type: Number, min: 1, max: 5, required: true }, text: String,
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', index: true },
}, opts));

export const Complaint = model('Complaint', new Schema({
  bookingId: String, name: String, phone: String, email: String, subject: String, message: String,
  status: { type: String, enum: ['open', 'resolved'], default: 'open' }, adminNote: String,
}, opts));

/** Partner -> admin support messages. */
export const Support = model('Support', new Schema({
  partner: { type: Schema.Types.ObjectId, ref: 'Partner' }, partnerName: String, partnerPhone: String, subject: String, message: String,
  reply: String, status: { type: String, enum: ['open', 'answered'], default: 'open' },
}, opts));

export const Counter = model('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }));
