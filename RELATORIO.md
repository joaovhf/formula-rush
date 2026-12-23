# Relatório de entrega: FORMULA RUSH, NEO GRAVITY

Tudo abaixo foi testado em Chromium com renderização por software, numa única máquina. Onde algo não foi testado, está dito.

## Situação

- O jogo está completo e jogável do menu ao resultado.
- **Não existe site público.** Há uma cópia privada como artefato no claude.ai, visível só para o dono. A hospedagem gratuita está explicada no `README.md`.
- O multiplayer funciona nos testes, mas **não foi validado entre redes diferentes pela internet**. Por isso não é declarado concluído.

## O que foi feito

- **Pistas:** 5 (Neon City, Ice Storm, Volcanic Core, Alien World, Orbital), com loops, trechos invertidos, saltos, túneis, atalhos e obstáculos.
- **Naves:** 4 classes, personalização e garagem 3D.
- **Modos:** corrida rápida, Grand Prix, Time Attack, Elimination, Battle, Free Ride e salas privadas.
- **Bots:** 5 níveis. Usam a mesma física e os mesmos comandos do jogador.
- **Pilotos:** 6 personagens (KAITO, BRONN, ZIRA, MAYA, IRIS-9, DANTE), escolhidos numa tela antes da corrida. Cada um usa só três dos seis poderes. O piloto não muda a nave.
- **Poderes:** não recarregam sozinhos. É preciso passar pelo item daquele poder na pista. O nitro é de todos.
- **Corrida:** manobras e combos, 3 câmeras, física a 120 Hz. A nave só anda com o acelerador (ou o nitro) apertado.
- **Online:** código de sala e link, etiquetas HUMANO/BOT, reconexão, revanche. Sem credenciais no código.
- **Celular:** toque simultâneo, botões ou joystick, qualidade automática.
- **Áudio:** música e efeitos gerados pelo próprio jogo, com volumes separados.

## Testes

| Teste | Resultado |
|---|---|
| Geometria das 5 pistas | Sem erro |
| Bots, 5 pistas × 5 níveis | Todos terminam; tempo médio cai conforme o nível |
| Jogador simulado (habilidades, manobra, queda, loop) | Sem falha |
| Coleta de itens, 6 pilotos × 5 pistas | Cada um carrega só os próprios poderes |
| Tela de pilotos, pegar item e usar poder, teclado e toque emulado | Sem falha |
| Picos anormais de velocidade | 0 |
| Fluxo completo, desktop 1280×720 e celular emulado 844×390 | Sem erro |
| Corrida online pelo relay, 2 navegadores independentes + 4 bots | Mesma classificação nos dois |
| Corrida online por WebRTC, 2 navegadores independentes + 4 bots | Mesma classificação nos dois |
| Abertura em 4 qualidades × 5 pistas (antes dos pilotos) | 20 de 20 |
| 7 corridas seguidas, memória (antes dos pilotos) | Sem vazamento relevante |

No WebRTC, a sinalização passou pela internet (servidor público do PeerJS), mas os dados da corrida trafegaram dentro da mesma máquina.

## Auditoria independente

Nenhum erro crítico. O que foi apontado:

| Achado | Situação |
|---|---|
| Atalhos quase impossíveis de entrar (29 de 225 tentativas) | Corrigido: 174 de 225 no mesmo teste |
| Orbital: obstáculo na saída do atalho | Corrigido: 0 batidas em 24 |
| Recordes misturados entre modos | Corrigido: corrida, Time Attack e Battle separados |
| Travada de 0,6 s ao ser eliminado | Corrigido: a simulação agora é dividida em partes curtas |
| Informações apertadas na tela com 800 px | Corrigido |
| Troca de qualidade durante a corrida é parcial | Aviso na tela: sombras e cenário mudam na corrida seguinte |
| Bloco da pista de gelo cobre parte da câmera por um instante | Mantido (cosmético) |

Um segundo auditor confere a entrega. Ele confirmou que o artefato tinha todos os arquivos e criou o teste `node tests/release-check.cjs`, que abre o jogo em ambiente restrito e em subpasta (como no GitHub Pages), entra numa corrida e falha se faltar algo. Passou na versão atual.

## Não testado

- Desempenho (FPS) em placa de vídeo ou celular reais.
- iPhone, Safari e Firefox.
- Multiplayer entre redes diferentes. Algumas redes bloqueiam WebRTC direto; nesse caso use o relay de `server/`.
- Multiplayer dentro do artefato do claude.ai (só em simulação).
- Controle físico.
- Som: ninguém ouviu o resultado.

## Limitações e pendências

- Se o anfitrião sair, a sala termina e cada um segue contra bots.
- Cada jogador informa a própria posição; não há proteção contra trapaça.
- Os itens não somem para os outros: cada jogador coleta os seus.
- Recordes ficam só no navegador. Não há ranking online.
- Recorde de corrida só vale para 3 voltas.
