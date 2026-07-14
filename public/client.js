(() => {
  const socket = io();

  // ---------- Persistência local (reconexão) ----------
  const store = {
    get playerId() { return localStorage.getItem('mt_playerId') || null; },
    set playerId(v) { localStorage.setItem('mt_playerId', v); },
    get name() { return localStorage.getItem('mt_name') || ''; },
    set name(v) { localStorage.setItem('mt_name', v); },
    get code() { return localStorage.getItem('mt_code') || ''; },
    set code(v) { localStorage.setItem('mt_code', v); },
  };

  // ---------- Elementos ----------
  const el = (id) => document.getElementById(id);
  const screenLobby = el('screen-lobby');
  const screenWaiting = el('screen-waiting');
  const screenGame = el('screen-game');
  const modalOverlay = el('modal-overlay');
  const toast = el('toast');

  let myPlayerId = store.playerId;
  let latestState = null;
  let selectedTileId = null;

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.add('hidden'), 3200);
  }

  socket.on('errorMsg', (msg) => showToast(msg));

  function showScreen(name) {
    [screenLobby, screenWaiting, screenGame].forEach((s) => s.classList.add('hidden'));
    ({ lobby: screenLobby, waiting: screenWaiting, game: screenGame })[name].classList.remove('hidden');
  }

  // ---------- Lobby ----------
  el('input-name').value = store.name;
  el('input-code').value = store.code;

  el('btn-create').addEventListener('click', () => {
    const name = el('input-name').value.trim() || 'Jogador';
    store.name = name;
    socket.emit('createRoom', { name, playerId: myPlayerId }, (res) => {
      if (!res.ok) return (el('lobby-error').textContent = res.error || 'Erro ao criar sala.');
      myPlayerId = res.playerId;
      store.playerId = res.playerId;
      store.code = res.code;
    });
  });

  el('btn-join').addEventListener('click', () => {
    const name = el('input-name').value.trim() || 'Jogador';
    const code = el('input-code').value.trim().toUpperCase();
    if (!code) return (el('lobby-error').textContent = 'Digite o código da sala.');
    store.name = name;
    socket.emit('joinRoom', { code, name, playerId: myPlayerId }, (res) => {
      if (!res.ok) return (el('lobby-error').textContent = res.error || 'Erro ao entrar na sala.');
      myPlayerId = res.playerId;
      store.playerId = res.playerId;
      store.code = res.code;
    });
  });

  el('btn-start').addEventListener('click', () => socket.emit('startGame'));
  el('btn-draw').addEventListener('click', () => socket.emit('drawTile'));
  el('btn-pass').addEventListener('click', () => socket.emit('passTurn'));
  el('btn-next-round').addEventListener('click', () => socket.emit('nextRound'));

  el('zoom-slider').addEventListener('input', (e) => {
    document.documentElement.style.setProperty('--board-scale', e.target.value / 100);
  });

  // Auto-reconexão se já tínhamos um playerId + code salvos
  socket.on('connect', () => {
    if (myPlayerId && store.code) {
      socket.emit('joinRoom', { code: store.code, name: store.name, playerId: myPlayerId }, (res) => {
        if (res && res.ok) { /* estado virá via 'state' */ }
      });
    }
  });

  // ---------- Renderização ----------

  // Uma cor por valor (0-12), como nos jogos físicos de bolinhas coloridas.
  const PIP_COLORS = {
    0: '#c9c2a8', 1: '#ffffff', 2: '#1a1a1a', 3: '#2f6fed', 4: '#d63447',
    5: '#2fae66', 6: '#e8a33d', 7: '#f4d35e', 8: '#3fb6ae', 9: '#9b59b6',
    10: '#e67e22', 11: '#16a085', 12: '#c4472a',
  };
  const PIP_STROKE = { 0: '#00000022', 1: '#00000055' }; // contorno p/ cores claras

  // Layout clássico de pips num bloco 2 colunas x 3 linhas (dominó tradicional)
  function blockDots(count, ys, xs) {
    const [xL, xC, xR] = xs;
    const [yT, yM, yB] = ys;
    const TL = [xL, yT], TR = [xR, yT], ML = [xL, yM], MR = [xR, yM],
      BL = [xL, yB], BR = [xR, yB], CENTER = [xC, yM];
    const templates = {
      0: [], 1: [CENTER], 2: [TL, BR], 3: [TL, CENTER, BR],
      4: [TL, TR, BL, BR], 5: [TL, TR, CENTER, BL, BR], 6: [TL, TR, ML, MR, BL, BR],
    };
    return templates[count] || [];
  }

  function pipPositions(value) {
    const xs = [28, 50, 72];
    if (value <= 6) return blockDots(value, [25, 75, 125], xs);
    return [
      ...blockDots(6, [15, 42, 70], xs),
      ...blockDots(value - 6, [80, 107, 135], xs),
    ];
  }

  function halfSVG(value) {
    const color = PIP_COLORS[value] || '#888';
    const stroke = PIP_STROKE[value] || 'none';
    const dots = pipPositions(value)
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${color}" ${stroke !== 'none' ? `stroke="${stroke}" stroke-width="3"` : ''}/>`)
      .join('');
    return `<svg viewBox="0 0 100 150" title="${value}">${dots}</svg>`;
  }

  function tileHTML(tile, { openEndSide = null } = {}) {
    return `<div class="tile" data-tile-id="${tile.id}">
      <div class="half">${halfSVG(tile.a)}</div><div class="half${openEndSide === 'b' ? ' open' : ''}">${halfSVG(tile.b)}</div>
    </div>`;
  }

  function renderTrainLane(key, label, train, state, { isMexican = false } = {}) {
    const isMine = key === myPlayerId;
    const isPublic = isMexican ? true : !!train.public;
    const isCurrentTurn = state.currentPlayerId === key && !isMexican;
    const validForKey = state.myValidMoves.filter((m) => m.trainKey === key);
    const playableWithSelection = selectedTileId && validForKey.some((m) => m.tileId === selectedTileId);
    const playableAny = !selectedTileId && validForKey.length > 0;

    const laneClasses = ['train-lane'];
    if (isMexican) laneClasses.push('mexican');
    if (isCurrentTurn) laneClasses.push('active-turn');
    if (playableWithSelection || (selectedTileId && validForKey.length && !playableWithSelection ? false : playableAny)) {
      // handled below more precisely
    }
    if (playableWithSelection) laneClasses.push('playable');

    const badge = isMexican
      ? ''
      : `<span class="badge ${isPublic ? 'public' : 'private'}">${isPublic ? 'Público' : 'Privado'}</span>`;
    const turnDot = isCurrentTurn ? '<span class="turn-dot" title="Turno atual"></span>' : '';

    const tilesHTML = train.tiles.length
      ? train.tiles.map((t, i) => {
          const displayA = t.matched, displayB = t.openEnd;
          const isLast = i === train.tiles.length - 1;
          return `<div class="tile${isLast ? ' open-end' : ''}"><div class="half">${halfSVG(displayA)}</div><div class="half">${halfSVG(displayB)}</div></div>`;
        }).join('')
      : `<span class="empty-lane-hint">Vazio — precisa começar com ${state.engineValue}</span>`;

    return `<div class="${laneClasses.join(' ')}" data-train-key="${key}">
      <div class="lane-header">
        <span>${label}</span>
        ${badge}
        ${turnDot}
        <span class="lane-count">${train.tiles.length} peça${train.tiles.length === 1 ? '' : 's'}</span>
      </div>
      <div class="lane-tiles">${tilesHTML}</div>
    </div>`;
  }

  function render(state) {
    latestState = state;

    if (state.status === 'lobby') {
      showScreen('waiting');
      el('waiting-code').textContent = state.code;
      el('waiting-players').innerHTML = state.players.map((p) => `
        <li class="${p.connected ? '' : 'offline'}">
          <span class="dot"></span>${p.name}
          ${p.id === state.hostId ? '<span class="host-badge">DONO</span>' : ''}
        </li>`).join('');
      const iAmHost = state.hostId === myPlayerId;
      const enoughPlayers = state.players.length >= 2;
      el('btn-start').classList.toggle('hidden', !iAmHost);
      el('btn-start').disabled = !enoughPlayers;
      return;
    }

    showScreen('game');
    modalOverlay.classList.toggle('hidden', !(state.status === 'roundEnd' || state.status === 'gameEnd'));

    el('game-code').textContent = state.code;
    el('round-value').textContent = state.round;
    el('engine-value').textContent = `${state.engineValue}-${state.engineValue}`;
    el('boneyard-count').textContent = state.boneyardCount;

    const me = state.players.find((p) => p.id === myPlayerId);
    const currentPlayer = state.players.find((p) => p.id === state.currentPlayerId);
    const isMyTurn = state.currentPlayerId === myPlayerId;
    el('turn-indicator').textContent = state.status === 'playing'
      ? (isMyTurn ? 'Sua vez!' : `Vez de ${currentPlayer ? currentPlayer.name : '...'}`)
      : '';

    el('double-demand-banner').classList.toggle('hidden', !state.doubleDemand);
    if (state.doubleDemand) {
      const ownerName = state.doubleDemand.location === 'mexican'
        ? 'Trem Mexicano'
        : (state.players.find((p) => p.id === state.doubleDemand.location) || {}).name || '?';
      el('double-demand-banner').textContent = `⚠️ Satisfaça o duplo ${state.doubleDemand.value}-${state.doubleDemand.value} no trem de ${ownerName}`;
    }

    // Board: Mexican train first, then own train, then others
    const lanes = [];
    lanes.push(renderTrainLane('mexican', '🚉 Trem Mexicano', state.trains.mexican, state, { isMexican: true }));
    const meLane = state.players.find((p) => p.id === myPlayerId);
    if (meLane) {
      lanes.push(renderTrainLane(myPlayerId, `🧑 Seu trem (${meLane.name})`, state.trains[myPlayerId], state));
    }
    state.players.filter((p) => p.id !== myPlayerId).forEach((p) => {
      lanes.push(renderTrainLane(p.id, `${p.connected ? '🚋' : '💤'} Trem de ${p.name}`, state.trains[p.id], state));
    });
    el('trains-board').innerHTML = lanes.join('');

    // Recompute "playable" highlighting precisely now that DOM exists
    document.querySelectorAll('.train-lane').forEach((laneEl) => {
      const key = laneEl.dataset.trainKey;
      const validForKey = state.myValidMoves.filter((m) => m.trainKey === key);
      let shouldHighlight = false;
      if (selectedTileId) {
        shouldHighlight = validForKey.some((m) => m.tileId === selectedTileId);
      }
      laneEl.classList.toggle('playable', shouldHighlight);
      if (shouldHighlight) {
        laneEl.onclick = () => {
          socket.emit('playTile', { trainKey: key, tileId: selectedTileId });
          selectedTileId = null;
        };
      } else {
        laneEl.onclick = null;
      }
    });

    // Hand
    const hand = state.myHand || [];
    el('hand-tray').innerHTML = hand.map((t) => {
      const canPlay = state.myValidMoves.some((m) => m.tileId === t.id);
      const isSelected = selectedTileId === t.id;
      return `<div class="tile hand-tile${isSelected ? ' selected' : ''}" data-tile-id="${t.id}" style="${canPlay ? '' : 'opacity:.55'}">
        <div class="half">${halfSVG(t.a)}</div><div class="half">${halfSVG(t.b)}</div>
      </div>`;
    }).join('');
    document.querySelectorAll('.hand-tile').forEach((tileEl) => {
      tileEl.addEventListener('click', () => {
        const id = tileEl.dataset.tileId;
        selectedTileId = selectedTileId === id ? null : id;
        render(latestState);
      });
    });

    // Action bar
    const noValidMoves = state.myValidMoves.length === 0;
    const canDraw = isMyTurn && noValidMoves && !state.drawnThisTurn && state.boneyardCount > 0;
    const canPass = isMyTurn && noValidMoves && (state.drawnThisTurn || state.boneyardCount === 0);
    el('btn-draw').disabled = !canDraw;
    el('btn-pass').disabled = !canPass;

    let hint = '';
    if (!isMyTurn) hint = 'Aguarde sua vez.';
    else if (!noValidMoves) hint = selectedTileId ? 'Toque em um trem destacado para jogar.' : 'Toque em uma peça da sua mão para jogá-la.';
    else if (canDraw) hint = 'Sem jogadas válidas — compre uma peça do monte.';
    else if (canPass) hint = 'Ainda sem jogadas — passe a vez (seu trem ficará público).';
    el('action-hint').textContent = hint;

    // Modal (fim de rodada / fim de jogo)
    if (state.status === 'roundEnd' || state.status === 'gameEnd') {
      const isGameEnd = state.status === 'gameEnd';
      el('modal-title').textContent = isGameEnd ? '🏆 Fim de jogo!' : `Fim da rodada (Engine ${state.roundResult.engineValue}-${state.roundResult.engineValue})`;
      const rows = state.players.map((p) => {
        const roundScore = state.roundResult ? state.roundResult.roundScores[p.id] : 0;
        return `<tr><td>${p.name}${p.id === state.roundResult.winnerId ? ' 🎉' : ''}</td><td>${roundScore}</td><td>${state.scores[p.id]}</td></tr>`;
      }).sort((a, b) => 0); // manter ordem original dos jogadores
      el('score-tbody').innerHTML = rows.join('');
      const iAmHost = state.hostId === myPlayerId;
      el('btn-next-round').classList.toggle('hidden', isGameEnd || !iAmHost);
      el('modal-hint').textContent = isGameEnd
        ? 'Menor pontuação total vence. Toque em "Nova sala" para jogar de novo.'
        : (iAmHost ? '' : 'Aguardando o dono da sala iniciar a próxima rodada…');
    }
  }

  socket.on('state', render);
})();
