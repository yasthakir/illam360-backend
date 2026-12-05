import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { Service, Area, Admin } from './models/index.js';
import { readFileSync } from 'node:fs';
const load = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const services = load('./data/services.json'), areas = load('./data/areas.json');

export async function connect() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
  console.log('[db] connected to MongoDB');
}

/** First start: fill services, areas and the first admin. Safe to run every time. */
export async function ensureSeed() {
  const existingServices = new Set(await Service.distinct('slug'));
  const missingServices = services
    .map((service, order) => ({ ...service, order, active: true }))
    .filter((service) => !existingServices.has(service.slug));
  if (missingServices.length) {
    await Service.insertMany(missingServices);
    console.log(`[seed] ${missingServices.length} new services`);
  }
  if (!(await Area.countDocuments())) {
    await Area.insertMany(areas.map((name) => ({ name, active: true })));
    console.log(`[seed] ${areas.length} Tirunelveli areas`);
  }
  if (!(await Admin.countDocuments())) {
    const a = config.admin;
    await Admin.create({ name: a.name, email: a.email, passwordHash: await bcrypt.hash(a.password, 10) });
    console.log(`[seed] admin created: ${a.email}  (change the password from .env / database after first login)`);
  }
}
