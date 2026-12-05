import mongoose, { Schema } from 'mongoose';

export const BookBarcodeSequence = mongoose.model(
  'BookBarcodeSequence',
  new Schema({
    _id: String,
    lastNumber: { type: Number, required: true },
  })
);
