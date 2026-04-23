const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Message = require('../models/Message');

// Get all users (excluding password)
router.get('/users', async (req, res) => {
  try {
    const users = await User.find().select('-password');
    res.json(users);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// Get messages for a specific user (either sent or received by that user and me)
// The frontend will pass the other user's ID
// But wait, the API requires `/messages/:userId`. Let's handle generic returning messages where we are either sender or receiver.
// Usually you'd require authentication to know who 'me' is, but we'll accept `myId` as query param for simplicity.
router.get('/messages/:otherUserId', async (req, res) => {
  try {
    const { myId } = req.query; // Assuming frontend passes ?myId=xxx
    const otherUserId = req.params.otherUserId;

    if (!myId || !otherUserId) {
      return res.status(400).json({ msg: 'Missing user credentials' });
    }

    const messages = await Message.find({
      $or: [
        { senderId: myId, receiverId: otherUserId },
        { senderId: otherUserId, receiverId: myId }
      ]
    }).sort({ timestamp: 1 });

    res.json(messages);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

module.exports = router;
