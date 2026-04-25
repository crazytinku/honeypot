const Message = require('../models/Message');

module.exports = (io) => {
  let onlineUsers = {}; // Map of userId to socketId

  io.on('connection', (socket) => {
    console.log('New user connected:', socket.id);

    // Join specialized rooms based on role if provided
    socket.on('joinAdmin', () => {
      socket.join('admins');
      console.log(`Socket ${socket.id} joined admins room`);
    });

    // When user authenticates/connects their socket
    socket.on('addUser', (userId) => {
      onlineUsers[userId] = socket.id;
      io.emit('onlineUsers', Object.keys(onlineUsers));
    });

    // Handle sending a private message
    socket.on('sendMessage', async ({ senderId, receiverId, message, senderName }) => {
      try {
        // Save to DB
        const newMessage = new Message({
          senderId,
          receiverId,
          message
        });
        await newMessage.save();

        const receiverSocketId = onlineUsers[receiverId];

        // If the receiver is online, emit to their socket
        if (receiverSocketId) {
          io.to(receiverSocketId).emit('receiveMessage', {
            senderId,
            receiverId,
            message,
            senderName,
            timestamp: newMessage.timestamp
          });
        }

        // Notify admins of all chat activity
        io.to('admins').emit('notification', {
          id: Date.now() + Math.random(),
          type: 'chat',
          title: `New Message from ${senderName || 'User'}`,
          message: message.substring(0, 50) + (message.length > 50 ? '...' : ''),
          time: new Date().toISOString()
        });
      } catch (err) {
        console.error('Error sending message:', err.message);
      }
    });

    // Handle typing indicator
    socket.on('typing', ({ senderId, receiverId }) => {
      const receiverSocketId = onlineUsers[receiverId];
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('userTyping', { senderId });
      }
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      console.log('User disconnected:', socket.id);
      for (let userId in onlineUsers) {
        if (onlineUsers[userId] === socket.id) {
          delete onlineUsers[userId];
          break;
        }
      }
      io.emit('onlineUsers', Object.keys(onlineUsers));
    });
  });

  // Export a way to send system notices to all users (everyone)
  io.broadcastSystemNotice = (notice) => {
    io.emit('notification', {
      id: Date.now() + Math.random(),
      ...notice,
      time: new Date().toISOString()
    });
  };

  // Export a way to send system notices from other parts of the app (admins only)
  io.sendSystemNotice = (notice) => {
    // notice: { type, title, message, severity }
    io.to('admins').emit('notification', {
      id: Date.now() + Math.random(),
      ...notice,
      time: new Date().toISOString()
    });
  };
};


