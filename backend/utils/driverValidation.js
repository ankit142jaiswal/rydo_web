// Format validation for driver documents / vehicle details (India).
// This checks that values are well-formed. It does NOT prove a document exists
// in a government record; that needs a paid API (e.g. Parivahan/Surepass/Signzy).

const clean = (value) => String(value || '').toUpperCase().replace(/[\s-]/g, '');

// Standard: KA01AB1234, MH12A1234, DL1CAB1234. Bharat series: 22BH1234AA
const VEHICLE_NUMBER = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

// Driving licence: 2-letter state + 2-digit RTO + 4-digit year + 7-digit serial (15 chars)
const LICENSE_NUMBER = /^[A-Z]{2}\d{2}\d{4}\d{7}$/;

// Insurance policy numbers vary by insurer: 6-30 letters, digits, "/" or "-"
const INSURANCE_NUMBER = /^[A-Z0-9/-]{6,30}$/;

// Verhoeff checksum, used by the last digit of every real Aadhaar number
const VERHOEFF_D = [
  [0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],
  [3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],
  [6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],
  [9,8,7,6,5,4,3,2,1,0]
];
const VERHOEFF_P = [
  [0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],
  [8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],
  [2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]
];

function verhoeffValid(digits) {
  let c = 0;
  const reversed = digits.split('').reverse().map(Number);
  for (let i = 0; i < reversed.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][reversed[i]]];
  }
  return c === 0;
}

// Aadhaar: 12 digits, never starts with 0 or 1, last digit is a Verhoeff check digit
function validateAadhaarNumber(input) {
  const value = String(input || '').replace(/[\s-]/g, '');
  if (!/^[2-9]\d{11}$/.test(value) || !verhoeffValid(value)) {
    return { error: 'Invalid Aadhaar number. Enter the 12-digit number printed on the card.' };
  }
  return { value };
}

function validateVehicleNumber(input) {
  const value = clean(input);
  if (!VEHICLE_NUMBER.test(value)) {
    return { error: 'Invalid vehicle number. Use the format KA01AB1234.' };
  }
  return { value };
}

function validateLicenseNumber(input) {
  const value = clean(input);
  if (!LICENSE_NUMBER.test(value)) {
    return { error: 'Invalid license number. Use the format DL0420110149646 (state, RTO, year, 7 digits).' };
  }
  const year = parseInt(value.slice(4, 8), 10);
  if (year < 1950 || year > new Date().getFullYear()) {
    return { error: 'Invalid license number: the issue year is not valid.' };
  }
  return { value };
}

function validateInsuranceNumber(input) {
  const value = String(input || '').toUpperCase().replace(/\s/g, '');
  if (!INSURANCE_NUMBER.test(value)) {
    return { error: 'Invalid insurance policy number (6-30 letters, digits, "/" or "-").' };
  }
  return { value };
}

module.exports = {
  clean,
  validateAadhaarNumber,
  validateVehicleNumber,
  validateLicenseNumber,
  validateInsuranceNumber
};
