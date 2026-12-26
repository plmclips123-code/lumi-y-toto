#!/usr/bin/env node
/**
 * Generador determinista del catálogo de "Lumi y Toto".
 *
 * Crea 360 episodios = 180 días × 2 canciones al día (6 meses) a partir de
 * 60 temáticas infantiles y 6 plantillas de canción originales. Todo el
 * contenido queda congelado en `catalog/episodes.json` para que la cola de
 * publicación sea reproducible y no dependa de ninguna IA de texto en tiempo
 * de ejecución.
 *
 * Uso: node scripts/generate_catalog.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'catalog', 'episodes.json');

const START_DATE = '2027-01-01';
const DAYS = 180;
const SLOTS = [
  { id: 'am', label: 'Mañana', cron: '11:00 UTC', desc: 'la primera canción del día' },
  { id: 'pm', label: 'Tarde', cron: '20:00 UTC', desc: 'la segunda canción del día' },
];

export const STYLE_PROMPT =
  "Spanish neutral Latin American children's nursery rhyme pop for toddlers, extremely cute, joyful and sweet; " +
  'clear childlike young female lead vocal, warm, bright, friendly, gentle, with occasional playful backing vocal; ' +
  '118 BPM, C major; acoustic ukulele strumming, bright glockenspiel and xylophone melody, warm marimba, soft piano, ' +
  'round bouncy bass, handclaps, soft tambourine, light shaker, gentle kick; very catchy sing-along melody, ' +
  'bouncy happy groove, clean bright polished warm production; vocals upfront and crisp, instrumental slightly behind vocals; ' +
  'no rap, no rock, no EDM, no dark tones. Short instrumental intro, Verse 1, Chorus, Verse 2, Chorus, interactive Bridge ' +
  'with counting and clapping, final Chorus, warm gentle instrumental outro. Duration about 2 minutes 20 seconds.';

/* -------------------------------------------------------------------------- */
/*  Paletas de humor (se aplican a luces, fondo y partículas de cada video)    */
/* -------------------------------------------------------------------------- */
export const MOODS = [
  {
    id: 'pradera',
    bg: ['#7ec8f8', '#c9ecff', '#fff0d4', '#ffe4d0'],
    fog: '#d6efff',
    bubbles: ['#ff6b8a', '#ffc93c', '#3fa9f5', '#38c98f', '#b07cff', '#ff8f4d'],
    accent: '#ff6f91',
    ink: '#4a1f57',
    hemi: ['#e4f6ff', '#ffe1c8', 1.18],
    dir: ['#fff1d8', 2.6],
    exposure: 1.02,
  },
  {
    id: 'atardecer',
    bg: ['#ff9966', '#ffb37a', '#ffd29c', '#ffd9c9'],
    fog: '#ffe0c2',
    bubbles: ['#ff5f7e', '#ffb703', '#fb8500', '#ff7aa8', '#7b6cff', '#ffd166'],
    accent: '#ff7a59',
    ink: '#5a2340',
    hemi: ['#ffe8d2', '#ffc4a8', 1.12],
    dir: ['#ffe3b8', 2.75],
    exposure: 1.0,
  },
  {
    id: 'caramelo',
    bg: ['#ff9ec7', '#ffc4dc', '#ffe8f0', '#fff3e0'],
    fog: '#ffe6ef',
    bubbles: ['#ff5fa2', '#ffb703', '#58b8ff', '#63d79b', '#c084fc', '#ff8a5c'],
    accent: '#ff5fa2',
    ink: '#552055',
    hemi: ['#fff0f6', '#ffd6e2', 1.2],
    dir: ['#fff0e0', 2.45],
    exposure: 1.03,
  },
  {
    id: 'menta',
    bg: ['#3fc1b0', '#8fe3d0', '#d7fff4', '#fff6cc'],
    fog: '#d2f7ee',
    bubbles: ['#ff6b8a', '#ffd447', '#2ea8ff', '#22c55e', '#a78bfa', '#ff9f43'],
    accent: '#16a394',
    ink: '#1f3d4a',
    hemi: ['#e8fff8', '#ffe9c9', 1.12],
    dir: ['#fff6e2', 2.55],
    exposure: 1.02,
  },
  {
    id: 'lavanda',
    bg: ['#8b7cf6', '#b9a7ff', '#e6d9ff', '#ffe6f2'],
    fog: '#e6dcff',
    bubbles: ['#ff6fa5', '#ffc857', '#5aa9ff', '#6ee7b7', '#c084fc', '#ff8f6b'],
    accent: '#8b7cf6',
    ink: '#3d2166',
    hemi: ['#f0eaff', '#ffd9ef', 1.16],
    dir: ['#fff0e2', 2.5],
    exposure: 1.0,
  },
  {
    id: 'cielo',
    bg: ['#3f9ff0', '#7cc9ff', '#c9efff', '#fff6dd'],
    fog: '#d6f0ff',
    bubbles: ['#ff6b8a', '#ffd23f', '#2f8fff', '#34d399', '#a78bfa', '#ff9a3c'],
    accent: '#2f8fff',
    ink: '#25355f',
    hemi: ['#e6f6ff', '#ffe8d2', 1.16],
    dir: ['#fff3dd', 2.6],
    exposure: 1.02,
  },
  {
    id: 'bosque',
    bg: ['#3fa37a', '#7fd3a0', '#d9f7c8', '#fff0bf'],
    fog: '#d8f4d0',
    bubbles: ['#ff6b8a', '#ffd23f', '#2f9bff', '#22c55e', '#b07cff', '#ff9a3c'],
    accent: '#2f9b6a',
    ink: '#234037',
    hemi: ['#e9fff0', '#ffeccc', 1.12],
    dir: ['#fff4dc', 2.5],
    exposure: 1.02,
  },
  {
    id: 'coral',
    bg: ['#ff8a75', '#ffb39e', '#ffe0cf', '#d8f6ef'],
    fog: '#ffe2d4',
    bubbles: ['#ff4f7b', '#ffbe0b', '#3a86ff', '#2ec4b6', '#9b5de5', '#ff7b54'],
    accent: '#ff7b54',
    ink: '#53243a',
    hemi: ['#fff0e6', '#ffe0d2', 1.16],
    dir: ['#fff0dc', 2.5],
    exposure: 1.01,
  },
];

/* -------------------------------------------------------------------------- */
/*  Temáticas (60): sustantivos en plural cariñoso, lugar, sonido y acciones   */
/* -------------------------------------------------------------------------- */
function T(id, P, prep, place, sound, move, move2, decor, emoji, category, tag, hint) {
  const minor = new Set(['de', 'del', 'la', 'el', 'las', 'los', 'y', 'su', 'un', 'una']);
  const placeTitle = place
    .split(' ')
    .map((w) => (minor.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
  const soundName = sound.replace(/^¡/, '').replace(/!$/, '').replace(/(^|\s)([a-záéíóúüñ])/g, (m, a, b) => a + b.toUpperCase());
  return {
    id, P, p: P.toLowerCase(), prep, placeShort: place, placeTitle, placeUpper: `${prep} ${place}`.toUpperCase(),
    move, move2, moveTitle: move[0].toUpperCase() + move.slice(1), sound, soundName, soundUpper: sound.toUpperCase(),
    thumb: P.toUpperCase(), decor, emoji, category, tag, hint,
  };
}

export const TOPICS = [
  // ------------------------------- Animales (16) -------------------------------
  T('conejito', 'Conejitos', 'en', 'la pradera', '¡boing, boing!', 'saltan', 'bailan', 'hearts', '🐰', 'animales', 'conejitos', 'little bunnies hopping in a sunny meadow'),
  T('osito', 'Ositos', 'en', 'el bosque', '¡grr, grr!', 'caminan', 'bailan', 'stars', '🧸', 'animales', 'ositos', 'cuddly little bears walking in the forest'),
  T('pajarito', 'Pajaritos', 'en', 'el jardín', '¡pío, pío!', 'vuelan', 'cantan', 'notes', '🐦', 'animales', 'pajaritos', 'tiny birds singing in the garden'),
  T('patito', 'Patitos', 'en', 'el estanque', '¡cuac, cuac!', 'nadan', 'bailan', 'bubbles', '🐤', 'animales', 'patitos', 'happy little ducklings swimming in a pond'),
  T('gatito', 'Gatitos', 'en', 'la casita', '¡miau, miau!', 'juegan', 'saltan', 'hearts', '🐱', 'animales', 'gatitos', 'playful kittens playing at home'),
  T('perrito', 'Perritos', 'en', 'el parque', '¡guau, guau!', 'corren', 'saltan', 'sparkles', '🐶', 'animales', 'perritos', 'cheerful puppies running in the park'),
  T('ranita', 'Ranitas', 'en', 'la laguna', '¡croac, croac!', 'saltan', 'cantan', 'bubbles', '🐸', 'animales', 'ranitas', 'jumpy little frogs by the pond'),
  T('abejita', 'Abejitas', 'en', 'el jardín', '¡bzz, bzz!', 'vuelan', 'bailan', 'flowers', '🐝', 'animales', 'abejitas', 'busy little bees flying among flowers'),
  T('mariposa', 'Mariposas', 'entre', 'las flores', '¡flor, flor!', 'vuelan', 'giran', 'butterflies', '🦋', 'animales', 'mariposas', 'colorful butterflies dancing among flowers'),
  T('delfín', 'Delfines', 'en', 'el mar azul', '¡chap, chap!', 'nadan', 'saltan', 'bubbles', '🐬', 'animales', 'delfines', 'friendly dolphins jumping in the blue sea'),
  T('ballena', 'Ballenas', 'en', 'el mar', '¡fiuuu!', 'nadan', 'cantan', 'bubbles', '🐳', 'animales', 'ballenas', 'gentle whales singing in the ocean'),
  T('pingüino', 'Pingüinos', 'en', 'el hielo', '¡plis, plas!', 'caminan', 'bailan', 'snow', '🐧', 'animales', 'pingüinos', 'waddling penguins on the ice'),
  T('león', 'Leones', 'en', 'la sabana', '¡grrr, grrr!', 'corren', 'saltan', 'stars', '🦁', 'animales', 'leones', 'brave little lions in the savanna'),
  T('elefante', 'Elefantes', 'en', 'la selva', '¡brrr, brrr!', 'caminan', 'bailan', 'sparkles', '🐘', 'animales', 'elefantes', 'big friendly elephants in the jungle'),
  T('tortuga', 'Tortugas', 'en', 'la playa', '¡pasito, pasito!', 'caminan', 'nadan', 'bubbles', '🐢', 'animales', 'tortugas', 'slow and sweet turtles at the beach'),
  T('dinosaurio', 'Dinosaurios', 'en', 'el valle', '¡roar, roar!', 'rugen', 'bailan', 'stars', '🦕', 'animales', 'dinosaurios', 'funny friendly dinosaurs in a green valley'),
  // -------------------------- Fantasía y espacio (7) --------------------------
  T('dragón', 'Dragones', 'en', 'el castillo', '¡fush, fush!', 'vuelan', 'rugen', 'sparkles', '🐉', 'fantasía', 'dragones', 'tiny friendly dragons flying around a castle'),
  T('hadita', 'Haditas', 'en', 'el jardín mágico', '¡ting, ting!', 'vuelan', 'bailan', 'sparkles', '🧚', 'fantasía', 'haditas', 'magical little fairies in an enchanted garden'),
  T('unicornio', 'Unicornios', 'en', 'el bosque mágico', '¡tralalá!', 'galopan', 'saltan', 'stars', '🦄', 'fantasía', 'unicornios', 'sparkly unicorns in a magical forest'),
  T('robotito', 'Robotitos', 'en', 'el taller', '¡bip, bip!', 'giran', 'bailan', 'sparkles', '🤖', 'fantasía', 'robotitos', 'cheerful little robots dancing in a workshop'),
  T('cohete', 'Cohetes', 'en', 'el espacio', '¡zoom, zoom!', 'viajan', 'giran', 'stars', '🚀', 'espacio', 'cohetes', 'happy rockets zooming through space'),
  T('planeta', 'Planetas', 'en', 'el cielo', '¡gira, gira!', 'giran', 'brillan', 'stars', '🪐', 'espacio', 'planetas', 'colorful planets spinning in the sky'),
  T('monstruito', 'Monstruitos', 'en', 'su cuarto', '¡bú, bú!', 'saltan', 'bailan', 'hearts', '👾', 'fantasía', 'monstruitos', 'silly friendly little monsters playing in a bedroom'),
  // ------------------------------ Naturaleza (11) -----------------------------
  T('florecita', 'Florecitas', 'en', 'el jardín', '¡pop, pop!', 'crecen', 'bailan', 'flowers', '🌸', 'naturaleza', 'florecitas', 'pretty flowers growing in the garden'),
  T('arbolito', 'Arbolitos', 'en', 'el bosque', '¡shhh, shhh!', 'se mecen', 'bailan', 'leaves', '🌳', 'naturaleza', 'arbolitos', 'little trees swaying in the forest breeze'),
  T('hojita', 'Hojitas', 'en', 'el otoño', '¡fru, fru!', 'giran', 'bailan', 'leaves', '🍂', 'naturaleza', 'hojitas', 'autumn leaves twirling in the wind'),
  T('estrellita', 'Estrellitas', 'en', 'el cielo', '¡tin, tin!', 'brillan', 'giran', 'stars', '⭐', 'naturaleza', 'estrellitas', 'twinkling little stars in the night sky'),
  T('lunita', 'Lunitas', 'en', 'el cielo', '¡shhh, shhh!', 'brillan', 'sueñan', 'stars', '🌙', 'naturaleza', 'lunitas', 'sweet sleepy moons shining at night'),
  T('solecito', 'Solecitos', 'en', 'el cielo', '¡ray, ray!', 'brillan', 'saltan', 'sparkles', '☀️', 'naturaleza', 'solecitos', 'warm smiling little suns in the sky'),
  T('nubecita', 'Nubecitas', 'en', 'el cielo', '¡flu, flu!', 'viajan', 'juegan', 'bubbles', '☁️', 'naturaleza', 'nubecitas', 'fluffy little clouds sailing across the sky'),
  T('gotita', 'Gotitas', 'en', 'la lluvia', '¡plip, plip!', 'saltan', 'cantan', 'bubbles', '💧', 'naturaleza', 'gotitas', 'happy little raindrops dancing in the rain'),
  T('copito', 'Copitos', 'en', 'el invierno', '¡pluf, pluf!', 'bailan', 'vuelan', 'snow', '❄️', 'naturaleza', 'copitos de nieve', 'soft little snowflakes floating in winter'),
  T('olita', 'Olitas', 'en', 'la playa', '¡chap, chap!', 'juegan', 'cantan', 'bubbles', '🌊', 'naturaleza', 'olitas', 'playful little waves at the beach'),
  T('colores', 'Colores', 'en', 'la paleta', '¡zas, zas!', 'brillan', 'bailan', 'sparkles', '🎨', 'naturaleza', 'colores', 'bright colors dancing on a painter palette'),
  // -------------------------- Formas, globos y juguetes (8) --------------------------
  T('globito', 'Globitos', 'en', 'la fiesta', '¡pop, pop!', 'vuelan', 'giran', 'hearts', '🎈', 'juguetes', 'globitos', 'cheerful balloons floating at a party'),
  T('burbujita', 'Burbujitas', 'en', 'el aire', '¡blup, blup!', 'vuelan', 'brillan', 'bubbles', '🫧', 'juguetes', 'burbujitas', 'soap bubbles floating and shining in the air'),
  T('crayón', 'Crayones', 'en', 'la mesita', '¡traza, traza!', 'pintan', 'bailan', 'flowers', '🖍️', 'juguetes', 'crayones', 'colorful crayons drawing on a little table'),
  T('círculo', 'Círculos', 'en', 'el pizarrón', '¡rueda, rueda!', 'giran', 'ruedan', 'sparkles', '⭕', 'formas', 'círculos', 'round circles spinning on a board'),
  T('cuadradito', 'Cuadraditos', 'en', 'la casita', '¡plis, plas!', 'saltan', 'giran', 'sparkles', '🟦', 'formas', 'cuadraditos', 'little squares jumping around a house'),
  T('triángulo', 'Triángulos', 'en', 'el taller', '¡tris, tras!', 'giran', 'cantan', 'sparkles', '🔺', 'formas', 'triángulos', 'happy triangles singing in a workshop'),
  T('corazón', 'Corazones', 'en', 'el pecho', '¡tuc, tuc!', 'laten', 'brillan', 'hearts', '❤️', 'formas', 'corazones', 'sweet little hearts beating with love'),
  T('trompito', 'Trompitos', 'en', 'el parque', '¡zumba, zumba!', 'giran', 'bailan', 'notes', '🪀', 'juguetes', 'trompitos', 'spinning tops whirling in the park'),
  // ----------------------- Cuerpo, rutinas y emociones (12) -----------------------
  T('manitas', 'Manitas', 'en', 'el aula', '¡clap, clap!', 'aplauden', 'bailan', 'notes', '👐', 'cuerpo', 'manitas', 'little hands clapping and waving'),
  T('piececitos', 'Piececitos', 'en', 'el parque', '¡pum, pum!', 'saltan', 'corren', 'notes', '🦶', 'cuerpo', 'piececitos', 'little feet jumping and running'),
  T('ojitos', 'Ojitos', 'en', 'la carita', '¡guiño, guiño!', 'brillan', 'sueñan', 'stars', '👀', 'cuerpo', 'ojitos', 'bright little eyes winking and shining'),
  T('sonrisa', 'Sonrisas', 'en', 'la carita', '¡ja, ja, já!', 'brillan', 'cantan', 'hearts', '😊', 'cuerpo', 'sonrisas', 'happy smiles shining on little faces'),
  T('cepillo', 'Cepillos', 'en', 'el baño', '¡chaca, chaca!', 'bailan', 'giran', 'bubbles', '🪥', 'rutinas', 'cepillos', 'toothbrushes dancing in the bathroom'),
  T('jabón', 'Jabones', 'en', 'la bañera', '¡blup, blup!', 'flotan', 'bailan', 'bubbles', '🧼', 'rutinas', 'jabones', 'soap bars floating and making bubbles'),
  T('pijama', 'Pijamas', 'en', 'la habitación', '¡a dormir!', 'sueñan', 'bailan', 'stars', '🛌', 'rutinas', 'pijamas', 'cozy pajamas getting ready for bedtime'),
  T('almohada', 'Almohadas', 'en', 'la camita', '¡puf, puf!', 'sueñan', 'cantan', 'stars', '🛏️', 'rutinas', 'almohadas', 'soft pillows dreaming on a cozy bed'),
  T('abrazo', 'Abrazos', 'en', 'la casita', '¡achuchón!', 'vuelan', 'giran', 'hearts', '🤗', 'emociones', 'abrazos', 'warm hugs flying around the house'),
  T('besito', 'Besitos', 'en', 'el viento', '¡muac, muac!', 'vuelan', 'giran', 'hearts', '😘', 'emociones', 'besitos', 'little kisses flying in the wind'),
  T('risa', 'Risas', 'en', 'el jardín', '¡jaja, jaja!', 'saltan', 'cantan', 'notes', '😄', 'emociones', 'risas', 'joyful laughter bouncing through the garden'),
  T('amigo', 'Amigos', 'en', 'el parque', '¡hola, hola!', 'juegan', 'cantan', 'hearts', '🤝', 'emociones', 'amigos', 'friends playing and singing together in the park'),
  // --------------------------------- Comida (6) ---------------------------------
  T('manzana', 'Manzanas', 'en', 'la canasta', '¡crunch, crunch!', 'ruedan', 'bailan', 'flowers', '🍎', 'comida', 'manzanas', 'crunchy apples rolling from a basket'),
  T('plátano', 'Plátanos', 'en', 'la frutería', '¡ñam, ñam!', 'bailan', 'saltan', 'notes', '🍌', 'comida', 'plátanos', 'happy bananas dancing at the fruit shop'),
  T('fresita', 'Fresitas', 'en', 'la huerta', '¡ñam, ñam!', 'brillan', 'cantan', 'hearts', '🍓', 'comida', 'fresitas', 'sweet strawberries growing in the orchard'),
  T('sopita', 'Sopitas', 'en', 'la cocina', '¡glup, glup!', 'bailan', 'cantan', 'bubbles', '🍲', 'comida', 'sopitas', 'warm little soups dancing in the kitchen'),
  T('panecito', 'Panecitos', 'en', 'la panadería', '¡ñam, ñam!', 'saltan', 'bailan', 'hearts', '🥖', 'comida', 'panecitos', 'fresh little bread rolls hopping from the bakery'),
  T('heladito', 'Heladitos', 'en', 'el parque', '¡brrr, qué rico!', 'giran', 'brillan', 'sparkles', '🍦', 'comida', 'heladitos', 'colorful ice creams twirling in the park'),
];

/* -------------------------------------------------------------------------- */
/*  Puente interactivo común (cuenta, aplaude, congela)                       */
/* -------------------------------------------------------------------------- */
export const BRIDGE_FIXED = [
  'Uno, dos, tres, cuenta conmigo,',
  'uno, dos, tres, ¡salta conmigo!',
  'Aplaude fuerte: ¡clac, clac, clac!',
  'Y ahora quietos... ¡a congelar!',
];

/* -------------------------------------------------------------------------- */
/*  6 plantillas de canción (30 líneas cantadas cada una)                     */
/* -------------------------------------------------------------------------- */
const BLUEPRINTS = [
  {
    id: 'aventura',
    name: 'Aventura',
    titleBase: (t) => `${t.P} ${t.prep} ${t.placeTitle}`,
    songTitle: (t) => `${t.P} ${t.prep} ${t.placeTitle}`,
    hook: (t) => `¡Hoy ${t.P} ${t.move} sin parar y nos invitan a cantar!`,
    verse1: [
      'Temprano brilla el sol,',
      '{PLACE} hay mucha ilusión,',
      '{P} {MOVE} sin parar,',
      'y empiezan a cantar.',
    ],
    chorus: [
      '{p} de aquí y allá,',
      '{SOUND} al saltar.',
      'Lumi y Toto te invitan ya',
      '¡a cantar y a soñar!',
    ],
    verse2: [
      'Con su magia y su color,',
      '{PLACE} todo es mejor.',
      'Si los llamas con amor,',
      '{SOUND} ¡qué emoción!',
    ],
    bridgeExtra: ['{P} brillan con el sol,', '¡todos juntos, corazón!'],
    outro: [
      'Adiós, adiós, {p},',
      '{SOUND} al anochecer,',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: t.thumb, small: t.placeUpper }),
    search: (t) => `${t.P.toLowerCase()} ${t.prep} ${t.placeShort}`,
  },
  {
    id: 'baile',
    name: 'Baile',
    titleBase: (t) => `El Baile de ${t.P}`,
    songTitle: (t) => `El Baile de ${t.P}`,
    hook: (t) => `¡Esta tarde hay fiesta y baile con ${t.P}!`,
    verse1: [
      'Esta tarde hay fiesta ya,',
      '{PLACE} se oye cantar.',
      '{P} {MOVE2} sin parar,',
      'y no paran de soñar.',
    ],
    chorus: [
      '¡A bailar, a bailar,',
      '{p} van al compás!',
      'Lumi y Toto a tu lado,',
      '¡mueve el cuerpo y canta más!',
    ],
    verse2: [
      'Gira, gira sin cesar,',
      '{SOUND} se oye al cantar,',
      '{P} {MOVE} sin parar,',
      '¡qué manera de jugar!',
    ],
    bridgeExtra: ['Palmaditas al compás,', '¡otra vez, y una más!'],
    outro: [
      'Adiós, adiós, {p},',
      '¡hasta la próxima canción!',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: '¡A BAILAR!', small: t.thumb }),
    search: (t) => `baile ${t.P.toLowerCase()}`,
  },
  {
    id: 'sonidos',
    name: 'Sonidos',
    titleBase: (t) => `¡${t.soundName}! La Canción de ${t.P}`,
    songTitle: (t) => `La Canción de ${t.P}`,
    hook: (t) => `¡Escucha! ${t.sound} ¿Quién canta hoy? ¡${t.P}!`,
    verse1: [
      'Presta mucha atención,',
      '{PLACE} hay una canción.',
      '{SOUND} suena sin cesar,',
      '{P} {MOVE} sin parar.',
    ],
    chorus: [
      '{SOUND} suena aquí,',
      '{SOUND} suena allá,',
      'Lumi y Toto cantan hoy',
      '¡y la fiesta empieza ya!',
    ],
    verse2: [
      'Suena fuerte, suena bien,',
      'como un juego de vaivén.',
      '{P} responden también,',
      '{SOUND} una y otra vez.',
    ],
    bridgeExtra: ['Suave, suave, muy bajito,', '¡otra vez con mucho ritmo!'],
    outro: [
      'Adiós, adiós, {p},',
      '{SOUND} por última vez.',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: t.soundUpper, small: t.thumb }),
    search: (t) => `sonidos ${t.sound.replace(/[¡!]/g, '')} ${t.P.toLowerCase()}`,
  },
  {
    id: 'colores',
    name: 'Colores',
    titleBase: (t) => `${t.P} de Colores`,
    songTitle: (t) => `${t.P} de Colores`,
    hook: (t) => `¡Un montón de colores para pintar y cantar con ${t.P}!`,
    verse1: [
      'Con un poquito de color,',
      '{PLACE} todo brilla mejor.',
      '{P} pintan con ilusión,',
      'y contagian su emoción.',
    ],
    chorus: [
      '{p} de mil colores,',
      '{SOUND} con mucho amor,',
      'Lumi y Toto pintan hoy',
      '¡un arcoíris de emoción!',
    ],
    verse2: [
      'Rojo, verde y amarillo,',
      'brillan como un caramelo.',
      '{P} pintan un jardín',
      'con pinceles de algodón.',
    ],
    bridgeExtra: ['Un pincel y mucho amor,', '¡un dibujo de color!'],
    outro: [
      'Adiós, adiós, {p},',
      'pintan todo de color.',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: t.thumb, small: '¡DE COLORES!' }),
    search: (t) => `${t.P.toLowerCase()} de colores pintar` ,
  },
  {
    id: 'amistad',
    name: 'Amistad',
    titleBase: (t) => `${t.P} y la Amistad`,
    songTitle: (t) => `${t.P} y la Amistad`,
    hook: (t) => `¡Un abrazo gigante y una canción para compartir con ${t.P}!`,
    verse1: [
      'Cuando alguien necesita ayuda,',
      '{P} llegan sin demora.',
      'Comparten juegos y risas,',
      '{SOUND} a toda hora.',
    ],
    chorus: [
      'Un abrazo y un cantar,',
      '{P} te pueden alegrar.',
      'Lumi y Toto van contigo,',
      '¡nunca dejes de soñar!',
    ],
    verse2: [
      'Si estás triste, ven aquí,',
      '{SOUND} suena para ti.',
      'Con caricias y canciones,',
      'alegramos los rincones.',
    ],
    bridgeExtra: ['Una sonrisa y un amigo,', '¡siempre cuentan contigo!'],
    outro: [
      'Adiós, adiós, {p},',
      'gracias por venir a cantar.',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: '¡AMIGOS!', small: t.thumb }),
    search: (t) => `amistad amigos ${t.P.toLowerCase()}`,
  },
  {
    id: 'suenos',
    name: 'Sueños',
    titleBase: (t) => `El Sueño de ${t.P}`,
    songTitle: (t) => `El Sueño de ${t.P}`,
    hook: (t) => `¡Cierra los ojitos y sueña con ${t.P}!`,
    verse1: [
      'Cuando el sol ya se escondió,',
      '{PLACE} la magia llegó.',
      '{P} {MOVE2} con ilusión,',
      '{SOUND} al corazón.',
    ],
    chorus: [
      'A soñar, a soñar,',
      '{p} quieren cantar.',
      'Lumi y Toto a tu lado,',
      '¡te acompañan a soñar!',
    ],
    verse2: [
      'Una estrella, un corazón,',
      '{SOUND} con ilusión.',
      '{P} {MOVE} sin parar,',
      '{PLACE} hasta el final.',
    ],
    bridgeExtra: ['Cierra fuerte los ojitos,', '¡y sonríe un poquito!'],
    outro: [
      'Adiós, adiós, {p},',
      'que los sueños brillen ya.',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: '¡A SOÑAR!', small: t.thumb }),
    search: (t) => `sueños dormir ${t.P.toLowerCase()}`,
  },
  {
    id: 'arrullo',
    name: 'Arrullo',
    titleBase: (t) => `Arrullo de ${t.P}`,
    songTitle: (t) => `Arrullo de ${t.P}`,
    hook: (t) => `¡Cierra los ojitos, que ${t.P} te cantan para dormir!`,
    verse1: [
      'Duérmete ya, {p},',
      'cierra tus ojitos,',
      '{PLACE} ya se durmió,',
      '{SOUND} te va a arropir.',
    ],
    chorus: [
      'Duérmete, duérmete,',
      '{p} quieren soñar,',
      'Lumi y Toto te arropan,',
      '¡ya es hora de descansar!',
    ],
    verse2: [
      'La luna ya brilló,',
      '{SOUND} te va a cantar,',
      '{P} se quietaron ya,',
      '{PLACE} hasta el amanecer.',
    ],
    bridgeExtra: ['Shhh, shhh, muy bajito,', '¡ya casi se durmió todo!'],
    outro: [
      'Adiós, adiós, {p},',
      'que los sueños brillen ya,',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: '¡DURMIR!', small: t.thumb }),
    search: (t) => `arrullo dormir ${t.P.toLowerCase()}`,
  },
  {
    id: 'fiesta',
    name: 'Fiesta',
    titleBase: (t) => `Fiesta con ${t.P}`,
    songTitle: (t) => `Fiesta con ${t.P}`,
    hook: (t) => `¡Fiesta grande con ${t.P}, que el baile no se para!`,
    verse1: [
      '¡Toca la música ya,',
      '{PLACE} se va a encender,',
      '{P} {MOVE2} sin parar,',
      '{SOUND} a todo volumen!',
    ],
    chorus: [
      '¡A bailar, a bailar,',
      '{p} van al compás!',
      'Lumi y Toto a tu lado,',
      '¡mueve el cuerpo y salta más!',
    ],
    verse2: [
      'Gira, gira sin cesar,',
      '{SOUND} se oye al cantar,',
      '{P} {MOVE} sin parar,',
      '¡qué manera de jugar!',
    ],
    bridgeExtra: ['Palmaditas al compás,', '¡otra vez, y una más!'],
    outro: [
      'Adiós, adiós, {p},',
      '¡hasta la próxima fiesta!',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: '¡FIESTA!', small: t.thumb }),
    search: (t) => `fiesta baile ${t.P.toLowerCase()}`,
  },
  {
    id: 'cuento',
    name: 'Cuento',
    titleBase: (t) => `El Cuento de ${t.P}`,
    songTitle: (t) => `El Cuento de ${t.P}`,
    hook: (t) => `¡Escucha el cuento de ${t.P}, que está por empezar!`,
    verse1: [
      'Érase una vez, {p},',
      '{PLACE} vivía feliz,',
      '{P} {MOVE} sin parar,',
      '{SOUND} les iba a contar.',
    ],
    chorus: [
      'Cuento, cuento, cantar,',
      '{p} quieren narrar,',
      'Lumi y Toto te lo cuentan,',
      '¡abre bien los ojitos para escuchar!',
    ],
    verse2: [
      'Había una vez un lugar,',
      '{SOUND} con mucho color,',
      '{P} {MOVE} sin parar,',
      '{PLACE} lleno de valor.',
    ],
    bridgeExtra: ['Y colorín colorado,', 'este cuento se ha terminado.'],
    outro: [
      'Adiós, adiós, {p},',
      'hasta el próximo cuento ya,',
      'Lumi y Toto muy contentos',
      'te mandan besos al viento.',
    ],
    thumb: (t) => ({ big: '¡CUENTO!', small: t.thumb }),
    search: (t) => `cuento historia ${t.P.toLowerCase()}`,
  },
];

export const CATEGORY_LABEL = {
  animales: 'Animales',
  'fantasía': 'Fantasía',
  espacio: 'Espacio',
  naturaleza: 'Naturaleza',
  juguetes: 'Juguetes',
  formas: 'Formas',
  cuerpo: 'Cuerpo',
  rutinas: 'Rutinas',
  emociones: 'Emociones',
  comida: 'Comida',
};

/* -------------------------------------------------------------------------- */
/*  Utilidades                                                                */
/* -------------------------------------------------------------------------- */
function round2(n) { return Math.round(n * 100) / 100; }

function fillLine(template, t) {
  const line = template
    .replaceAll('{P}', t.P)
    .replaceAll('{p}', t.p)
    .replaceAll('{PLACE}', `${t.prep} ${t.placeShort}`)
    .replaceAll('{SOUND}', t.sound)
    .replaceAll('{MOVE2}', t.move2)
    .replaceAll('{MOVE}', t.move);
  return line.replace(/^([¡¿]?)([a-záéíóúüñ])/, (m, mark, ch) => mark + ch.toUpperCase());
}

function datePlusDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function hashInt(...parts) {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return h >>> 0;
}

export function buildLyrics(episode) {
  const L = episode.lyrics;
  const blocks = [
    '[Intro]\n(instrumental: warm glockenspiel, ukulele and soft handclaps)',
    `[Verse 1]\n${L.verse1.join('\n')}`,
    `[Chorus]\n${L.chorus.join('\n')}`,
    `[Verse 2]\n${L.verse2.join('\n')}`,
    `[Chorus]\n${L.chorus.join('\n')}`,
    `[Bridge]\n${L.bridge.join('\n')}`,
    `[Chorus]\n${L.chorus.join('\n')}`,
    `[Outro]\n${L.outro.join('\n')}\n(warm instrumental outro, gentle glockenspiel and ukulele fade out)`,
  ];
  return blocks.join('\n\n');
}

export function buildTags(episode, topic) {
  const cat = CATEGORY_LABEL[topic.category] ?? topic.category;
  const tags = [
    'Lumi y Toto',
    'canciones infantiles',
    'canción infantil original',
    `canciones para niños`,
    `música para niños`,
    `dibujos animados para niños`,
    `${topic.tag}`,
    `${cat.toLowerCase()} para niños`,
    'aprender cantando',
    'canciones en español',
    'preescolar',
    'bebés y niños',
    `canción de ${topic.tag}`,
    episode.blueprintName.toLowerCase(),
    `${topic.emoji} ${topic.tag}`,
  ];
  // YouTube: etiquetas ≤ 500 caracteres en total.
  const out = [];
  let len = 0;
  for (const tag of tags) {
    const clean = tag.replace(/[<>]/g, '').slice(0, 40);
    const add = (out.length ? 1 : 0) + clean.length;
    if (len + add > 470) continue;
    out.push(clean);
    len += add;
  }
  return out;
}

function pad2(n) { return String(n).padStart(2, '0'); }

/* -------------------------------------------------------------------------- */
/*  Construcción del catálogo                                                 */
/* -------------------------------------------------------------------------- */
export function buildCatalog() {
  if (TOPICS.length !== 60) throw new Error(`Se esperaban 60 temáticas y hay ${TOPICS.length}`);
  const episodes = [];
  const usedTitles = new Set();
  const usedSongTitles = new Set();
  const episodesPerTopic = (DAYS * SLOTS.length) / TOPICS.length;
  if (!Number.isInteger(episodesPerTopic)) throw new Error('DAYS × SLOTS debe ser divisible entre 60');

  for (let dayIndex = 0; dayIndex < DAYS; dayIndex++) {
    const date = datePlusDays(START_DATE, dayIndex);
    for (let slotIndex = 0; slotIndex < SLOTS.length; slotIndex++) {
      const index = dayIndex * SLOTS.length + slotIndex;
      const slot = SLOTS[slotIndex];
      const topic = TOPICS[index % TOPICS.length];
      const pass = index % BLUEPRINTS.length;
      const bp = BLUEPRINTS[pass];
      const mood = MOODS[(dayIndex + slotIndex * 4 + topic.P.length + pass * 3) % MOODS.length];
      const seed = 1000 + (hashInt('lumi', topic.id, bp.id, date, slot.id) % 900000);

      const verse1 = bp.verse1.map((l) => fillLine(l, topic));
      const chorus = bp.chorus.map((l) => fillLine(l, topic));
      const verse2 = bp.verse2.map((l) => fillLine(l, topic));
      const bridge = [...BRIDGE_FIXED, ...bp.bridgeExtra.map((l) => fillLine(l, topic))];
      const outro = bp.outro.map((l) => fillLine(l, topic));
      const bridgeExtra = bp.bridgeExtra.map((l) => fillLine(l, topic));

      let baseSongTitle = bp.songTitle(topic);
      let songTitle = baseSongTitle;
      let songCounter = 1;
      while (usedSongTitles.has(songTitle)) {
        songCounter++;
        songTitle = baseSongTitle + ` (${songCounter})`;
      }
      usedSongTitles.add(songTitle);
      const dateCompact = date.replaceAll('-', '');
      const id = `ep-${pad2(dayIndex + 1)}-${slot.id}`;
      const slug = `${dateCompact}-${slot.id}-${bp.id}-${topic.id}`;

      let baseTitle = `${bp.titleBase(topic)} ${topic.emoji}`;
      let videoTitle = `${baseTitle} | Lumi y Toto`;
      if (videoTitle.length + ' | Canciones Infantiles'.length <= 100) videoTitle += ' | Canciones Infantiles';
      if (videoTitle.length > 100) videoTitle = `${baseTitle} | Lumi y Toto`.slice(0, 100);
      // Asegurar unicidad del título: agregar sufijo si ya existe
      let titleCounter = 1;
      let finalVideoTitle = videoTitle;
      while (usedTitles.has(finalVideoTitle)) {
        titleCounter++;
        const suf = ` (${titleCounter})`;
        finalVideoTitle = baseTitle + suf + ' | Lumi y Toto | Canciones Infantiles';
        if (finalVideoTitle.length > 100) {
          finalVideoTitle = (baseTitle.slice(0, 90 - suf.length) + suf + ' | Lumi y Toto').slice(0, 100);
        }
      }
      usedTitles.add(finalVideoTitle);
      videoTitle = finalVideoTitle;
      const thumb = bp.thumb(topic);

      const category = CATEGORY_LABEL[topic.category] ?? 'Infantil';
      const lyricsBlock = [
        '🎤 LETRA',
        '',
        'Verso 1:',
        ...verse1,
        '',
        'Coro:',
        ...chorus,
        '',
        'Verso 2:',
        ...verse2,
        '',
        'Puente:',
        ...bridge,
        '',
        'Outro:',
        ...outro,
      ].join('\n');

      const description = [
        `¡Hola, familias! 👋 ${bp.hook(topic)}`,
        '',
        `En este video, Lumi y Toto cantan «${songTitle}», una canción infantil original en español para niños de 2 a 5 años.`,
        '',
        `✨ ${topic.emoji} Tema: ${topic.tag} (${category})`,
        '✨ Letra sencilla y pegadiza para cantar en familia',
        '✨ Colores, movimiento y mucho ritmo para bailar',
        '',
        lyricsBlock,
        '',
        '🎵 Música y voz generadas con IA; personajes, animación 3D y miniaturas originales creados con Three.js.',
        '🔔 Suscríbete al canal “Lumi y Toto – Canciones Infantiles” y activa la campanita para no perderte las aventuras de Lumi y Toto.',
        '',
        `#LumiYToto #CancionesInfantiles #CanciónInfantil #${topic.tag.replace(/\s+/g, '').replace(/[^a-zA-Z0-9ÁÉÍÓÚÜÑáéíóúüñ]/g, '')} #Niños`,
      ].join('\n');

      const episode = {
        id,
        index,
        slug,
        day: dayIndex + 1,
        date,
        slot: slot.id,
        slotLabel: slot.label,
        slotCron: slot.cron,
        topic: topic.id,
        topicTag: topic.tag,
        topicEmoji: topic.emoji,
        category,
        blueprint: bp.id,
        blueprintName: bp.name,
        mood: mood.id,
        decor: topic.decor,
        palette: mood,
        seed,
        songTitle,
        videoTitle,
        thumbnail: {
          big: thumb.big,
          small: thumb.small,
          corner: 'LUMI Y TOTO',
          eyebrow: 'CANCIÓN INFANTIL ORIGINAL',
          bigColor: mood.bubbles[0],
          smallColor: mood.bubbles[2],
        },
        lyrics: { verse1, chorus, verse2, bridge, outro },
        bridgeExtra,
        hook: bp.hook(topic),
        description,
        tags: buildTags({ blueprintName: bp.name }, topic),
        sectionLabels: {
          intro: 'Intro · Saludo',
          verse1: `Verso 1 · ${bp.name}`,
          chorus1: 'Coro · ¡A cantar!',
          verse2: 'Verso 2 · Nueva aventura',
          chorus2: 'Coro · ¡A bailar!',
          bridge: 'Puente · Cuenta, aplaude y congela',
          chorus3: 'Coro final · Fiesta',
          outro: 'Outro · Adiós',
        },
        endCard: {
          thanks: '¡Gracias por cantar con Lumi y Toto!',
          // Sin emoji: este texto se dibuja en el canvas del video (fuente Linux).
          sub: `${topic.tag} y besos al viento`,
          likeSubscribe: '¡No olvides darle like y suscribirte para más aventuras de Lumi y Toto!',
        },
      };

      // ---- Validaciones de contenido ----
      if (videoTitle.length > 100) throw new Error(`Título demasiado largo (${videoTitle.length}): ${videoTitle}`);
      if (description.length > 4900) throw new Error(`Descripción demasiado larga (${description.length}) en ${id}`);
      if (episode.tags.join(',').length > 480) throw new Error(`Tags demasiado largos en ${id}`);
      if (/\{[A-Z0-9]+\}/.test(JSON.stringify(episode.lyrics))) throw new Error(`Placeholder sin sustituir en ${id}`);
      for (const k of ['verse1', 'chorus', 'verse2', 'bridge', 'outro']) {
        if (!Array.isArray(episode.lyrics[k]) || !episode.lyrics[k].length) throw new Error(`Falta lyrics.${k} en ${id}`);
      }
      if (episode.lyrics.verse1.length !== 4 || episode.lyrics.chorus.length !== 4 || episode.lyrics.verse2.length !== 4 || episode.lyrics.bridge.length !== 6 || episode.lyrics.outro.length !== 4) {
        throw new Error(`Estructura de letra inesperada en ${id}`);
      }
      episodes.push(episode);
    }
  }

  // Sin IDs duplicados.
  const ids = new Set();
  for (const ep of episodes) {
    if (ids.has(ep.id)) throw new Error(`ID duplicado: ${ep.id}`);
    ids.add(ep.id);
  }

  return {
    version: 1,
    generatedAt: '2026-12-24',
    startDate: START_DATE,
    totalDays: DAYS,
    episodesPerDay: SLOTS.length,
    totalEpisodes: episodes.length,
    endDate: datePlusDays(START_DATE, DAYS - 1),
    slots: SLOTS,
    stylePrompt: STYLE_PROMPT,
    moods: MOODS.map((m) => m.id),
    blueprints: BLUEPRINTS.map((b) => ({ id: b.id, name: b.name })),
    topics: TOPICS.map((t) => ({ id: t.id, plural: t.P, emoji: t.emoji, category: t.category, decor: t.decor })),
    episodes,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const catalog = buildCatalog();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(catalog, null, 1) + '\n', 'utf8');
  const size = fs.statSync(OUT).size;
  console.log(`[catalog] ${catalog.totalEpisodes} episodios · ${catalog.totalDays} días · ${catalog.startDate} → ${catalog.endDate} · ${(size / 1024).toFixed(1)} KB`);
  console.log(`[catalog] escrito ${OUT}`);
  const sample = catalog.episodes[0];
  console.log('[catalog] ejemplo:', sample.id, '·', sample.videoTitle);
  console.log(buildLyrics(sample));
}
