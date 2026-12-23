// Shared game data: vehicle classes, abilities, bot levels, quality presets, palettes.
export const CLASSES = {
  speedster: { id: 'speedster', name: 'SPEEDSTER', desc: 'Velocidade final extrema, traseira nervosa.', stats: { speed: 98, accel: 78, handling: 60, stability: 45, mass: 50 }, top: 139, accel: 43, turn: 1.12, grip: 3.6, stab: 5, mass: .85 },
  agile: { id: 'agile', name: 'AGILE', desc: 'Cirúrgico nas curvas, resposta instantânea.', stats: { speed: 80, accel: 92, handling: 98, stability: 66, mass: 40 }, top: 131.5, accel: 52, turn: 1.42, grip: 5.2, stab: 7, mass: .75 },
  heavy: { id: 'heavy', name: 'HEAVY', desc: 'Blindado e estável: quem bate nele, voa.', stats: { speed: 88, accel: 62, handling: 58, stability: 98, mass: 98 }, top: 135.5, accel: 38, turn: 1.12, grip: 4.7, stab: 11, mass: 1.7 },
  balanced: { id: 'balanced', name: 'BALANCED', desc: 'Equilíbrio total para qualquer circuito.', stats: { speed: 86, accel: 80, handling: 80, stability: 78, mass: 65 }, top: 134.5, accel: 46, turn: 1.26, grip: 4.5, stab: 8, mass: 1 },
};
export const ABILITIES = [
  { id: 'overdrive', name: 'NITRO OVERDRIVE', short: 'OVERDRIVE', desc: 'Nitro sem gastar energia por 2,5 s.', cooldown: 22, color: '#ff9a2b' },
  { id: 'shield', name: 'ENERGY SHIELD', short: 'SHIELD', desc: 'Imune a pulsos e batidas por 5 s.', cooldown: 20, color: '#39d5ff' },
  { id: 'shockwave', name: 'SHOCKWAVE', short: 'SHOCKWAVE', desc: 'Pulso que empurra e desacelera naves próximas.', cooldown: 18, color: '#ff4fd8' },
  { id: 'phase', name: 'PHASE SHIFT', short: 'PHASE', desc: 'Atravessa obstáculos e naves por 3 s.', cooldown: 20, color: '#a46bff' },
  { id: 'gravity', name: 'GRAVITY BOOST', short: 'GRAVITY', desc: 'Salto em pista plana, impulso em trechos verticais.', cooldown: 14, color: '#7dff6b' },
  { id: 'stabil', name: 'MAGNETIC STABILIZER', short: 'STABILIZER', desc: 'Realinha a nave e maximiza a aderência por 4 s.', cooldown: 12, color: '#ffe45c' },
];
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
  { id: 'battle', name: 'BATTLE RACE', desc: 'Habilidades com recarga rápida e disputa intensa.' },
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
export const DEFAULT_LOOK = { cls: 'balanced', color: '#c8102e', color2: '#12151c', glow: '#19e3ff', livery: 1, trail: 0, nitroFx: 0, plate: 'PILOTO', number: 7 };
