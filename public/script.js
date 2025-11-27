// Глобальные переменные
let socket;
let currentUser = null;
let currentConversation = null;
let typingTimer = null;
let users = [];
let reconnectAttempts = 0;
const maxReconnectAttempts = 5;

// DOM элементы
const loginScreen = document.getElementById('loginScreen');
const mainApp = document.getElementById('mainApp');
const loginForm = document.getElementById('loginForm');
const userNameInput = document.getElementById('userName');
const logoutBtn = document.getElementById('logoutBtn');
const contactsList = document.getElementById('contactsList');
const messagesContainer = document.getElementById('messagesContainer');
const messageInput = document.getElementById('messageInput');
const messageText = document.getElementById('messageText');
    const sendBtn = document.getElementById('sendBtn');
    const callBtn = document.getElementById('callBtn');
    const audioCallBtn = document.getElementById('audioCallBtn');
    const chatHeader = document.getElementById('chatHeader');
    const typingIndicator = document.getElementById('typingIndicator');
    const typingText = document.getElementById('typingText');
    const searchContacts = document.getElementById('searchContacts');
    const modal = document.getElementById('modal');
    const modalBody = document.getElementById('modalBody');
    const modalClose = document.querySelector('.modal-close');

// Инициализация приложения
document.addEventListener('DOMContentLoaded', function() {
    initializeEventListeners();
    connectSocket();
});

// Инициализация обработчиков событий
function initializeEventListeners() {
    // Форма входа
    loginForm.addEventListener('submit', handleLogin);
    
    // Выход из системы
    logoutBtn.addEventListener('click', handleLogout);
    
    // Отправка сообщения
    sendBtn.addEventListener('click', sendMessage);
    messageText.addEventListener('keypress', handleKeyPress);
    messageText.addEventListener('input', handleTyping);
    messageText.addEventListener('blur', stopTyping);
    
    // Звонки
    callBtn.addEventListener('click', initiateVideoCall);
    audioCallBtn.addEventListener('click', initiateAudioCall);
    
    // Поиск контактов
    searchContacts.addEventListener('input', filterContacts);
    
    // Модальное окно
    modalClose.addEventListener('click', closeModal);
    window.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
}

// Подключение к WebSocket
function connectSocket() {
    socket = io();
    
    socket.on('connect', () => {
        console.log('Подключено к серверу');
        reconnectAttempts = 0;
        
        // Проверяем сохраненное имя пользователя
        const savedUserName = localStorage.getItem('userName');
        if (savedUserName) {
            console.log('Попытка восстановить сессию для:', savedUserName);
            socket.emit('reconnectUser', savedUserName);
        }
    });
    
    socket.on('disconnect', () => {
        console.log('Отключено от сервера');
        if (reconnectAttempts < maxReconnectAttempts) {
            reconnectAttempts++;
            setTimeout(() => {
                console.log(`Попытка переподключения ${reconnectAttempts}/${maxReconnectAttempts}`);
                connectSocket();
            }, 2000);
        } else {
            showModal('Соединение с сервером потеряно. Пожалуйста, перезагрузите страницу.');
        }
    });
    
    // Call events
    socket.on('callRequest', (data) => {
        console.log('Запрос на звонок:', data);
        if (data.callerId !== socket.id) {
            showCallRequestModal(data);
        }
    });
    
    socket.on('callOffer', (data) => {
        console.log('Получено предложение звонка:', data);
        if (peerConnection) {
            peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer))
            .then(() => {
                // Создаем ответ
                return peerConnection.createAnswer();
            })
            .then(answer => peerConnection.setLocalDescription(answer))
            .then(() => {
                socket.emit('callAnswer', {
                    answer: peerConnection.localDescription,
                    conversationId: currentConversation
                });
            })
            .catch(error => {
                console.error('Ошибка обработки предложения:', error);
            });
        }
    });
    
    socket.on('callAnswer', (data) => {
        console.log('Получен ответ на звонок:', data);
        if (peerConnection) {
            peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer))
            .catch(error => {
                console.error('Ошибка установки удаленного описания:', error);
            });
        }
    });
    
    socket.on('iceCandidate', (data) => {
        console.log('Получен ICE кандидат:', data);
        if (peerConnection) {
            peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate))
            .catch(error => {
                console.error('Ошибка добавления ICE кандидата:', error);
            });
        }
    });
    
    socket.on('callEnded', (data) => {
        console.log('Звонок завершен:', data);
        endCall();
        showModal('Звонок завершен');
    });
    
    socket.on('usersUpdate', (updatedUsers) => {
        users = updatedUsers;
        updateUserList();
    });
    
    socket.on('registrationSuccess', (user) => {
        currentUser = user;
        // Сохраняем имя пользователя
        localStorage.setItem('userName', user.name);
        showMainApp();
    });
    
    socket.on('newMessage', (message) => {
        addMessage(message);
        scrollToBottom();
    });
    
    socket.on('userTyping', (data) => {
        if (data.userId !== socket.id && data.conversationId === currentConversation) {
            showTypingIndicator(data.userName);
        }
    });
    
    socket.on('userStopTyping', (data) => {
        if (data.conversationId === currentConversation) {
            hideTypingIndicator();
        }
    });
    
    socket.on('sessionNotFound', (data) => {
        console.log('Сессия не найдена, требуется повторная регистрация');
        localStorage.removeItem('userName');
        showLoginScreen();
    });
}

// Обработка входа
function handleLogin(e) {
    e.preventDefault();
    const name = userNameInput.value.trim();
    
    if (name) {
        socket.emit('register', { name });
    }
}

// Показать основное приложение
function showMainApp() {
    loginScreen.classList.remove('active');
    mainApp.classList.add('active');
    
    // Установка данных текущего пользователя
    document.getElementById('currentUserName').textContent = currentUser.name;
    const avatar = document.getElementById('currentUserAvatar');
    if (currentUser.avatar) {
        avatar.innerHTML = `<img src="${currentUser.avatar}" alt="Avatar">`;
    } else {
        avatar.innerHTML = `<i class="fas fa-user"></i>`;
    }
    
    // Показать приветственное сообщение
    messagesContainer.innerHTML = `
        <div class="welcome-message">
            <i class="fas fa-comments"></i>
            <h3>Добро пожаловать в Web Messenger!</h3>
            <p>Выберите контакт из списка слева, чтобы начать разговор</p>
        </div>
    `;
    
    // Скрыть поле ввода сообщения до выбора контакта
    messageInput.style.display = 'none';
    
    // Показать заголовок общего чата
    const chatInfo = chatHeader.querySelector('.chat-info');
    chatInfo.innerHTML = `
        <h3>Общий чат</h3>
        <p>Общайтесь со всеми пользователями</p>
    `;
    
    // Присоединиться к общему чату
    currentConversation = 'general';
    loadMessageHistory('general');
}

// Обновление списка пользователей
function updateUserList() {
    contactsList.innerHTML = '';
    
    const onlineUsers = users.filter(user => user.status === 'online' && user.id !== socket.id);
    
    onlineUsers.forEach(user => {
        const contactElement = createContactElement(user);
        contactsList.appendChild(contactElement);
    });
    
    if (onlineUsers.length === 0) {
        contactsList.innerHTML = '<div class="no-contacts">Нет доступных пользователей</div>';
    }
}

// Создание элемента контакта
function createContactElement(user) {
    const contact = document.createElement('div');
    contact.className = 'contact-item';
    contact.dataset.userId = user.id;
    
    const avatarHtml = user.avatar 
        ? `<img src="${user.avatar}" alt="Avatar">`
        : `<i class="fas fa-user"></i>`;
    
    contact.innerHTML = `
        <div class="contact-avatar">${avatarHtml}</div>
        <div class="contact-info">
            <div class="contact-name">${escapeHtml(user.name)}</div>
            <div class="contact-status">${user.status === 'online' ? 'В сети' : 'Не в сети'}</div>
        </div>
    `;
    
    contact.addEventListener('click', () => selectContact(user, contact));
    
    return contact;
}

// Выбор контакта
function selectContact(user, element) {
    // Удаление активного класса со всех элементов
    document.querySelectorAll('.contact-item').forEach(item => {
        item.classList.remove('active');
    });
    
    // Добавление активного класса выбранному элементу
    element.classList.add('active');
    
    // Обновление заголовка чата
    const chatInfo = chatHeader.querySelector('.chat-info');
    chatInfo.innerHTML = `
        <h3>${escapeHtml(user.name)}</h3>
        <p>${user.status === 'online' ? 'В сети' : 'Не в сети'}</p>
    `;
    
    // Показать поле ввода сообщения
    messageInput.style.display = 'block';
    
    // Очистка предыдущих сообщений
    messagesContainer.innerHTML = '';
    
    // Загрузка сообщений для этой комнаты
    currentConversation = `room_${user.id}`;
    socket.emit('joinConversation', currentConversation);
    
    // Загрузка истории сообщений
    loadMessageHistory(currentConversation);
}

// Загрузка истории сообщений
function loadMessageHistory(conversationId) {
    fetch(`/api/messages/${conversationId}`)
        .then(response => response.json())
        .then(messages => {
            messages.forEach(message => {
                addMessage(message);
            });
            scrollToBottom();
        })
        .catch(error => {
            console.error('Ошибка загрузки истории сообщений:', error);
        });
}

// Отправка сообщения
function sendMessage() {
    const content = messageText.value.trim();
    
    if (content && currentConversation) {
        console.log('Отправка сообщения:', { conversationId: currentConversation, content });
        
        const messageData = {
            conversationId: currentConversation,
            content: content
        };
        
        socket.emit('sendMessage', messageData);
        messageText.value = '';
        stopTyping();
    }
}

// Обработка нажатия клавиш
function handleKeyPress(e) {
    if (e.key === 'Enter') {
        sendMessage();
    }
}

// Обработка ввода текста (индикатор набора)
function handleTyping() {
    if (currentConversation) {
        socket.emit('typing', { conversationId: currentConversation });
        
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
            stopTyping();
        }, 3000);
    }
}

// Окончание ввода текста
function stopTyping() {
    if (currentConversation) {
        socket.emit('stopTyping', { conversationId: currentConversation });
    }
}

// Показать индикатор набора текста
function showTypingIndicator(userName) {
    typingText.textContent = `${userName} печатает...`;
    typingIndicator.style.display = 'flex';
}

// Скрыть индикатор набора текста
function hideTypingIndicator() {
    typingIndicator.style.display = 'none';
}

// Добавление сообщения в чат
function addMessage(message) {
    const isOwnMessage = message.senderId === socket.id;
    const messageElement = document.createElement('div');
    messageElement.className = `message ${isOwnMessage ? 'own' : 'other'}`;
    
    const time = formatTime(message.timestamp);
    const avatarHtml = message.senderId === socket.id ? '' : 
        `<div class="avatar">${message.senderName.charAt(0).toUpperCase()}</div>`;
    
    messageElement.innerHTML = `
        <div class="message-header">
            ${avatarHtml}
            <span class="message-time">${time}</span>
        </div>
        <div class="message-content">${escapeHtml(message.content)}</div>
    `;
    
    messagesContainer.appendChild(messageElement);
    scrollToBottom();
}

// Прокрутка к последнему сообщению
function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Фильтрация контактов
function filterContacts() {
    const searchTerm = searchContacts.value.toLowerCase();
    const contactItems = document.querySelectorAll('.contact-item');
    
    contactItems.forEach(item => {
        const name = item.querySelector('.contact-name').textContent.toLowerCase();
        if (name.includes(searchTerm)) {
            item.style.display = 'flex';
        } else {
            item.style.display = 'none';
        }
    });
}

// Обработка выхода
function handleLogout() {
    if (socket) {
        socket.disconnect();
    }
    // Очищаем сохраненное имя пользователя
    localStorage.removeItem('userName');
    currentUser = null;
    currentConversation = null;
    showLoginScreen();
}

// Показать экран входа
function showLoginScreen() {
    mainApp.classList.remove('active');
    loginScreen.classList.add('active');
    userNameInput.value = '';
    currentUser = null;
    currentConversation = null;
}

// Отображение модального окна
function showModal(message) {
    modalBody.innerHTML = message;
    modal.style.display = 'flex';
}

// Закрытие модального окна
function closeModal() {
    modal.style.display = 'none';
}

// Форматирование времени
function formatTime(timestamp) {
    const date = new Date(timestamp);
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
}

// Экранирование HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Обработка ошибок
window.addEventListener('error', function(e) {
    console.error('Ошибка приложения:', e.error);
    showModal('Произошла ошибка. Пожалуйста, перезагрузите страницу.');
});

// Функции для звонков
let localStream = null;
let remoteStream = null;
let currentCall = null;
let peerConnection = null;

const configuration = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// Инициация видео звонка
function initiateVideoCall() {
    if (!currentConversation || currentConversation === 'general') {
        showModal('Выберите контакт для звонка');
        return;
    }
    
    startCall('video');
}

// Инициация аудио звонка
function initiateAudioCall() {
    if (!currentConversation || currentConversation === 'general') {
        showModal('Выберите контакт для звонка');
        return;
    }
    
    startCall('audio');
}

// Начать звонок
function startCall(type) {
    navigator.mediaDevices.getUserMedia({ 
        video: type === 'video', 
        audio: true 
    })
    .then(stream => {
        localStream = stream;
        createCallModal(type);
        setupPeerConnection();
        
        // Отправляем запрос на звонок
        socket.emit('callRequest', {
            type: type,
            conversationId: currentConversation,
            caller: currentUser.name
        });
    })
    .catch(error => {
        console.error('Ошибка доступа к камере/микрофону:', error);
        showModal('Невозможно получить доступ к камере или микрофону');
    });
}

// Создание модального окна звонка
function createCallModal(type) {
    const modal = document.createElement('div');
    modal.className = 'call-modal';
    modal.id = 'callModal';
    
    modal.innerHTML = `
        <div class="call-modal-content">
            <h3>${type === 'video' ? 'Видеозвонок' : 'Аудиозвонок'}</h3>
            <div class="call-video">
                <video id="localVideo" autoplay muted></video>
                <video id="remoteVideo" autoplay></video>
            </div>
            <div class="call-controls">
                <button id="endCallBtn" class="btn-icon end-call">
                    <i class="fas fa-phone-slash"></i>
                </button>
                <button id="muteBtn" class="btn-icon mute">
                    <i class="fas fa-microphone"></i>
                </button>
                ${type === 'video' ? `
                <button id="videoToggleBtn" class="btn-icon">
                    <i class="fas fa-video"></i>
                </button>
                ` : ''}
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    // Показываем локальное видео
    const localVideo = document.getElementById('localVideo');
    localVideo.srcObject = localStream;
    
    // Обработчики кнопок
    document.getElementById('endCallBtn').addEventListener('click', endCall);
    document.getElementById('muteBtn').addEventListener('click', toggleMute);
    
    if (type === 'video') {
        document.getElementById('videoToggleBtn').addEventListener('click', toggleVideo);
    }
}

// Показать модальное окно входящего звонка
function showCallRequestModal(data) {
    const modal = document.createElement('div');
    modal.className = 'call-modal';
    modal.id = 'callRequestModal';
    
    modal.innerHTML = `
        <div class="call-modal-content">
            <h3>Входящий ${data.type === 'video' ? 'видеозвонок' : 'аудиозвонок'}</h3>
            <p>${data.caller} хочет начать ${data.type === 'video' ? 'видеозвонок' : 'аудиозвонок'}</p>
            <div class="call-controls">
                <button id="acceptCallBtn" class="btn-icon" style="background: #4CAF50 !important; color: white;">
                    <i class="fas fa-phone"></i>
                </button>
                <button id="rejectCallBtn" class="btn-icon end-call">
                    <i class="fas fa-phone-slash"></i>
                </button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    // Обработчики кнопок
    document.getElementById('acceptCallBtn').addEventListener('click', () => {
        acceptCall(data);
        modal.remove();
    });
    
    document.getElementById('rejectCallBtn').addEventListener('click', () => {
        rejectCall(data);
        modal.remove();
    });
}

// Принять звонок
function acceptCall(data) {
    navigator.mediaDevices.getUserMedia({ 
        video: data.type === 'video', 
        audio: true 
    })
    .then(stream => {
        localStream = stream;
        createCallModal(data.type);
        setupPeerConnection();
        
        // Отправляем ответ
        socket.emit('callAnswer', {
            conversationId: data.conversationId
        });
    })
    .catch(error => {
        console.error('Ошибка доступа к камере/микрофону:', error);
        showModal('Невозможно получить доступ к камере или микрофону');
        
        // Отклоняем звонок
        socket.emit('callEnded', {
            conversationId: data.conversationId
        });
    });
}

// Отклонить звонок
function rejectCall(data) {
    socket.emit('callEnded', {
        conversationId: data.conversationId
    });
    showModal('Звонок отклонен');
}

// Завершить звонок
function endCall() {
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }
    
    if (remoteStream) {
        remoteStream.getTracks().forEach(track => track.stop());
        remoteStream = null;
    }
    
    const modal = document.getElementById('callModal');
    if (modal) {
        modal.remove();
    }
    
    // Уведомляем собеседника о завершении звонка
    socket.emit('callEnded', {
        conversationId: currentConversation
    });
}

// Переключение микрофона
function toggleMute() {
    if (localStream) {
        const audioTrack = localStream.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            const btn = document.getElementById('muteBtn');
            if (btn) {
                const icon = btn.querySelector('i');
                if (icon) {
                    icon.className = audioTrack.enabled ? 'fas fa-microphone' : 'fas fa-microphone-slash';
                }
            }
        }
    }
}

// Переключение видео
function toggleVideo() {
    if (localStream) {
        const videoTrack = localStream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.enabled = !videoTrack.enabled;
            const btn = document.getElementById('videoToggleBtn');
            if (btn) {
                const icon = btn.querySelector('i');
                if (icon) {
                    icon.className = videoTrack.enabled ? 'fas fa-video' : 'fas fa-video-slash';
                }
            }
        }
    }
}

// Настройка WebRTC соединения
function setupPeerConnection() {
    peerConnection = new RTCPeerConnection(configuration);
    
    // Добавляем локальные треки
    localStream.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStream);
    });
    
    // Обработка удаленных треков
    peerConnection.ontrack = (event) => {
        remoteStream = event.streams[0];
        const remoteVideo = document.getElementById('remoteVideo');
        if (remoteVideo) {
            remoteVideo.srcObject = remoteStream;
        }
    };
    
    // Обработка ICE кандидатов
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('iceCandidate', {
                candidate: event.candidate,
                conversationId: currentConversation
            });
        }
    };
    
    // Создание предложения
    peerConnection.createOffer()
    .then(offer => peerConnection.setLocalDescription(offer))
    .then(() => {
        socket.emit('callOffer', {
            offer: peerConnection.localDescription,
            conversationId: currentConversation
        });
    })
    .catch(error => {
        console.error('Ошибка создания предложения:', error);
    });
}

// Обработка ошибок
socket?.on?.('disconnect', () => {
    showModal('Соединение с сервером потеряно. Пожалуйста, перезагрузите страницу.');
});
