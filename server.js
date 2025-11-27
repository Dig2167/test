const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Store active users and conversations
const users = new Map();
const conversations = new Map();
const userSessions = new Map(); // Для хранения сессий пользователей

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log('Новый пользователь подключился:', socket.id);

  // User registration
  socket.on('register', (userData) => {
    const user = {
      id: socket.id,
      name: userData.name,
      avatar: userData.avatar || `https://api.dicebear.com/6.x/initials/svg?seed=${userData.name}`,
      status: 'online',
      lastSeen: new Date()
    };

    users.set(socket.id, user);
    userSessions.set(userData.name, socket.id); // Сохраняем сессию по имени
    
    // Send updated user list to all clients
    io.emit('usersUpdate', Array.from(users.values()));
    
    // Send user info back to the connected user
    socket.emit('registrationSuccess', user);
    
    // Join general room
    socket.join('general');
    
    console.log(`Пользователь ${userData.name} зарегистрирован`);
  });

  // Reconnection for existing users
  socket.on('reconnectUser', (userName) => {
    const sessionId = userSessions.get(userName);
    if (sessionId) {
      // Пользователь уже существует, обновляем его данные
      const user = users.get(sessionId);
      if (user) {
        user.id = socket.id;
        user.status = 'online';
        user.lastSeen = new Date();
        
        // Обновляем карту пользователей
        users.delete(sessionId);
        users.set(socket.id, user);
        
        // Обновляем карту сессий
        userSessions.set(userName, socket.id);
        
        // Присоединяемся к комнатам
        socket.join('general');
        
        // Отправляем информацию о восстановлении сессии
        socket.emit('registrationSuccess', user);
        io.emit('usersUpdate', Array.from(users.values()));
        
        console.log(`Пользователь ${userName} восстановил сессию`);
      }
    } else {
      socket.emit('sessionNotFound', { name: userName });
    }
  });

  // Join conversation
  socket.on('joinConversation', (conversationId) => {
    socket.join(conversationId);
    console.log(`Пользователь ${socket.id} присоединился к беседе ${conversationId}`);
  });

  // Send message
  socket.on('sendMessage', (messageData) => {
    console.log('Получено сообщение:', messageData);
    
    const message = {
      id: uuidv4(),
      conversationId: messageData.conversationId,
      senderId: socket.id,
      senderName: users.get(socket.id)?.name || 'Unknown',
      content: messageData.content,
      timestamp: new Date(),
      type: messageData.type || 'text'
    };

    console.log('Создано сообщение:', message);

    // Store message in conversation
    if (!conversations.has(messageData.conversationId)) {
      conversations.set(messageData.conversationId, []);
    }
    conversations.get(messageData.conversationId).push(message);
    
    console.log('Сообщения в беседе:', conversations.get(messageData.conversationId));

    // Broadcast message to conversation participants
    io.to(messageData.conversationId).emit('newMessage', message);
    
    console.log(`Сообщение от ${message.senderName}: ${message.content}`);
  });

  // Typing indicator
  socket.on('typing', (data) => {
    socket.to(data.conversationId).emit('userTyping', {
      userId: socket.id,
      userName: users.get(socket.id)?.name,
      conversationId: data.conversationId
    });
  });

  // Stop typing
  socket.on('stopTyping', (data) => {
    socket.to(data.conversationId).emit('userStopTyping', {
      userId: socket.id,
      conversationId: data.conversationId
    });
  });

  // Disconnect handling
  socket.on('disconnect', () => {
    const user = users.get(socket.id);
    if (user) {
      user.status = 'offline';
      user.lastSeen = new Date();
      console.log(`Пользователь ${user.name} отключился`);
      
      // Update user list
      io.emit('usersUpdate', Array.from(users.values()));
      
      // Clear session from userSessions map
      userSessions.delete(user.name);
    }
  });

  // Call handling
  socket.on('callRequest', (data) => {
    console.log(`Запрос на звонок от ${data.caller} в комнату ${data.conversationId}`);
    socket.to(data.conversationId).emit('callRequest', {
      type: data.type,
      conversationId: data.conversationId,
      caller: data.caller,
      callerId: socket.id
    });
  });

  socket.on('callOffer', (data) => {
    console.log(`Предложение звонка в комнату ${data.conversationId}`);
    socket.to(data.conversationId).emit('callOffer', {
      offer: data.offer,
      conversationId: data.conversationId,
      callerId: socket.id
    });
  });

  socket.on('callAnswer', (data) => {
    console.log(`Ответ на звонок в комнату ${data.conversationId}`);
    socket.to(data.conversationId).emit('callAnswer', {
      answer: data.answer,
      conversationId: data.conversationId
    });
  });

  socket.on('iceCandidate', (data) => {
    console.log(`ICE кандидат для комнаты ${data.conversationId}`);
    socket.to(data.conversationId).emit('iceCandidate', {
      candidate: data.candidate,
      conversationId: data.conversationId
    });
  });

  socket.on('callEnded', (data) => {
    console.log(`Звонок завершен в комнате ${data.conversationId}`);
    socket.to(data.conversationId).emit('callEnded', {
      conversationId: data.conversationId
    });
  });
});

// API routes
app.get('/api/conversations', (req, res) => {
  const userConversations = Array.from(conversations.keys()).map(id => ({
    id,
    name: `Беседа ${id.substring(0, 6)}`,
    type: 'group'
  }));
  res.json(userConversations);
});

app.get('/api/messages/:conversationId', (req, res) => {
  const { conversationId } = req.params;
  const messages = conversations.get(conversationId) || [];
  res.json(messages);
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
  console.log(`Перейдите по адресу: http://localhost:${PORT}`);
});

module.exports = server;
