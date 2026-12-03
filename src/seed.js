import mongoose from 'mongoose';
import { connect, ensureSeed } from './db.js';
await connect(); await ensureSeed(); await mongoose.disconnect(); console.log('Seed done.');
