const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { validationResult, body } = require('express-validator');
const { authenticateToken } = require('../middleware/auth');
const { generateUniqueRideOtp, ensureRideOtp } = require('../utils/rideOtp');
const router = express.Router();

// Generate JWT Token
const generateToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET || 'Rydo_secret', { expiresIn: '7d' });
};

// Register User
router.post('/register', [
  body('name').trim().isLength({ min: 2 }).withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('phone').isLength({ min: 10, max: 10 }).isNumeric().withMessage('Phone number must be exactly 10 digits'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('role').isIn(['customer', 'driver', 'admin']).withMessage('Role must be customer, driver, or admin')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { name, email, phone, password, role, adminCode } = req.body;

    // Check admin code if registering as admin
    if (role === 'admin') {
      const requiredAdminCode = process.env.ADMIN_CODE || 'Rydo_ADMIN_2023';
      if (!adminCode || adminCode !== requiredAdminCode) {
        return res.status(400).json({ 
          success: false, 
          message: 'Invalid admin code. Contact system administrator.' 
        });
      }
    }

    // Check if user exists
    const existingUser = await User.findOne({ $or: [{ email }, { phone }] });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'User already exists' });
    }

    // Create user
    const userData = { name, email, phone, password, role };
    
    // Initialize role-specific details
    if (role === 'customer') {
      userData.customerDetails = {
        addresses: [],
        totalRides: 0,
        rating: 5.0,
        rideOtp: await generateUniqueRideOtp()
      };
    } else if (role === 'driver') {
      userData.driverDetails = {
        isOnline: false,
        rating: 5.0,
        totalRides: 0,
        earnings: 0,
        location: {
          type: 'Point',
          coordinates: [0, 0]
        }
      };
    }
    
    const user = new User(userData);
    await user.save();

    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        ...(user.role === 'customer' && { rideOtp: user.customerDetails?.rideOtp })
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Login User
router.post('/login', [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { email, password } = req.body;

    // Find user
    const user = await User.findOne({ email });
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const token = generateToken(user._id);
    const rideOtp = await ensureRideOtp(user);

    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        wallet: user.wallet,
        isVerified: user.isVerified,
        ...(rideOtp && { rideOtp })
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get User Profile — uses shared auth middleware
router.get('/profile', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    await ensureRideOtp(user);
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update Profile — uses shared auth middleware
router.put('/profile', authenticateToken, async (req, res) => {
  try {
    // Whitelist allowed fields to prevent mass assignment
    const allowedFields = ['name', 'phone', 'avatar', 'addresses'];
    const updates = {};
    Object.keys(req.body).forEach(key => {
      if (allowedFields.includes(key)) updates[key] = req.body[key];
    });

    const user = await User.findByIdAndUpdate(
      req.user.userId,
      { ...updates, updatedAt: Date.now() },
      { new: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;