/**
 * Single source of truth for ride fares (used by /customers/estimate and /rides/book).
 *
 * Return ride: the captain waits at the destination, then brings the customer
 * back to the pickup point.
 *   - Return leg: same distance charged again at the per-km rate (no second base fare).
 *   - Waiting: ₹1 per minute, 1–20 minutes.
 */
const RATES = {
  'bike-taxi': { base: 25, perKm: 8, time: 15 },
  'courier': { base: 20, perKm: 6, time: 20 },
  'auto': { base: 40, perKm: 12, time: 12 },
  'mini-truck': { base: 100, perKm: 20, time: 25 },
  'truck': { base: 200, perKm: 35, time: 30 }
};

const WAIT_RATE_PER_MIN = 1;
const MIN_WAIT = 1;
const MAX_WAIT = 20;
const COMMISSION = 0.2;

const round2 = n => Math.round(n * 100) / 100;

/** Straight-line distance in km between [lng, lat] pairs (rough), minimum 1 km. */
function distanceKm(pickupCoords, destCoords) {
  const d = Math.sqrt(
    Math.pow(destCoords[0] - pickupCoords[0], 2) +
    Math.pow(destCoords[1] - pickupCoords[1], 2)
  ) * 111;
  return round2(Math.max(d, 1));
}

/**
 * Validates the optional `returnTrip` from a request body.
 * Returns { returnTrip } or { error }.
 */
function parseReturnTrip(raw) {
  if (!raw || raw.enabled !== true) return { returnTrip: { enabled: false, waitMinutes: 0 } };
  const wait = Number(raw.waitMinutes);
  if (!Number.isInteger(wait) || wait < MIN_WAIT || wait > MAX_WAIT) {
    return { error: `Return ride wait time must be a whole number between ${MIN_WAIT} and ${MAX_WAIT} minutes` };
  }
  return { returnTrip: { enabled: true, waitMinutes: wait } };
}

function calculateFare(distance, serviceType, returnTrip = { enabled: false, waitMinutes: 0 }) {
  const rate = RATES[serviceType] || RATES['bike-taxi'];
  const baseFare = rate.base;
  const distanceFare = round2(distance * rate.perKm);
  const returnFare = returnTrip.enabled ? distanceFare : 0;
  const waitingCharge = returnTrip.enabled ? returnTrip.waitMinutes * WAIT_RATE_PER_MIN : 0;
  const total = round2(baseFare + distanceFare + returnFare + waitingCharge);
  const commission = round2(total * COMMISSION);
  return {
    baseFare,
    distanceFare,
    returnFare,
    waitingCharge,
    total,
    commission,
    driverEarning: round2(total - commission)
  };
}

/** Estimated trip time in minutes (return trips add the way back plus the wait). */
function estimatedMinutes(distance, serviceType, returnTrip = { enabled: false, waitMinutes: 0 }) {
  const rate = RATES[serviceType] || RATES['bike-taxi'];
  const oneWay = Math.ceil(distance * rate.time / 10);
  return returnTrip.enabled ? oneWay * 2 + returnTrip.waitMinutes : oneWay;
}

module.exports = { calculateFare, distanceKm, parseReturnTrip, estimatedMinutes, WAIT_RATE_PER_MIN, MIN_WAIT, MAX_WAIT };
