const express = require('express');
const router = express.Router();
const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey123';

// Register User (always creates regular users)
router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    
    // Check if user exists
    let user = await User.findOne({ $or: [{ email }, { username }] });
    if (user) {
      return res.status(400).json({ msg: 'User already exists' });
    }

    user = new User({
      username,
      email,
      password,
      role: 'user' // Regular users only via registration
    });

    // Hash password
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);

    await user.save();

    // Create JWT Payload
    const payload = {
      user: {
        id: user.id
      }
    };

    jwt.sign(payload, JWT_SECRET, { expiresIn: '10h' }, (err, token) => {
      if (err) throw err;
      res.json({ token, userId: user.id, username: user.username, role: user.role });
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = (io) => {
  // Login User
  router.post('/login', async (req, res) => {
    try {
      const { username, password } = req.body;

      let user = await User.findOne({ username });
      if (!user) {
        return res.status(400).json({ msg: 'Invalid Credentials' });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(400).json({ msg: 'Invalid Credentials' });
      }

      const payload = {
        user: {
          id: user.id
        }
      };

      // Notify admins of login
      if (io && io.sendSystemNotice) {
        io.sendSystemNotice({
          type: 'login',
          title: 'User Login',
          message: `${user.username} (${user.role}) has logged in.`,
          severity: 'info'
        });
      }
      
      // Notify everyone of login activity (for demo purposes)
      if (io && io.broadcastSystemNotice) {
        io.broadcastSystemNotice({
          type: 'login',
          title: 'System Notice',
          message: `${user.username} joined the session.`,
          severity: 'info'
        });
      }


      jwt.sign(payload, JWT_SECRET, { expiresIn: '10h' }, (err, token) => {
        if (err) throw err;
        res.json({ token, userId: user.id, username: user.username, role: user.role });
      });
    } catch (err) {
      console.error(err.message);
      res.status(500).send('Server error');
    }
  });

  return router;
};

