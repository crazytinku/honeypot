const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Middleware
app.use(cors());
app.use(express.json());
// Serve static frontend files from 'public' folder
app.use(express.static(path.join(__dirname, '../public')));

// Database Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/chat-honeypot';
mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('MongoDB connected');
    // Seed default admin account if it doesn't exist
    await seedAdmin();
  })
  .catch(err => console.error('MongoDB connection error:', err));

// Seed a default admin user
async function seedAdmin() {
  const User = require('./models/User');
  const existingAdmin = await User.findOne({ username: 'admin' });
  if (!existingAdmin) {
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('admin123', salt);
    await User.create({
      username: 'admin',
      email: 'admin@honeypot.com',
      password: hashedPassword,
      role: 'admin'
    });
    console.log('Default admin account created (admin / admin123)');
  } else {
    console.log('Admin account already exists');
  }
}

// Routes
app.use('/api', require('./routes/auth')(io));
app.use('/api', require('./routes/chat'));
app.use('/api', require('./routes/honeypot')(io));
app.use('/api', require('./routes/ports'));

// Default Route - goes to login
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/login.html'));
});

// Protect admin page — block direct access without admin token
app.get('/admin.html', (req, res) => {
  // Let the static middleware serve the file (the actual protection is done client-side via JWT role check)
  res.sendFile(path.join(__dirname, '../public/admin.html'));
});

// Setup Socket.IO
require('./socket/index')(io);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
