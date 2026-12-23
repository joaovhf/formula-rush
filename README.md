# FORMULA RUSH — NEO GRAVITY

**Jogar agora: https://joaovhf.github.io/formula-rush/**

Corrida antigravitacional 3D para navegador (Three.js, WebGL 2, Web Audio, WebRTC). Sem build, sem instalação, sem serviços pagos.
Texturas, modelos, músicas e efeitos são gerados por código.

## Jogar no computador

```
node server/static.js        # abre em http://localhost:8080
```

Qualquer servidor de arquivos estáticos serve (`python3 -m http.server 8080`). Abrir o `index.html` direto do disco não funciona, porque módulos ES exigem HTTP.
Para testar no celular na mesma rede: `http://IP-DO-COMPUTADOR:8080`.

## Publicar de graça

**GitHub Pages:** envie esta pasta para um repositório (branch `main`) e, em *Settings > Pages*, escolha *GitHub Actions*. O fluxo `.github/workflows/pages.yml` publica a cada push.

**Cloudflare Pages:** crie um projeto apontando para o repositório, sem comando de build, diretório de saída `/`.

**Multiplayer:** funciona direto na hospedagem estática. As partidas são ponto a ponto (WebRTC); só a apresentação entre os jogadores usa o servidor público gratuito do PeerJS. Se a rede de alguém bloquear WebRTC, hospede o relay (`server/relay.js`, instruções em `server/README.md`) e abra o jogo com `?relay=wss://seu-relay`.

## Controles

| Ação | Teclado | Controle | Celular |
|---|---|---|---|
| Acelerar / frear | W S ou setas | RT / LT | Acelerar (ou Nitro) / Freio |
| Direção | A D ou setas | analógico esquerdo | setas ou joystick |
| Nitro | Espaço | A | Nitro |
| Drift | Shift + direção | B | Drift |
| Manobras no ar | Shift + A D (barrel roll), Shift + W S (flip) | analógico direito, LB / RB | botões de manobra |
| Usar poder | E | X | Poder |
| Trocar poder | Q ou 1 a 3 | direcional | ícones |
| Câmera / olhar para trás | C / B | Y / R3 | ícone |
| Voltar à pista / pausa | R / Esc | Back / Start | ícone de pausa |

Poderes: escolha o piloto antes da corrida. Cada um usa três poderes, e cada poder precisa ser pego na pista (o nitro é de todos).

Dicas: drift, argolas, vácuo e manobras enchem a energia do nitro. Pouso alinhado dá impulso. As bifurcações cortam caminho por dentro da curva.

## Código

| Arquivo | Conteúdo |
|---|---|
| `js/track.js`, `js/tracks.js` | geometria das pistas e catálogo dos 5 circuitos |
| `js/physics.js` | física da nave (120 Hz fixos, interpolação visual) |
| `js/ai.js` | pilotos bots e linha de corrida |
| `js/race.js` | regras, voltas, itens e poderes, manobras, eliminação |
| `js/vehicles.js`, `js/garage.js` | naves e garagem |
| `js/trackmesh.js`, `js/environment.js`, `js/env/` | pista e cenários |
| `js/fx.js`, `js/postfx.js`, `js/audio.js` | partículas, pós-processamento, som e música |
| `js/ui.js`, `js/input.js`, `css/` | interface, teclado, controle e toque |
| `js/net.js`, `server/relay.js` | multiplayer |
| `js/camera.js`, `js/main.js`, `js/config.js` | câmeras, integração, dados de balanceamento |

**Nova pista:** acrescente um item em `js/tracks.js` usando `fwd`, `turn`, `loop`, `jump`, `twist` e `close`, rode `node tests/track-check.js` e escolha um tema existente ou crie outro em `js/env/`.
**Nova nave, piloto ou poder:** `js/config.js`, depois o modelo em `js/vehicles.js` ou o efeito em `useAbility` (`js/race.js`).

## Testes

```
node tests/track-check.js     # raio de curva, folga entre trechos
node tests/sim.js             # corridas completas de bots, 5 pistas x 5 níveis
node tests/human.js           # teclado simulado, habilidades, loop, salto, barrel roll
node tests/spike.js           # estabilidade da física
# com o servidor na porta 8100 (node server/static.js 8100) e Playwright instalado:
node tests/flow.cjs saida                 # menu > garagem > corrida > resultado > revanche
node tests/online-game.cjs relay|webrtc   # corrida online completa em dois navegadores
node tests/pilots.cjs saida [mobile]      # tela de pilotos, pegar item, usar poder
node tests/release-check.cjs            # o pacote publicado abre e corre
node tests/invite.cjs                  # convidado abre o link e entra sozinho na sala
node tests/net-e2e.cjs relay webrtc local claude
```

Parâmetros úteis na URL: `?track=ice&auto=3&q=high` (corrida direta com piloto automático e qualidade escolhida).
O relatório de testes e as limitações estão em `RELATORIO.md`.
