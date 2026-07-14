const { GameRoom } = require('./gameEngine');

function simulate(numPlayers) {
  const room = new GameRoom('TEST');
  for (let i = 0; i < numPlayers; i++) room.addPlayer(`p${i}`, `Player${i}`);
  room.startGame();

  let safety = 0;
  while (room.status !== 'gameEnd' && safety < 20000) {
    safety++;
    if (room.status === 'roundEnd') {
      room.nextRound();
      continue;
    }
    const player = room.currentPlayer();
    const moves = room.getValidMoves(player.id);
    if (moves.length > 0) {
      const mv = moves[Math.floor(Math.random() * moves.length)];
      room.playTile(player.id, mv.trainKey, mv.tileId);
    } else if (!room.drawnThisTurn && room.boneyard.length > 0) {
      room.drawTile(player.id);
    } else {
      room.passTurn(player.id);
    }
  }
  if (safety >= 20000) throw new Error('Loop de segurança atingido — possível travamento no motor!');

  console.log(`[${numPlayers} jogadores] Fim de jogo. Pontuações:`, room.scores);
  // sanity checks
  for (const p of room.players) {
    if (typeof room.scores[p.id] !== 'number' || room.scores[p.id] < 0) {
      throw new Error(`Pontuação inválida para ${p.id}`);
    }
  }
  console.log(`[${numPlayers} jogadores] OK — ${safety} ações simuladas.\n`);
}

[2, 3, 4, 5, 7].forEach(simulate);
console.log('Todas as simulações passaram.');
