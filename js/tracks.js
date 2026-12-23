// Circuit catalogue. Add a new entry here (plus a theme in environment.js) to add a map.
export const TRACKS = [
  { id: 'neon', name: 'NEON CITY', theme: 'neon', laps: 3, grip: 1, difficulty: 2, desc: 'Megacidade suspensa: túneis de luz, loop entre arranha-céus e curvas sobre o vazio.', color: '#19e3ff', color2: '#ff2bd6',
    builder: { y: 70 },
    build(b) {
      b.mark('gate').fwd(150).mark('boost', { x: -7 }).mark('boost', { x: 7 }).fwd(110)
        .turn(80, 150).mark('tunnel').fwd(90).turn(50, 210, { climb: -12 }).mark('obst', { kind: 'slider', amp: 8, speed: 1.1 }).fwd(60).mark('tunnelEnd')
        .fwd(50).mark('boost', { x: 0, w: 10 }).fwd(80).loop(56, 48).fwd(70)
        .turn(65, 170, { climb: 14 }).mark('branch', { side: 1, off: 36, h: 5 }).mark('gate').fwd(70).turn(55, 260).fwd(70).mark('branchEnd')
        .fwd(30).mark('boost', { x: 0, w: 12 }).fwd(40).jump({ gap: 90 }).mark('ring', { ds: -170, x: 0, y: 7 }).mark('ring', { ds: -145, x: -6, y: 9 })
        .turn(-75, 140, { bank: 42 }).fwd(40).mark('obst', { kind: 'slider', amp: 9, speed: 1.4 }).fwd(60)
        .turn(95, 130, { climb: 10, bank: 45 }).mark('gate').mark('boost', { x: 0 }).twist(190, 360).fwd(40).turn(60, 190, { climb: -8 }).close(1.1).mark('gate', { ds: -700 }).mark('boost', { ds: -600, x: -6 }).mark('obst', { ds: -420, kind: 'crusher', x: 6, speed: 1.2, hw: 4 }).mark('boost', { ds: -200, x: 5 });
    } },
  { id: 'ice', name: 'ICE STORM', theme: 'ice', laps: 3, grip: .62, difficulty: 3, desc: 'Planeta congelado sob a aurora. Pouca aderência: freie cedo e deslize com precisão.', color: '#8fe9ff', color2: '#6dffb5',
    builder: { y: 60, width: 32 },
    build(b) {
      b.mark('gate').fwd(130).mark('boost', { x: 0 }).fwd(90).turn(-70, 190, { climb: 14 }).fwd(60).hill(180, 16)
        .turn(-60, 200).mark('tunnel').fwd(110).turn(70, 180, { climb: -16 }).fwd(60).mark('tunnelEnd').mark('gate')
        .fwd(40).mark('boost', { x: -8 }).mark('boost', { x: 8 }).fwd(50).jump({ gap: 100, angle: 13 }).mark('ring', { ds: -175, x: 5, y: 8 }).mark('ring', { ds: -150, x: 0, y: 9 }).fwd(40)
        .turn(-95, 170, { bank: 40 }).fwd(40).mark('obst', { kind: 'slider', amp: 10, speed: .9 }).fwd(70)
        .mark('branch', { side: -1, off: 40, h: -4 }).turn(-70, 280).fwd(120).mark('branchEnd').mark('boost', { x: 0, w: 12 }).fwd(70)
        .loop(60, -52).fwd(80).turn(-60, 170, { climb: 8 }).mark('gate').fwd(60).mark('obst', { kind: 'crusher', x: 0, speed: 1.2, hw: 5 }).fwd(80).close(1.15).mark('boost', { ds: -420, x: 6 }).mark('tunnel', { ds: -400 }).mark('tunnelEnd', { ds: -230 });
    } },
  { id: 'volcano', name: 'VOLCANIC CORE', theme: 'volcano', laps: 3, grip: .95, difficulty: 4, desc: 'Coração de um vulcão ativo: plataformas móveis, prensas e um salto sobre a lava.', color: '#ff7a1a', color2: '#ff2d1a',
    builder: { y: 58 },
    build(b) {
      b.mark('gate').fwd(140).mark('boost', { x: 0 }).fwd(60).turn(60, 140, { climb: 12 }).mark('obst', { kind: 'crusher', x: -6, speed: 1.5, hw: 4 }).fwd(50).mark('obst', { kind: 'crusher', x: 6, speed: 1.5, phase: 2, hw: 4 }).fwd(50)
        .turn(-80, 130, { bank: 46 }).mark('boost', { x: 0, w: 12 }).fwd(90).jump({ gap: 100, angle: 13 }).mark('ring', { ds: -175, x: 0, y: 7 }).mark('ring', { ds: -145, x: 6, y: 10 })
        .turn(110, 150, { climb: 6, bank: 44 }).mark('tunnel').fwd(120).turn(45, 190).mark('tunnelEnd').mark('gate')
        .mark('boost', { x: 0, w: 10 }).twist(130, 180).fwd(110).twist(130, 180).fwd(40)
        .mark('branch', { side: 1, off: 34, h: 6 }).turn(80, 230).fwd(60).mark('branchEnd').mark('boost', { x: 0, w: 12 }).fwd(80).loop(52, 48).fwd(60)
        .mark('obst', { kind: 'slider', amp: 9, speed: 1.7 }).fwd(110).mark('gate').mark('boost', { x: -6 }).fwd(300).hill(160, 14).turn(75, 170, { climb: -10 }).fwd(20).close(1.1).mark('boost', { ds: -230, x: 0 });
    } },
  { id: 'alien', name: 'ALIEN WORLD', theme: 'alien', laps: 3, grip: 1, difficulty: 3, desc: 'Selva bioluminescente com torres orgânicas, dois saltos e parafusos sobre o abismo.', color: '#8dff4a', color2: '#b14bff',
    builder: { y: 75 },
    build(b) {
      b.mark('gate').fwd(120).mark('boost', { x: 0 }).fwd(80).turn(-85, 160, { climb: 10 }).twist(180, -360).fwd(50).turn(-55, 180)
        .mark('boost', { x: 0, w: 12 }).fwd(80).jump({ gap: 90 }).mark('ring', { ds: -170, x: -4, y: 7 }).mark('ring', { ds: -145, x: 4, y: 9 }).mark('gate').turn(90, 130, { bank: 48 }).mark('tunnel').fwd(140).mark('tunnelEnd')
        .turn(-120, 150, { climb: -14 }).mark('branch', { side: -1, off: 36, h: 7 }).fwd(80).turn(-50, 240).fwd(60).mark('branchEnd').mark('boost', { x: 0, w: 12 }).fwd(80)
        .jump({ gap: 100, angle: 13 }).mark('ring', { ds: -172, x: 0, y: 8 }).fwd(30).turn(-70, 150).mark('gate').mark('obst', { kind: 'slider', amp: 9, speed: 1.3 }).fwd(100).loop(54, -48).fwd(50).close(1.1).mark('gate', { ds: -640 }).mark('boost', { ds: -600, x: 6 }).mark('obst', { ds: -400, kind: 'crusher', x: -5, speed: 1.3, hw: 4 }).mark('boost', { ds: -180, x: -5 });
    } },
  { id: 'orbital', name: 'ORBITAL', theme: 'orbital', laps: 3, grip: 1, difficulty: 5, desc: 'Estação em órbita. Loop duplo, longas seções invertidas e velocidade máxima no vácuo.', color: '#ffd166', color2: '#5b8cff',
    builder: { y: 120 },
    build(b) {
      b.mark('gate').fwd(160).mark('boost', { x: -7 }).mark('boost', { x: 7 }).fwd(80).loop(58, 50).fwd(40).loop(50, 48).fwd(60).turn(100, 170, { climb: 14, bank: 50 })
        .mark('gate').twist(140, 180).fwd(160).twist(140, 180).turn(75, 180).mark('boost', { x: 0, w: 12 }).fwd(80).jump({ gap: 100, angle: 13 }).mark('ring', { ds: -172, x: 0, y: 8 }).mark('ring', { ds: -145, x: 0, y: 10 })
        .mark('tunnel').turn(-60, 170).fwd(120).mark('tunnelEnd').mark('gate').turn(85, 150, { climb: -14 }).mark('branch', { side: 1, off: 34, h: -5 }).fwd(90).turn(60, 250).fwd(60).mark('branchEnd').mark('obst', { kind: 'slider', amp: 9, speed: 1.6 }).fwd(80).close(1.1).mark('boost', { ds: -900, x: 7 }).mark('gate', { ds: -760 }).mark('obst', { ds: -640, kind: 'slider', amp: 8, speed: 1.2 }).mark('boost', { ds: -440, x: -7 }).mark('tunnel', { ds: -420 }).mark('tunnelEnd', { ds: -200 });
    } },
];
export const trackById = id => TRACKS.find(t => t.id === id) || TRACKS[0];
