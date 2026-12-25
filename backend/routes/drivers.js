const express = require('express');
const User = require('../models/User');
const Ride = require('../models/Ride');
const DriverDocument = require('../models/DriverDocument');
const crypto = require('crypto');
const multer = require('multer');
const {
  validateAadhaarNumber,
  validateVehicleNumber,
  validateLicenseNumber,
  validateInsuranceNumber
} = require('../utils/driverValidation');
const jwt = require('jsonwebtoken');
const router = express.Router();

// Middleware to authenticate user
const authenticate = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) throw new Error();
    
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'Rydo_secret');
    const user = await User.findById(decoded.userId);
    if (!user) throw new Error();
    
    req.user = user;
    next();
  } catch (error) {
    res.status(401).json({ success: false, message: 'Authentication required' });
  }
};

// Get nearby drivers
router.get('/nearby', async (req, res) => {
  try {
    const { latitude, longitude, serviceType, radius = 5 } = req.query;
    
    if (!latitude || !longitude) {
      return res.status(400).json({ 
        success: false, 
        message: 'Latitude and longitude are required' 
      });
    }
    
    const vehicleTypeMap = {
      'bike-taxi': 'bike',
      'courier': 'bike',
      'auto': 'auto',
      'mini-truck': 'mini-truck',
      'truck': 'truck'
    };
    
    const requiredVehicleType = vehicleTypeMap[serviceType] || 'bike';
    
    const drivers = await User.find({
      role: 'driver',
      'driverDetails.isOnline': true,
      'driverDetails.vehicleType': requiredVehicleType,
      'driverDetails.location': {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [parseFloat(longitude), parseFloat(latitude)]
          },
          $maxDistance: radius * 1000 // Convert km to meters
        }
      }
    }).select('name phone driverDetails').limit(10);
    
    res.json({ success: true, drivers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update driver location
router.post('/update-location', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Only drivers can update location' });
    }
    
    const { latitude, longitude } = req.body;
    
    if (!latitude || !longitude) {
      return res.status(400).json({ 
        success: false, 
        message: 'Latitude and longitude are required' 
      });
    }
    
    await User.findByIdAndUpdate(req.user._id, {
      'driverDetails.location': {
        type: 'Point',
        coordinates: [parseFloat(longitude), parseFloat(latitude)]
      }
    });
    
    // Emit location update to connected customers
    const io = req.app.get('io');
    io.emit('driver_location_update', {
      driverId: req.user._id,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude)
    });
    
    res.json({ success: true, message: 'Location updated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Toggle online/offline status
router.post('/toggle-status', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Only drivers can toggle status' });
    }
    
    const { isOnline } = req.body;
    
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { 'driverDetails.isOnline': isOnline },
      { new: true }
    );
    
    res.json({ 
      success: true, 
      message: `Driver is now ${isOnline ? 'online' : 'offline'}`,
      isOnline: user.driverDetails.isOnline
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get driver dashboard data
router.get('/dashboard', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const thisMonth = new Date();
    thisMonth.setDate(1);
    thisMonth.setHours(0, 0, 0, 0);
    
    // Get today's rides and earnings
    const todayRides = await Ride.find({
      driver: req.user._id,
      status: 'completed',
      createdAt: { $gte: today }
    });
    
    // Get this month's rides and earnings
    const monthRides = await Ride.find({
      driver: req.user._id,
      status: 'completed',
      createdAt: { $gte: thisMonth }
    });
    
    // Get pending rides
    const pendingRides = await Ride.find({
      driver: req.user._id,
      status: { $in: ['accepted', 'arrived', 'started'] }
    }).populate('customer', 'name phone');
    
    const todayEarnings = todayRides.reduce((sum, ride) => sum + ride.fare.driverEarning, 0);
    const monthEarnings = monthRides.reduce((sum, ride) => sum + ride.fare.driverEarning, 0);
    
    res.json({
      success: true,
      dashboard: {
        today: {
          rides: todayRides.length,
          earnings: todayEarnings
        },
        month: {
          rides: monthRides.length,
          earnings: monthEarnings
        },
        total: {
          rides: req.user.driverDetails.totalRides,
          earnings: req.user.driverDetails.earnings
        },
        rating: req.user.driverDetails.rating,
        isOnline: req.user.driverDetails.isOnline,
        pendingRides
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get driver earnings history
router.get('/earnings', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    
    const { page = 1, limit = 20 } = req.query;
    
    const rides = await Ride.find({
      driver: req.user._id,
      status: 'completed'
    })
    .populate('customer', 'name')
    .sort({ createdAt: -1 })
    .limit(limit * 1)
    .skip((page - 1) * limit);
    
    const earnings = rides.map(ride => ({
      rideId: ride.rideId,
      customer: ride.customer.name,
      serviceType: ride.serviceType,
      distance: ride.distance,
      fare: ride.fare.total,
      commission: ride.fare.commission,
      earning: ride.fare.driverEarning,
      date: ride.createdAt,
      pickup: ride.pickup.address,
      destination: ride.destination.address
    }));
    
    res.json({ success: true, earnings });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update driver documents
router.post('/documents', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    
    const { license, rc, insurance, photo } = req.body;
    
    await User.findByIdAndUpdate(req.user._id, {
      'driverDetails.documents': {
        license,
        rc,
        insurance,
        photo
      }
    });
    
    res.json({ success: true, message: 'Documents updated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get driver profile
router.get('/profile', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    
    const driver = await User.findById(req.user._id).select('-password');
    res.json({ success: true, driver });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update driver profile
router.put('/profile', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    
    const body = req.body || {};
    const set = {};

    // Personal fields
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (name.length < 2) {
        return res.status(400).json({ success: false, message: 'Name must be at least 2 characters' });
      }
      set.name = name;
    }
    if (body.phone !== undefined) {
      const phone = String(body.phone).trim();
      if (!/^\d{10}$/.test(phone)) {
        return res.status(400).json({ success: false, message: 'Phone number must be exactly 10 digits' });
      }
      set.phone = phone;
    }
    if (body.email !== undefined) {
      const email = String(body.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, message: 'Valid email is required' });
      }
      set.email = email;
    }

    // Vehicle + document fields only. Never accept earnings, rating, isOnline,
    // location, docStatus, isVerified, etc. from the client.
    const details = body.driverDetails || {};
    const current = (req.user.driverDetails && req.user.driverDetails.toObject
      ? req.user.driverDetails.toObject()
      : req.user.driverDetails) || {};
    const currentDocs = current.documents || {};
    const vehicleTypes = ['bike', 'auto', 'car', 'mini-truck', 'truck'];
    const fieldErrors = [];
    let documentsChanged = false;

    if (details.vehicleType !== undefined && details.vehicleType !== '') {
      if (!vehicleTypes.includes(details.vehicleType)) {
        fieldErrors.push('Invalid vehicle type');
      } else {
        set['driverDetails.vehicleType'] = details.vehicleType;
      }
    }
    if (details.vehicleModel !== undefined) {
      set['driverDetails.vehicleModel'] = String(details.vehicleModel).trim().slice(0, 50);
    }

    // Validates a value, rejects duplicates held by another driver, and marks
    // the matching document "pending" for admin review when it changes.
    const applyDocument = async ({ label, input, validate, currentValue, dupPath, valuePaths, statusKey }) => {
      if (input === undefined) return null;
      if (String(input).trim() === '') return null;
      const { value, error } = validate(input);
      if (error) {
        fieldErrors.push(error);
        return null;
      }
      if (dupPath) {
        const taken = await User.exists({ _id: { $ne: req.user._id }, [dupPath]: value });
        if (taken) {
          fieldErrors.push(`${label} is already registered to another account`);
          return null;
        }
      }
      if (value !== currentValue) {
        valuePaths.forEach(p => { set[p] = value; });
        if (statusKey) {
          set[`driverDetails.docStatus.${statusKey}`] = 'pending';
          set[`driverDetails.docNotes.${statusKey}`] = '';
        }
        documentsChanged = true;
      }
      return value;
    };

    const vehicleNumber = await applyDocument({
      label: 'Vehicle number',
      input: details.vehicleNumber,
      validate: validateVehicleNumber,
      currentValue: current.vehicleNumber,
      dupPath: 'driverDetails.vehicleNumber',
      valuePaths: ['driverDetails.vehicleNumber']
    });

    await applyDocument({
      label: 'License number',
      input: details.licenseNumber,
      validate: validateLicenseNumber,
      currentValue: current.licenseNumber,
      dupPath: 'driverDetails.licenseNumber',
      valuePaths: ['driverDetails.licenseNumber', 'driverDetails.documents.license'],
      statusKey: 'license'
    });

    const documents = details.documents || {};
    const rcNumber = await applyDocument({
      label: 'RC number',
      input: documents.rc,
      validate: validateVehicleNumber,
      currentValue: currentDocs.rc,
      valuePaths: ['driverDetails.documents.rc'],
      statusKey: 'rc'
    });
    await applyDocument({
      label: 'Insurance policy number',
      input: documents.insurance,
      validate: validateInsuranceNumber,
      currentValue: currentDocs.insurance,
      valuePaths: ['driverDetails.documents.insurance'],
      statusKey: 'insurance'
    });

    // Aadhaar: validate (12 digits + Verhoeff checksum), keep only the last 4 digits
    // plus a keyed hash to catch the same number on another account.
    if (documents.aadhaar !== undefined && String(documents.aadhaar).trim() !== '') {
      const { value, error } = validateAadhaarNumber(documents.aadhaar);
      if (error) {
        fieldErrors.push(error);
      } else {
        const hash = crypto
          .createHmac('sha256', process.env.JWT_SECRET || 'Rydo_secret')
          .update(value)
          .digest('hex');
        const taken = await User.exists({
          _id: { $ne: req.user._id },
          'driverDetails.aadhaarHash': hash
        });
        if (taken) {
          fieldErrors.push('Aadhaar number is already registered to another account');
        } else {
          const stored = await User.findById(req.user._id).select('+driverDetails.aadhaarHash');
          if (!stored.driverDetails || stored.driverDetails.aadhaarHash !== hash) {
            set['driverDetails.aadhaarHash'] = hash;
            set['driverDetails.aadhaarLast4'] = value.slice(-4);
            set['driverDetails.docStatus.aadhaar'] = 'pending';
            set['driverDetails.docNotes.aadhaar'] = '';
            documentsChanged = true;
          }
        }
      }
    }

    // Consistency: the RC must belong to the vehicle that was entered
    const effectiveVehicle = vehicleNumber || current.vehicleNumber;
    const effectiveRc = rcNumber || currentDocs.rc;
    if (effectiveVehicle && effectiveRc && effectiveVehicle !== effectiveRc) {
      fieldErrors.push('RC number does not match the vehicle number');
    }
    // Changing the vehicle number invalidates a previously approved RC
    if (vehicleNumber && vehicleNumber !== current.vehicleNumber && currentDocs.rc) {
      set['driverDetails.docStatus.rc'] = 'pending';
    }

    if (fieldErrors.length > 0) {
      return res.status(400).json({ success: false, message: fieldErrors.join('. ') });
    }

    // Any changed detail needs the admin to review the driver again
    if (documentsChanged) set.isVerified = false;

    if (Object.keys(set).length === 0) {
      // Nothing changed – return the current profile as a no-op success so the
      // caller (e.g. document save flow) can safely continue to the next step.
      const driver = await User.findById(req.user._id).select('-password');
      return res.json({ success: true, message: 'Nothing to update', driver });
    }
    set.updatedAt = Date.now();

    const driver = await User.findByIdAndUpdate(
      req.user._id,
      { $set: set },
      { new: true, runValidators: true }
    ).select('-password');
    
    res.json({ success: true, message: 'Profile updated successfully', driver });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'Email or phone is already in use' });
    }
    res.status(500).json({ success: false, message: error.message });
  }
});

// ---- KYC document images (licence, Aadhaar, RC, insurance) ----
const DOC_KEYS = ['license', 'aadhaar', 'rc', 'insurance'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 }
});

// Trust the file's bytes, not the client-supplied type
function detectImageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  return null;
}

// Upload (or replace) the image for one document
router.post('/documents/:docKey', authenticate, (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 3 MB)' : 'Upload failed';
      return res.status(400).json({ success: false, message });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    const { docKey } = req.params;
    if (!DOC_KEYS.includes(docKey)) {
      return res.status(400).json({ success: false, message: 'Unknown document' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Choose an image to upload' });
    }
    const contentType = detectImageType(req.file.buffer);
    if (!contentType) {
      return res.status(400).json({ success: false, message: 'Only JPG or PNG images are allowed' });
    }

    await DriverDocument.findOneAndUpdate(
      { driver: req.user._id, docKey },
      { contentType, size: req.file.size, data: req.file.buffer, uploadedAt: new Date() },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const driver = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          [`driverDetails.docFiles.${docKey}`]: true,
          [`driverDetails.docStatus.${docKey}`]: 'pending',
          [`driverDetails.docNotes.${docKey}`]: '',
          isVerified: false,
          updatedAt: Date.now()
        }
      },
      { new: true }
    ).select('-password');

    res.json({ success: true, message: 'Document uploaded', driver });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Download your own document image (private: owner only)
router.get('/documents/:docKey', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver' || !DOC_KEYS.includes(req.params.docKey)) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const doc = await DriverDocument.findOne({ driver: req.user._id, docKey: req.params.docKey }).select('+data');
    if (!doc) {
      return res.status(404).json({ success: false, message: 'No file uploaded' });
    }
    res.set({
      'Content-Type': doc.contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.send(doc.data);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Log driver activity
router.post('/activity-log', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Driver access required' });
    }
    
    const { action, newStatus, rideId, section } = req.body;
    
    // Log activity (in production, you might want to store this in a separate collection)
    console.log(`Driver ${req.user._id} performed action: ${action} in section: ${section}`, {
      newStatus,
      rideId,
      timestamp: new Date()
    });
    
    res.json({
      success: true,
      message: 'Activity logged successfully'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;