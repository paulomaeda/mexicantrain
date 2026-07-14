const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { GameRoom } = require('./gameEngine');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

/** @type {Map<string, GameRoom>} */
const rooms = new Map();
// socket.id -> { code, playerId }
const socketMeta = new Map();

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function broadcastRoom(room) {
  for (const [sid, meta] of socketMeta.entries()) {
    if (meta.code !== room.code) continue;
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit('state', room.getStateFor(meta.playerId));
  }
}

function roomSummary(room) {
  return {
    code: room.code,
    status: room.status,
    players: room.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected })),
    hostId: room.hostId,
  };
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name, playerId }, cb) => {
    let code = randomCode();
    while (rooms.has(code)) code = randomCode();
    const room = new GameRoom(code);
    rooms.set(code, room);
    const pid = playerId || socket.id;
    room.addPlayer(pid, name);
    socketMeta.set(socket.id, { code, playerId: pid });
    socket.join(code);
    cb && cb({ ok: true, code, playerId: pid });
    broadcastRoom(room);
  });

  socket.on('joinRoom', ({ code, name, playerId }, cb) => {
    code = (code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb && cb({ ok: false, error: 'Sala não encontrada.' });
    if (room.status !== 'lobby' && !room.players.find((p) => p.id === playerId)) {
      return cb && cb({ ok: false, error: 'Partida já em andamento — não é possível entrar como novo jogador.' });
    }
    if (room.status === 'lobby' && room.players.length >= 8 && !room.players.find((p) => p.id === playerId)) {
      return cb && cb({ ok: false, error: 'Sala cheia (máximo de 8 jogadores).' });
    }
    const pid = playerId || socket.id;
    room.addPlayer(pid, name);
    socketMeta.set(socket.id, { code, playerId: pid });
    socket.join(code);
    cb && cb({ ok: true, code, playerId: pid });
    broadcastRoom(room);
  });

  socket.on('startGame', () => {
    withRoom(socket, (room) => {
      room.startGame();
      broadcastRoom(room);
    });
  });

  socket.on('playTile', ({ trainKey, tileId }) => {
    withRoom(socket, (room, playerId) => {
      room.playTile(playerId, trainKey, tileId);
      broadcastRoom(room);
    });
  });

  socket.on('drawTile', () => {
    withRoom(socket, (room, playerId) => {
      room.drawTile(playerId);
      broadcastRoom(room);
    });
  });

  socket.on('passTurn', () => {
    withRoom(socket, (room, playerId) => {
      room.passTurn(playerId);
      broadcastRoom(room);
    });
  });

  socket.on('nextRound', () => {
    withRoom(socket, (room) => {
      room.nextRound();
      broadcastRoom(room);
    });
  });

  socket.on('disconnect', () => {
    const meta = socketMeta.get(socket.id);
    if (meta) {
      const room = rooms.get(meta.code);
      if (room) {
        room.markDisconnected(meta.playerId);
        broadcastRoom(room);
      }
      socketMeta.delete(socket.id);
    }
  });

  function withRoom(sock, fn) {
    const meta = socketMeta.get(sock.id);
    if (!meta) {
      sock.emit('errorMsg', 'Você não está em nenhuma sala.');
      return;
    }
    const room = rooms.get(meta.code);
    if (!room) {
      sock.emit('errorMsg', 'Sala não existe mais.');
      return;
    }
    try {
      fn(room, meta.playerId);
    } catch (err) {
      sock.emit('errorMsg', err.message);
    }
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Mexican Train server rodando na porta ${PORT}`));
