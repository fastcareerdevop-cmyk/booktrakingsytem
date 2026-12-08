import mongoose, { Schema } from 'mongoose';

const centerDispatchSchema = new Schema({
  _id: { type: String, required: true },
  recipientType: { type: String, enum: ['STUDENT', 'FACULTY', 'OTHER'], required: true },
  name: { type: String, required: true },
  email: String,
  mobile: String,
  receiptNumber: { type: String, trim: true, maxlength: 128 },
  remark: { type: String, required: true },
  itemType: { type: String, enum: ['PRODUCT', 'BOOK'], required: true },
  code: { type: String, required: true },
  productId: String,
  quantity: { type: Number, required: true },
  books: [{
    _id: false,
    bookCode: { type: String, required: true },
    bookName: { type: String, required: true },
    quantity: { type: Number, required: true },
    remainingStock: { type: Number, required: true },
  }],
  revision: { type: Number, default: 0 },
  createFingerprint: String,
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  dispatchedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

centerDispatchSchema.index({ createdAt: -1 });
centerDispatchSchema.index({ 'books.bookCode': 1, createdAt: -1 });

export const CenterDispatch = mongoose.model('CenterDispatch', centerDispatchSchema);
