// Shared game data: vehicle classes, abilities, bot levels, quality presets, palettes.
export const CLASSES = {
  speedster: { id: 'speedster', name: 'SPEEDSTER', desc: 'Velocidade final extrema, traseira nervosa.', stats: { speed: 98, accel: 78, handling: 60, stability: 45, mass: 50 }, top: 139, accel: 43, turn: 1.12, grip: 5.2, stab: 5, mass: .85 },
  agile: { id: 'agile', name: 'AGILE', desc: 'Cirúrgico nas curvas, resposta instantânea.', stats: { speed: 80, accel: 92, handling: 98, stability: 66, mass: 40 }, top: 131.5, accel: 52, turn: 1.42, grip: 7.8, stab: 7, mass: .75 },
  heavy: { id: 'heavy', name: 'HEAVY', desc: 'Blindado e estável: quem bate nele, voa.', stats: { speed: 88, accel: 62, handling: 58, stability: 98, mass: 98 }, top: 135.5, accel: 38, turn: 1.12, grip: 7, stab: 11, mass: 1.7 },
  balanced: { id: 'balanced', name: 'BALANCED', desc: 'Equilíbrio total para qualquer circuito.', stats: { speed: 86, accel: 80, handling: 80, stability: 78, mass: 65 }, top: 134.5, accel: 46, turn: 1.26, grip: 6.7, stab: 8, mass: 1 },
};
// Powers are never free: each one is charged by driving through its item on the track. `icon` is a 24x24 stroke path.
export const ABILITIES = [
  { id: 'overdrive', name: 'OVERDRIVE', short: 'OVERDRIVE', desc: 'Velocidade máxima por 2,5 s, sem gastar o nitro.', color: '#ff9a2b', icon: 'M13 2 5 14h6l-1 8 9-13h-7z' },
  { id: 'shield', name: 'ESCUDO', short: 'ESCUDO', desc: 'Imune a pulsos e batidas por 5 s.', color: '#39d5ff', icon: 'M12 3 20 6v6c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V6z' },
  { id: 'shockwave', name: 'ONDA DE CHOQUE', short: 'ONDA', desc: 'Pulso que empurra e desacelera naves próximas.', color: '#ff4fd8', icon: 'M12 10.5v3M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0' },
  { id: 'phase', name: 'FASE', short: 'FASE', desc: 'Atravessa obstáculos e naves por 3 s.', color: '#a46bff', icon: 'M5 4h9v12H5zM10 8h9v12h-9z' },
  { id: 'gravity', name: 'SALTO GRAVITACIONAL', short: 'SALTO', desc: 'Salto em pista plana, impulso em trechos verticais.', color: '#7dff6b', icon: 'M12 20V6M6 11l6-6 6 6M5 20h14M5 3h14' },
  { id: 'stabil', name: 'ÍMÃ ESTABILIZADOR', short: 'ÍMÃ', desc: 'Realinha a nave e maximiza a aderência por 4 s.', color: '#ffe45c', icon: 'M6 4v7a6 6 0 0 0 12 0V4M6 8h4M14 8h4M10 4v7a2 2 0 0 0 4 0V4M6 4h4M14 4h4' },
];
// Item rows alternate these two sets. Every pilot owns at least one power of each, so no row is useless to anyone.
export const POWER_ROWS = [[0, 2, 4], [1, 3, 5]];
// Pilots differ only in the three powers they can collect; the ship decides speed and handling. Nitro belongs to everyone.
export const PILOTS = [
  { id: 'kaito', name: 'KAITO', role: 'Velocista', desc: 'Vive no limite e não sabe frear.', powers: [0, 4, 5], color: '#ff9a2b' },
  { id: 'bronn', name: 'BRONN', role: 'Guardião', desc: 'Aguenta tudo e devolve em dobro.', powers: [1, 2, 5], color: '#39d5ff' },
  { id: 'zira', name: 'ZIRA', role: 'Fantasma', desc: 'Quando você a vê, ela já passou.', powers: [3, 0, 2], color: '#a46bff' },
  { id: 'maya', name: 'MAYA', role: 'Acrobata', desc: 'O céu também é pista.', powers: [4, 1, 3], color: '#7dff6b' },
  { id: 'iris', name: 'IRIS-9', role: 'Androide', desc: 'Calcula cada curva antes de entrar nela.', powers: [5, 3, 4], color: '#ffe45c' },
  { id: 'dante', name: 'DANTE', role: 'Duelista', desc: 'Corre pela briga, não pelo troféu.', powers: [2, 1, 0], color: '#ff4f7b' },
];
export const pilotOf = look => PILOTS[look?.pilot | 0] || PILOTS[0];
// Bots use the same physics as players; only perception, precision and choices change.
export const BOT_LEVELS = [
  { id: 0, name: 'Muito fácil', react: .42, pace: .74, precision: .35, overtake: .15, nitro: .1, ability: .15, mistakes: .09, aggression: .1 },
  { id: 1, name: 'Fácil', react: .32, pace: .83, precision: .55, overtake: .35, nitro: .3, ability: .35, mistakes: .055, aggression: .25 },
  { id: 2, name: 'Normal', react: .22, pace: .91, precision: .74, overtake: .6, nitro: .55, ability: .6, mistakes: .03, aggression: .45 },
  { id: 3, name: 'Difícil', react: .13, pace: .97, precision: .9, overtake: .85, nitro: .8, ability: .85, mistakes: .012, aggression: .7 },
  { id: 4, name: 'Muito difícil', react: .07, pace: 1, precision: .98, overtake: 1, nitro: 1, ability: 1, mistakes: .003, aggression: .9 },
];
export const MODES = [
  { id: 'race', name: 'CORRIDA RÁPIDA', desc: 'Uma corrida, sua pista, seus rivais.' },
  { id: 'gp', name: 'GRAND PRIX', desc: 'Campeonato por pontos em todas as pistas.' },
  { id: 'time', name: 'TIME ATTACK', desc: 'Só você contra o relógio e o seu recorde.' },
  { id: 'elim', name: 'ELIMINATION', desc: 'O último colocado cai a cada 20 segundos.' },
  { id: 'battle', name: 'BATTLE RACE', desc: 'Cada item vale dois usos do poder. Disputa intensa.' },
  { id: 'free', name: 'FREE RIDE', desc: 'Treine linhas, saltos e manobras sem pressão.' },
];
export const GP_POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
export const QUALITY = {
  low: { level: 'low', shadows: false, particles: .35, detail: .35, bloom: false, post: false, env: false, scale: .75 },
  medium: { level: 'medium', shadows: false, particles: .65, detail: .6, bloom: true, post: true, env: true, scale: .9 },
  high: { level: 'high', shadows: true, particles: 1, detail: 1, bloom: true, post: true, env: true, scale: 1 },
  ultra: { level: 'ultra', shadows: true, particles: 1, detail: 1, bloom: true, post: true, env: true, scale: 1.25, ao: true },
};
export const LIVERIES = ['Sólida', 'Faixas GP', 'Hexágono', 'Relâmpago', 'Bicolor'];
export const TRAILS = ['Plasma', 'Duplo', 'Pulsar', 'Prisma', 'Fantasma'];
export const NITRO_FX = ['Azul iônico', 'Solar', 'Magenta', 'Verde tóxico'];
export const DEFAULT_LOOK = { cls: 'balanced', color: '#c8102e', color2: '#12151c', glow: '#19e3ff', livery: 1, trail: 0, nitroFx: 0, plate: 'PILOTO', number: 7, pilot: 0 };
