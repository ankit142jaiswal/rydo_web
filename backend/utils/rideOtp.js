const crypto = require('crypto');
const User = require('../models/User');

/**
 * Per-customer 4-digit ride OTP.
 *
 * Generated once at registration and reused for every ride. The customer
 * shows it to the captain, who must enter it to start the trip.
 *
 * A 4-digit code has only 9000 values, so uniqueness across customers is
 * best-effort: we retry to avoid collisions while free codes remain. The
 * OTP is always checked against the ride's own customer, so a collision
 * never lets the wrong rider start a trip.
 */
const randomOtp = () => String(crypto.randomInt(1000, 10000));

async function generateUniqueRideOtp(maxTries = 25) {
  for (let i = 0; i < maxTries; i++) {
    const otp = randomOtp();
    const taken = await User.exists({ 'customerDetails.rideOtp': otp });
    if (!taken) return otp;
  }
  return randomOtp();
}

/** Ensures a customer document has a ride OTP (for accounts created before this feature). */
async function ensureRideOtp(user) {
  if (!user || user.role !== 'customer') return null;
  if (user.customerDetails && user.customerDetails.rideOtp) return user.customerDetails.rideOtp;
  const otp = await generateUniqueRideOtp();
  await User.updateOne({ _id: user._id }, { $set: { 'customerDetails.rideOtp': otp } });
  if (user.customerDetails) user.customerDetails.rideOtp = otp;
  return otp;
}

module.exports = { generateUniqueRideOtp, ensureRideOtp };
