const mongoose = require('mongoose');

// Private storage for driver KYC images (licence, Aadhaar, RC, ...).
// Never expose through a public URL: only the owner and admins may download.
const driverDocumentSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  docKey: { type: String, enum: ['license', 'aadhaar', 'rc', 'insurance'], required: true },
  contentType: { type: String, enum: ['image/jpeg', 'image/png'], required: true },
  size: { type: Number, required: true },
  data: { type: Buffer, required: true, select: false },
  uploadedAt: { type: Date, default: Date.now }
});

// One current file per driver and document type
driverDocumentSchema.index({ driver: 1, docKey: 1 }, { unique: true });

module.exports = mongoose.model('DriverDocument', driverDocumentSchema);
