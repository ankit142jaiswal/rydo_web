const express = require('express');
const Ride = require('../models/Ride');
const User = require('../models/User');
const { ensureRideOtp } = require('../utils/rideOtp');
const { calculateFare, distanceKm, parseReturnTrip, estimatedMinutes } = require('../utils/fare');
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

// Fare calculation lives in ../utils/fare.js (shared with /customers/estimate)

// A ride in any of these states blocks the customer from booking another
const ACTIVE_RIDE_STATUSES = ['requested', 'accepted', 'arrived', 'started'];

// Book a ride
router.post('/book', authenticate, async (req, res) => {
  try {
    const { pickup, destination, serviceType, paymentMethod, specialInstructions } = req.body;

    const { returnTrip, error: returnError } = parseReturnTrip(req.body.returnTrip);
    if (returnError) return res.status(400).json({ success: false, message: returnError });

    // One ride at a time: block booking while the customer has a ride in progress
    const activeRide = await Ride.findOne({
      customer: req.user._id,
      status: { $in: ACTIVE_RIDE_STATUSES }
    }).select('rideId status');
    if (activeRide) {
      return res.status(409).json({
        success: false,
        code: 'ACTIVE_RIDE_EXISTS',
        message: 'You already have a ride in progress. Complete or cancel it before booking another.',
        activeRide: { rideId: activeRide.rideId, status: activeRide.status }
      });
    }

    const distance = distanceKm(pickup.coordinates, destination.coordinates);
    const fare = calculateFare(distance, serviceType, returnTrip);
    
    const ride = new Ride({
      customer: req.user._id,
      serviceType,
      pickup,
      destination,
      distance,
      duration: estimatedMinutes(distance, serviceType, returnTrip),
      fare,
      returnTrip,
      payment: { method: paymentMethod },
      specialInstructions
    });
    
    await ride.save();
    await ride.populate('customer', 'name phone');
    
    // Map service type to the required driver vehicle type
    const vehicleTypeMap = {
      'bike-taxi': 'bike',
      'courier': 'bike',
      'auto': 'auto',
      'mini-truck': 'mini-truck',
      'truck': 'truck'
    };
    const requiredVehicleType = vehicleTypeMap[serviceType] || 'bike';

    // Find nearby ONLINE drivers matching the vehicle type.
    // Try geo-proximity first (within 10km); fall back to all matching online drivers.
    let nearbyDrivers = [];
    try {
      nearbyDrivers = await User.find({
        role: 'driver',
        isActive: true,
        'driverDetails.isOnline': true,
        'driverDetails.vehicleType': { $in: [requiredVehicleType, null] },
        'driverDetails.location': {
          $near: {
            $geometry: { type: 'Point', coordinates: pickup.coordinates },
            $maxDistance: 10000 // 10 km
          }
        }
      }).select('_id name').limit(10);
    } catch (geoErr) {
      // Geospatial query can fail if coordinates/index are missing — fall back.
      nearbyDrivers = [];
    }

    if (nearbyDrivers.length === 0) {
      nearbyDrivers = await User.find({
        role: 'driver',
        isActive: true,
        'driverDetails.isOnline': true,
        'driverDetails.vehicleType': { $in: [requiredVehicleType, null] }
      }).select('_id name').limit(10);
    }

    // Persist a notification for each nearby driver
    const Notification = require('../models/Notification');
    const notifTitle = 'New Ride Request';
    const notifMessage = `${serviceType} ride from ${ride.pickup.address || 'pickup'} to ${ride.destination.address || 'destination'}` +
      (returnTrip.enabled ? ` and back (wait ${returnTrip.waitMinutes} min)` : '') +
      ` — ₹${ride.fare.total}`;
    if (nearbyDrivers.length > 0) {
      await Notification.insertMany(nearbyDrivers.map(d => ({
        userId: d._id,
        type: 'ride_update',
        title: notifTitle,
        message: notifMessage,
        priority: 'high',
        actionRequired: true,
        details: {
          rideId: ride.rideId,
          serviceType: ride.serviceType,
          fare: ride.fare.total,
          pickup: ride.pickup,
          destination: ride.destination
        }
      })));
    }

    // Emit a targeted socket event to each nearby driver's room
    const io = req.app.get('io');
    const payload = {
      rideId: ride.rideId,
      pickup: ride.pickup,
      destination: ride.destination,
      serviceType: ride.serviceType,
      fare: ride.fare.total,
      distance: ride.distance,
      returnTrip: ride.returnTrip,
      customerName: ride.customer.name,
      title: notifTitle,
      message: notifMessage
    };
    nearbyDrivers.forEach(d => {
      io.to(`driver_${d._id}`).emit('new_ride_request', payload);
    });
    
    res.status(201).json({
      success: true,
      message: 'Ride booked successfully',
      ride,
      rideOtp: await ensureRideOtp(req.user),
      notifiedDrivers: nearbyDrivers.length
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get user's rides
router.get('/my-rides', authenticate, async (req, res) => {
  try {
    const query = req.user.role === 'driver' 
      ? { driver: req.user._id }
      : { customer: req.user._id };
    
    const rides = await Ride.find(query)
      .populate('customer', 'name phone')
      .populate('driver', 'name phone driverDetails.vehicleNumber')
      .sort({ createdAt: -1 })
      .limit(50);
    
    res.json({ success: true, rides });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Open ride requests a driver can accept (matching the driver's vehicle type)
router.get('/available', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Only drivers can view available rides' });
    }

    const serviceTypesByVehicle = {
      bike: ['bike-taxi', 'courier'],
      auto: ['auto'],
      'mini-truck': ['mini-truck'],
      truck: ['truck']
    };
    const vehicleType = req.user.driverDetails && req.user.driverDetails.vehicleType;
    const serviceTypes = serviceTypesByVehicle[vehicleType]; // undefined if not set: show all

    const query = { status: 'requested', driver: { $exists: false } };
    if (serviceTypes) query.serviceType = { $in: serviceTypes };

    const rides = await Ride.find({ ...query })
      .populate('customer', 'name phone')
      .sort({ createdAt: -1 })
      .limit(50);

    res.json({ success: true, rides });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Accept ride (driver)
router.post('/:rideId/accept', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'driver') {
      return res.status(403).json({ success: false, message: 'Only drivers can accept rides' });
    }
    
    // Atomic claim so two drivers cannot accept the same ride
    const ride = await Ride.findOneAndUpdate(
      { rideId: req.params.rideId, status: 'requested' },
      { $set: { driver: req.user._id, status: 'accepted', 'timeline.accepted': new Date() } },
      { new: true }
    );
    if (!ride) {
      return res.status(404).json({ success: false, message: 'Ride not found or already accepted' });
    }
    
    await ride.populate(['customer', 'driver']);
    
    // Notify customer
    const io = req.app.get('io');
    io.to(`customer_${ride.customer._id}`).emit('ride_accepted', {
      rideId: ride.rideId,
      driver: {
        name: req.user.name,
        phone: req.user.phone,
        vehicleNumber: req.user.driverDetails.vehicleNumber,
        rating: req.user.driverDetails.rating
      }
    });
    
    res.json({ success: true, message: 'Ride accepted', ride });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update ride status
router.put('/:rideId/status', authenticate, async (req, res) => {
  try {
    const { status } = req.body;
    const ride = await Ride.findOne({ rideId: req.params.rideId });
    
    if (!ride) {
      return res.status(404).json({ success: false, message: 'Ride not found' });
    }
    
    // Check permissions
    if (req.user.role === 'driver' && (!ride.driver || !ride.driver.equals(req.user._id))) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    // Captain must enter the customer's ride OTP to start the trip
    if (status === 'started' && req.user.role === 'driver') {
      const customer = await User.findById(ride.customer);
      const expected = await ensureRideOtp(customer);
      const given = String(req.body.otp || '').trim();
      if (!given) {
        return res.status(400).json({ success: false, message: 'Ride OTP is required to start the trip' });
      }
      if (given !== expected) {
        return res.status(400).json({ success: false, message: 'Incorrect OTP. Ask the customer for their 4-digit ride OTP.' });
      }
    }
    
    ride.status = status;
    ride.timeline[status] = new Date();
    
    // Update driver earnings on completion
    if (status === 'completed') {
      await User.findByIdAndUpdate(ride.driver, {
        $inc: { 
          'driverDetails.earnings': ride.fare.driverEarning,
          'driverDetails.totalRides': 1
        }
      });
      
      await User.findByIdAndUpdate(ride.customer, {
        $inc: { 'customerDetails.totalRides': 1 }
      });
    }
    
    await ride.save();
    await ride.populate(['customer', 'driver']);
    
    // Emit status update
    const io = req.app.get('io');
    io.to(`customer_${ride.customer._id}`).emit('ride_status_update', {
      rideId: ride.rideId,
      status: ride.status
    });
    
    res.json({ success: true, message: 'Status updated', ride });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get ride details
router.get('/:rideId', authenticate, async (req, res) => {
  try {
    const ride = await Ride.findOne({ rideId: req.params.rideId })
      .populate('customer', 'name phone')
      .populate('driver', 'name phone driverDetails');
    
    if (!ride) {
      return res.status(404).json({ success: false, message: 'Ride not found' });
    }

    // Only the ride's own customer gets their OTP back
    const isCustomer = ride.customer && ride.customer._id.equals(req.user._id);
    const rideOtp = isCustomer ? await ensureRideOtp(req.user) : undefined;

    res.json({ success: true, ride, ...(rideOtp && { rideOtp }) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Rate ride
router.post('/:rideId/rate', authenticate, async (req, res) => {
  try {
    const { rating, feedback } = req.body;
    const ride = await Ride.findOne({ rideId: req.params.rideId });
    
    if (!ride) {
      return res.status(404).json({ success: false, message: 'Ride not found' });
    }
    
    if (req.user.role === 'customer') {
      ride.rating.customerRating = rating;
      ride.rating.customerFeedback = feedback;
    } else {
      ride.rating.driverRating = rating;
      ride.rating.driverFeedback = feedback;
    }
    
    await ride.save();
    res.json({ success: true, message: 'Rating submitted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;