const Message = require('../models/Message');

module.exports = (io) => {
  let onlineUsers = {}; // Map of userId to socketId

  io.on('connection', (socket) => {
    console.log('New user connected:', socket.id);

    // When user authenticates/connects their socket
    socket.on('addUser', (userId) => {
      onlineUsers[userId] = socket.id;
      // Broadcast updated user list status if needed
      io.emit('onlineUsers', Object.keys(onlineUsers));
    });

    // Handle sending a private message
    socket.on('sendMessage', async ({ senderId, receiverId, message }) => {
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
            timestamp: newMessage.timestamp
          });
        }
      } catch (err) {
        console.error('Error sending message:', err.message);
      }
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      console.log('User disconnected:', socket.id);
      // Find and remove disconnected user
      for (let userId in onlineUsers) {
        if (onlineUsers[userId] === socket.id) {
          delete onlineUsers[userId];
          break;
        }
      }
      io.emit('onlineUsers', Object.keys(onlineUsers));
    });
  });
};
