# Multiplayer: servidor relay (opcional)

O jogo **já funciona online sem servidor próprio**: por padrão usa WebRTC (PeerJS), com a sinalização pública gratuita `0.peerjs.com`.
Use o relay quando a conexão direta não abrir, o que é comum em 4G/5G, redes corporativas ou de escola. Ele só repassa mensagens; não guarda dados nem contas.

## Rodar no computador

```
npm install
npm run relay        # porta 8787, ou PORT=9000 npm run relay
```

Teste em `http://localhost:8787/health`. Para jogar: `http://localhost:8080/?relay=ws://localhost:8787`.
Na mesma rede Wi-Fi, troque `localhost` pelo IP do computador, nos dois endereços.

## Hospedar de graça

Serve qualquer hospedagem Node com WebSocket que defina a variável `PORT`. Confira o plano gratuito atual antes: as regras mudam.

**Render** (exemplo)
1. Envie o projeto para um repositório no GitHub.
2. Em render.com: *New > Web Service* e escolha o repositório.
3. Build: `npm install`. Start: `node server/relay.js`. Health check: `/health`. Plano: *Free*.
4. O endereço será algo como `https://SEU-APP.onrender.com`; no jogo, use `wss://SEU-APP.onrender.com`.

No plano gratuito o serviço costuma dormir quando fica parado. A primeira conexão pode demorar cerca de um minuto: abra `/health` antes de criar a sala.

Também funciona em Koyeb, Fly.io, Railway ou numa VPS (atrás de HTTPS), com o mesmo comando de início.

GitHub Pages e Cloudflare Pages hospedam **o jogo**, mas não este processo Node.

## Ligar o jogo ao relay

- Pelo endereço: `https://seu-jogo/?relay=wss://SEU-APP.onrender.com`. O link de convite já leva o relay junto.
- Pelo console, fixo neste navegador: `localStorage.setItem('fr.relay', 'wss://SEU-APP.onrender.com')`.
- Página em `https://` exige `wss://`; o navegador bloqueia `ws://`.

Todos os jogadores da sala precisam usar o mesmo relay.

## Limites

10 convidados por sala, 500 salas, mensagens de até 64 KB, limite de mensagens por segundo por conexão. Se o anfitrião cair, a sala espera 20 s por ele.
Não há autenticação: quem souber o código entra. Os limites ficam em `LIM`, no início de `relay.js`.
