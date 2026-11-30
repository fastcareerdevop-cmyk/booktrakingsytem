import mongoose, { Schema } from 'mongoose';

export const damageSources = ['PRINTER', 'COURIER', 'OTHER'] as const;

const damagedBookSchema = new Schema(
  {
    _id: { type: String, required: true },
    bookCode: { type: String, required: true },
    bookName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    source: { type: String, enum: damageSources, required: true },
    sourceDetail: { type: String, maxlength: 250 },
    deductedFromMainStock: { type: Boolean, required: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

damagedBookSchema.index({ createdAt: -1, _id: -1 });

export const DamagedBook = mongoose.model('DamagedBook', damagedBookSchema);
