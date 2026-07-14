# Trem Mexicano Online — Protótipo Jogável

Dominó Mexicano (Double-12) multiplayer em tempo real, com **servidor autoritativo**:
o Node.js valida cada jogada (nunca confia no cliente), e o navegador só reflete o
estado que o servidor manda via WebSockets (Socket.io).

## Como rodar

```bash
npm install
npm start
```

Acesse `http://localhost:3000` no navegador. Abra em várias abas/dispositivos para
simular vários jogadores (2 a 8).

1. Um jogador clica em **Criar sala** e recebe um código de 4 letras.
2. Os outros digitam esse código em **Entrar na sala**.
3. O dono da sala (quem criou) clica em **Iniciar partida** quando houver 2+ jogadores.
4. O jogo roda 13 rodadas (Engine 12-12 até 0-0), com pontuação acumulada — vence
   quem tiver a **menor** pontuação total.

Se a aba fechar ou cair a conexão, reabrir a mesma URL no mesmo navegador reconecta
automaticamente à sua mão e ao seu lugar na mesa (o `playerId` fica salvo no
`localStorage`).

## Estrutura do projeto

```
mexican-train/
├── gameEngine.js     # Todas as regras: baralho, distribuição, validação de jogada,
│                      # duplos, trens públicos/privados, pontuação, rodadas.
├── server.js         # Express + Socket.io: salas, roteamento de eventos, broadcast
│                      # do estado (filtrado por jogador — ninguém vê a mão do outro).
├── test_simulation.js # Simulação automática (bots aleatórios) para validar o motor
│                      # de regras de ponta a ponta — útil ao mexer nas regras.
└── public/
    ├── index.html     # Lobby, sala de espera e tela de jogo.
    ├── style.css      # Tema visual (verde-feltro, marigold, turquesa).
    └── client.js       # Renderiza o estado do servidor e envia intenções de jogada.
```

## Regras implementadas (conforme o guia)

- Conjunto Double-12 completo (91 peças), distribuição por nº de jogadores
  (15/12/10 peças conforme a tabela do documento).
- Engine da rodada = duplo N-N, decrescendo de 12 a 0 a cada rodada.
- Trem Pessoal privado por padrão; vira **público** automaticamente quando o dono
  não consegue jogar (e comprou/monte vazio); volta a ficar privado assim que o
  dono faz uma jogada válida nele.
- Trem Mexicano público, iniciado por qualquer jogador.
- Regra do duplo: jogar um duplo dá jogada extra; se não for satisfeito na hora,
  **nenhum outro trem aceita peças** até alguém (o próprio jogador ou o próximo)
  jogar uma peça compatível ali.
- Fim de rodada por "bater" (mão vazia) ou por bloqueio (monte vazio + ninguém
  consegue jogar). Pontuação = soma das pontas na mão; Duplo Branco (0-0) vale 50.
- Vencedor = menor pontuação acumulada ao final da 13ª rodada.

## O que ainda não está no protótipo (próximos passos sugeridos)

- **IA para modo solo** (o algoritmo guloso que você descreveu): dá para plugar
  como um "jogador robô" dentro do `GameRoom`, chamando `getValidMoves()` e
  priorizando duplos e peças de maior valor — a estrutura já está pronta para isso.
- Persistência em banco (hoje o estado vive em memória; se o processo reiniciar,
  as salas se perdem).
- Autenticação/contas (hoje é só nome + sala, como um Jackbox).
- Layout de "muitos trens" mais compacto (hoje cada trem é uma faixa horizontal
  com rolagem própria + zoom; dá para evoluir para uma visão de "câmera" com
  arrastar/zoom no tabuleiro inteiro).
