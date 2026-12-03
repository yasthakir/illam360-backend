import mongoose from 'mongoose';
export const Enquiry = mongoose.model('Enquiry', new mongoose.Schema({ name: String, phone: String, message: String }, { timestamps: true }));
