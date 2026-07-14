// gameEngine.js
// Motor de regras do Dominó Mexicano (Mexican Train) — 100% server-side.
// O cliente nunca decide o que é uma jogada válida: ele só envia intenções
// (playTile / drawTile / passTurn) e o servidor aceita ou rejeita.

const MAX_PIP = 12;

function buildTileSet(n = MAX_PIP) {
  const tiles = [];
  for (let a = 0; a <= n; a++) {
    for (let b = a; b <= n; b++) {
      tiles.push({ id: `${a}_${b}`, a, b });
    }
  }
  return tiles;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function tilesPerPlayerFor(count) {
  if (count <= 4) return 15;
  if (count <= 6) return 12;
  return 10; // 7-8 jogadores
}

function pipValue(tile) {
  if (tile.a === 0 && tile.b === 0) return 50; // Duplo Branco vale 50
  return tile.a + tile.b;
}

class GameRoom {
  constructor(code) {
    this.code = code;
    this.players = []; // { id, name, connected, socketId }
    this.hostId = null;
    this.status = 'lobby'; // lobby | playing | roundEnd | gameEnd
    this.round = MAX_PIP; // valor do "engine" da rodada atual (12 -> 0)
    this.starterIndex = 0;
    this.log = [];
  }

  pushLog(msg) {
    this.log.push({ msg, t: Date.now() });
    if (this.log.length > 60) this.log.shift();
  }

  addPlayer(id, name) {
    let p = this.players.find((pl) => pl.id === id);
    if (p) {
      p.connected = true;
      p.name = name || p.name;
      return p;
    }
    p = { id, name: name || 'Jogador', connected: true, hand: [] };
    this.players.push(p);
    if (!this.hostId) this.hostId = id;
    return p;
  }

  markDisconnected(id) {
    const p = this.players.find((pl) => pl.id === id);
    if (p) p.connected = false;
  }

  connectedPlayers() {
    return this.players.filter((p) => p.connected);
  }

  canStart() {
    return this.status === 'lobby' && this.players.length >= 2 && this.players.length <= 8;
  }

  startGame() {
    if (!this.canStart()) throw new Error('Não é possível iniciar: são necessários 2 a 8 jogadores.');
    this.round = MAX_PIP;
    this.scores = {};
    this.players.forEach((p) => (this.scores[p.id] = 0));
    this.starterIndex = 0;
    this.startRound();
  }

  startRound() {
    const n = this.round;
    const perPlayer = tilesPerPlayerFor(this.players.length);
    const deck = shuffle(buildTileSet(MAX_PIP));

    this.players.forEach((p) => (p.hand = []));
    let cursor = 0;
    for (const p of this.players) {
      p.hand = deck.slice(cursor, cursor + perPlayer);
      cursor += perPlayer;
    }
    this.boneyard = deck.slice(cursor);

    // Encontra o "Engine" (duplo n-n)
    const engineId = `${n}_${n}`;
    let ownerIndex = -1;
    for (let i = 0; i < this.players.length; i++) {
      const idx = this.players[i].hand.findIndex((t) => t.id === engineId);
      if (idx !== -1) {
        this.players[i].hand.splice(idx, 1);
        ownerIndex = i;
        break;
      }
    }
    if (ownerIndex === -1) {
      const idx = this.boneyard.findIndex((t) => t.id === engineId);
      if (idx !== -1) this.boneyard.splice(idx, 1);
      // ninguém tinha o engine: usa o rotacionador de "starter" da rodada
      ownerIndex = this.starterIndex % this.players.length;
    }

    this.trains = {};
    for (const p of this.players) {
      this.trains[p.id] = { tiles: [], public: false };
    }
    this.trains.mexican = { tiles: [] };

    this.engineValue = n;
    this.currentPlayerIndex = ownerIndex;
    this.doubleDemand = null;
    this.drawnThisTurn = false;
    this.consecutivePasses = 0;
    this.status = 'playing';
    this.roundResult = null;
    this.pushLog(`Rodada iniciada — Engine ${n}-${n}.`);
  }

  currentPlayer() {
    return this.players[this.currentPlayerIndex];
  }

  openEndOf(trainKey) {
    const train = this.trains[trainKey];
    if (!train) return null;
    if (train.tiles.length === 0) return this.engineValue;
    return train.tiles[train.tiles.length - 1].openEnd;
  }

  // Quais trainKeys um jogador pode jogar agora (antes de checar peças na mão)
  allowedTrainKeys(playerId) {
    if (this.doubleDemand) return [this.doubleDemand.location];
    const keys = [playerId, 'mexican'];
    for (const p of this.players) {
      if (p.id !== playerId && this.trains[p.id] && this.trains[p.id].public) {
        keys.push(p.id);
      }
    }
    return keys;
  }

  getValidMoves(playerId) {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return [];
    const moves = [];
    for (const trainKey of this.allowedTrainKeys(playerId)) {
      const openEnd = this.openEndOf(trainKey);
      for (const tile of player.hand) {
        if (tile.a === openEnd || tile.b === openEnd) {
          moves.push({ trainKey, tileId: tile.id });
        }
      }
    }
    return moves;
  }

  assertTurn(playerId) {
    if (this.status !== 'playing') throw new Error('A partida não está em andamento.');
    if (this.currentPlayer().id !== playerId) throw new Error('Não é a sua vez.');
  }

  playTile(playerId, trainKey, tileId) {
    this.assertTurn(playerId);
    const player = this.players.find((p) => p.id === playerId);
    const train = this.trains[trainKey];
    if (!train) throw new Error('Trem inválido.');

    const isOwn = trainKey === playerId;
    const isMexican = trainKey === 'mexican';
    const isOtherPublic = !isOwn && !isMexican && this.trains[trainKey] && this.trains[trainKey].public;
    if (!isOwn && !isMexican && !isOtherPublic) {
      throw new Error('Esse trem é privado — você só pode jogar nele se o dono não puder jogar.');
    }
    if (this.doubleDemand && this.doubleDemand.location !== trainKey) {
      throw new Error(`Duplo ${this.doubleDemand.value}-${this.doubleDemand.value} precisa ser satisfeito antes de jogar em outro trem.`);
    }

    const tileIdx = player.hand.findIndex((t) => t.id === tileId);
    if (tileIdx === -1) throw new Error('Peça não está na sua mão.');
    const tile = player.hand[tileIdx];

    const openEnd = this.openEndOf(trainKey);
    let placedOpenEnd;
    if (tile.a === openEnd) placedOpenEnd = tile.b;
    else if (tile.b === openEnd) placedOpenEnd = tile.a;
    else throw new Error('Essa peça não combina com a extremidade livre desse trem.');

    // remove da mão, coloca no trem
    player.hand.splice(tileIdx, 1);
    train.tiles.push({ id: tile.id, matched: openEnd, openEnd: placedOpenEnd });

    if (isOwn && train.public) train.public = false; // marcador removido

    const wasDoubleDemandResolved = !!this.doubleDemand && this.doubleDemand.location === trainKey;
    if (wasDoubleDemandResolved) this.doubleDemand = null;

    this.drawnThisTurn = false;
    this.consecutivePasses = 0;

    const wasDouble = tile.a === tile.b;
    let extraTurn = false;
    if (wasDouble) {
      this.doubleDemand = { value: placedOpenEnd, location: trainKey };
      extraTurn = true;
      this.pushLog(`${player.name} jogou o duplo ${tile.a}-${tile.b} e ganhou jogada extra.`);
    } else {
      this.pushLog(`${player.name} jogou ${tile.a}-${tile.b}.`);
    }

    if (player.hand.length === 0) {
      this.endRound(player.id);
      return { finishedRound: true };
    }

    if (!extraTurn) this.advanceTurn();
    return { finishedRound: false, extraTurn };
  }

  drawTile(playerId) {
    this.assertTurn(playerId);
    if (this.drawnThisTurn) throw new Error('Você já comprou uma peça nesta jogada.');
    if (this.boneyard.length === 0) throw new Error('O monte está vazio.');
    const player = this.players.find((p) => p.id === playerId);
    const tile = this.boneyard.pop();
    player.hand.push(tile);
    this.drawnThisTurn = true;
    this.pushLog(`${player.name} comprou uma peça do monte.`);
    return tile;
  }

  passTurn(playerId) {
    this.assertTurn(playerId);
    const canPass = this.drawnThisTurn || this.boneyard.length === 0;
    if (!canPass) throw new Error('Você precisa tentar comprar uma peça antes de passar.');
    const moves = this.getValidMoves(playerId);
    if (moves.length > 0) throw new Error('Você ainda tem jogadas válidas disponíveis.');

    const player = this.players.find((p) => p.id === playerId);
    if (this.trains[playerId]) {
      this.trains[playerId].public = true;
      this.pushLog(`${player.name} não pode jogar — trem tornou-se público.`);
    }
    this.consecutivePasses++;

    if (this.boneyard.length === 0 && this.consecutivePasses >= this.connectedPlayers().length) {
      this.endRound(null); // bloqueio
      return { blocked: true };
    }
    this.advanceTurn();
    return { blocked: false };
  }

  advanceTurn() {
    const n = this.players.length;
    let next = this.currentPlayerIndex;
    for (let i = 0; i < n; i++) {
      next = (next + 1) % n;
      if (this.players[next].connected) break;
    }
    this.currentPlayerIndex = next;
    this.drawnThisTurn = false;
  }

  endRound(winnerId) {
    const roundScores = {};
    for (const p of this.players) {
      if (p.id === winnerId) {
        roundScores[p.id] = 0;
      } else {
        roundScores[p.id] = p.hand.reduce((sum, t) => sum + pipValue(t), 0);
      }
      this.scores[p.id] = (this.scores[p.id] || 0) + roundScores[p.id];
    }
    this.roundResult = { winnerId, roundScores, engineValue: this.engineValue };
    this.status = this.round > 0 ? 'roundEnd' : 'gameEnd';
    if (winnerId) {
      const p = this.players.find((pl) => pl.id === winnerId);
      this.pushLog(`${p.name} bateu! Fim da rodada.`);
    } else {
      this.pushLog('Bloqueio — ninguém conseguiu jogar. Fim da rodada.');
    }
    if (this.status === 'gameEnd') {
      const winner = Object.entries(this.scores).sort((a, b) => a[1] - b[1])[0];
      const wp = this.players.find((pl) => pl.id === winner[0]);
      this.pushLog(`Fim de jogo! Vencedor: ${wp ? wp.name : '?'} com ${winner[1]} pontos.`);
    }
  }

  nextRound() {
    if (this.status !== 'roundEnd') throw new Error('A rodada ainda não terminou.');
    if (this.round <= 0) throw new Error('Não há mais rodadas.');
    this.round -= 1;
    this.starterIndex = (this.starterIndex + 1) % this.players.length;
    this.startRound();
  }

  // Estado público, filtrado por jogador (esconde as mãos alheias)
  getStateFor(playerId) {
    return {
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      round: this.round,
      engineValue: this.engineValue,
      boneyardCount: this.boneyard ? this.boneyard.length : 0,
      currentPlayerId: this.status === 'playing' ? this.currentPlayer().id : null,
      doubleDemand: this.doubleDemand,
      drawnThisTurn: this.drawnThisTurn,
      scores: this.scores || {},
      roundResult: this.roundResult || null,
      trains: this.trains || null,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        connected: p.connected,
        handCount: p.hand ? p.hand.length : 0,
        isPublicTrain: this.trains && this.trains[p.id] ? this.trains[p.id].public : false,
      })),
      myHand: (() => {
        const me = this.players.find((p) => p.id === playerId);
        return me ? me.hand : [];
      })(),
      myValidMoves: this.status === 'playing' ? this.getValidMoves(playerId) : [],
      log: this.log.slice(-20),
    };
  }
}

module.exports = { GameRoom, buildTileSet, tilesPerPlayerFor, pipValue };
