// Base SQLite (module intégré à Node 22.13+). Recréée et remplie à chaque démarrage avec un jeu de données
// reproductible : 60 étudiants, 10 enseignants, 34 lieux, ~200 séances sans conflit de salle ni d'enseignant.
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const file = process.env.DB_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'borne.db');
export const db = new DatabaseSync(file);

db.exec(`
  DROP TABLE IF EXISTS users; DROP TABLE IF EXISTS rooms; DROP TABLE IF EXISTS seances;
  DROP TABLE IF EXISTS facilities; DROP TABLE IF EXISTS reports; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS events; DROP TABLE IF EXISTS bornes;
  CREATE TABLE users (card_id TEXT PRIMARY KEY, name TEXT, role TEXT, lang TEXT, access INTEGER);
  CREATE TABLE rooms (id TEXT PRIMARY KEY, name TEXT, building TEXT, floor INTEGER, node TEXT, type TEXT);
  CREATE TABLE seances (id INTEGER PRIMARY KEY, user_id TEXT, subject TEXT, room_id TEXT, start TEXT, end TEXT);
  CREATE TABLE facilities (id TEXT PRIMARY KEY, status TEXT DEFAULT 'ok');
  CREATE TABLE reports (id INTEGER PRIMARY KEY, kind TEXT, place TEXT, note TEXT, created TEXT);
  -- Session de trajet : créée par la borne, ouverte sur le téléphone via le QR code. pos = dernière balise RFID lue.
  CREATE TABLE sessions (id TEXT PRIMARY KEY, card_id TEXT, room_id TEXT, accessible INTEGER, lang TEXT, pos TEXT,
                         path TEXT DEFAULT '[]', rerouted INTEGER DEFAULT 0, mobile INTEGER DEFAULT 0, created TEXT);
  -- Bornes du campus : charge actuelle (0 à 5 personnes), accessibilité, distance depuis la borne B1
  CREATE TABLE bornes (id TEXT PRIMARY KEY, name TEXT, node TEXT, load INTEGER, accessible INTEGER, distance_m INTEGER);
  -- Journal des événements de capteurs reçus par le middleware (mesures de l'évaluation : volumes, délais de traitement)
  CREATE TABLE events (id INTEGER PRIMARY KEY, ts TEXT, source TEXT, topic TEXT, payload TEXT, latency_ms REAL);
`);

const fill = (sql, rows) => { const st = db.prepare(sql); rows.forEach(r => st.run(...r)); };

// Générateur pseudo-aléatoire reproductible (mulberry32) : mêmes données à chaque démarrage
let seed = 20261204;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];

// ---- Lieux ----
const rooms = [
  ['A101', 'Salle A101', 'A', 0, 'A0c', 'salle'], ['A102', 'Salle A102', 'A', 0, 'A0c', 'salle'], ['A103', 'Salle A103', 'A', 0, 'A0c', 'salle'],
  ['AMPHI1', 'Amphi 1', 'A', 0, 'A0c', 'amphi'],
  ['A201', 'Salle A201', 'A', 1, 'A1c', 'salle'], ['A202', 'Salle A202', 'A', 1, 'A1c', 'salle'], ['A203', 'Salle A203', 'A', 1, 'A1c', 'salle'],
  ['REV1', 'Salle de révision R1', 'A', 1, 'A1c', 'revision'], ['REV3', 'Salle de révision R3', 'A', 1, 'A1c', 'revision'],
  ['SCOL', 'Scolarité', 'A', 0, 'A0c', 'service'], ['INFO', 'Accueil et information', 'A', 0, 'A0', 'service'],
  ['ADM', 'Administration', 'B', 0, 'B0', 'service'], ['BUR', 'Bureau des enseignants', 'A', 1, 'A1c', 'service'],
  ['B01', 'Salle B01', 'B', 0, 'B0', 'salle'], ['B02', 'Salle B02', 'B', 0, 'B0', 'salle'], ['AMPHI2', 'Amphi 2', 'B', 0, 'B0', 'amphi'],
  ['B11', 'Salle B11', 'B', 1, 'B1c', 'salle'], ['B12', 'Salle B12', 'B', 1, 'B1c', 'salle'], ['B13', 'Salle B13', 'B', 1, 'B1c', 'salle'],
  ['B14', 'Salle B14', 'B', 1, 'B1c', 'salle'], ['B15', 'Salle B15', 'B', 1, 'B1c', 'salle'],
  ['REV2', 'Salle de révision R2', 'B', 1, 'B1c', 'revision'], ['REV4', 'Salle de révision R4', 'B', 1, 'B1c', 'revision'],
  ['BIB', 'Bibliothèque', 'B', 0, 'B0', 'service'], ['CAFET', 'Cafétéria', 'B', 0, 'B0', 'service'],
  ['C01', 'Salle C01', 'C', 0, 'C0', 'salle'], ['C02', 'Salle C02', 'C', 0, 'C0', 'salle'], ['AMPHI3', 'Amphi 3', 'C', 0, 'C0', 'amphi'],
  ['RESTO', 'Restaurant universitaire', 'C', 0, 'C0', 'service'], ['C11', 'Salle C11', 'C', 1, 'C1c', 'salle'], ['C12', 'Salle C12', 'C', 1, 'C1c', 'salle'],
  ['C21', 'Salle C21', 'C', 2, 'C2c', 'salle'], ['C22', 'Salle C22', 'C', 2, 'C2c', 'salle'], ['REV5', 'Salle de révision R5', 'C', 2, 'C2c', 'revision'],
];
fill('INSERT INTO rooms VALUES (?,?,?,?,?,?)', rooms);
fill('INSERT INTO bornes VALUES (?,?,?,?,?,?)', [
  ['B1', 'A (cette borne)', 'A0', 0, 1, 0], ['B2', 'B', 'B0', 1, 1, 30],
  ['B3', 'A étage', 'A1c', 4, 0, 25], ['B4', 'Bibliothèque', 'B0', 0, 1, 80],
]);
fill('INSERT INTO facilities (id) VALUES (?)', [['EA'], ['EB'], ['SA'], ['SB']]);

// ---- Utilisateurs ----
const FIRST = ['Amina', 'Sarra', 'Nour', 'Ines', 'Lina', 'Mariem', 'Yasmine', 'Rim', 'Salma', 'Eya', 'Ahmed', 'Mehdi', 'Omar',
  'Youssef', 'Karim', 'Slim', 'Walid', 'Hatem', 'Anis', 'Bilel', 'Rayan', 'Sami', 'Aymen', 'Fares'];
const LAST = ['Ben Salah', 'Trabelsi', 'Mansour', 'Gharbi', 'Jebali', 'Chaabane', 'Hamdi', 'Mejri', 'Bouzid', 'Khelifi',
  'Ayari', 'Sassi', 'Dridi', 'Ferchichi', 'Zouari', 'Ben Ali'];
const INTL = ['Mark Davis', 'Sofia Rossi', 'Liam Chen', 'Emma Martin', 'Noah Kim', 'Lucas Silva', 'Anna Petrova', 'Ravi Patel'];
const users = [
  ['ETU-001', 'Amina Ben Salah', 'etudiant', 'fr', 0], ['ETU-002', 'Mark Davis', 'etudiant', 'en', 0],
  ['ETU-003', 'Yassine Mansour', 'etudiant', 'fr', 1], // mobilité réduite
  ['PRO-001', 'Karim Trabelsi', 'prof', 'fr', 0],
];
const students = []; // étudiants générés, répartis en 6 groupes de TD
for (let i = 4; i <= 60; i++) {
  const intl = i % 7 === 0;
  const id = `ETU-${String(i).padStart(3, '0')}`;
  const name = intl ? INTL[(i / 7 - 1) % INTL.length] : `${pick(FIRST)} ${pick(LAST)}`;
  users.push([id, name, 'etudiant', intl ? 'en' : rnd() < 0.1 ? 'ar' : 'fr', rnd() < 0.08 ? 1 : 0]);
  students.push({ id, group: i % 6 });
}
const profIds = Array.from({ length: 10 }, (_, i) => `PRO-${String(i + 1).padStart(3, '0')}`);
for (let i = 2; i <= 10; i++) users.push([profIds[i - 1], `${pick(['Dr.', 'Pr.'])} ${pick(FIRST)} ${pick(LAST)}`, 'prof', 'fr', 0]);
fill('INSERT INTO users VALUES (?,?,?,?,?)', users);

// ---- Séances : 4 créneaux par jour, une salle et un enseignant par créneau et par groupe, sans conflit ----
const SLOTS = [['08:30', '10:00'], ['10:15', '11:45'], ['14:00', '15:30'], ['15:45', '17:15']];
const SUBJECTS = ['IHM pervasive', 'Programmation et IA', 'Réseaux', 'Test logiciel', 'Bases de données', 'Algorithmique',
  'Complexité', 'Systèmes d’exploitation', 'Analyse numérique', 'Génie logiciel', 'Sécurité informatique', 'Anglais technique'];
const rows = [
  // scénario de démonstration (inchangé)
  ['ETU-001', 'IHM pervasive', 'A101', '08:30', '10:00'], ['ETU-001', 'Programmation et IA', 'B12', '10:15', '11:45'], ['ETU-001', 'Réseaux', 'A201', '14:00', '15:30'],
  ['ETU-002', 'Programmation et IA', 'B12', '10:15', '11:45'], ['ETU-002', 'Réseaux', 'A201', '14:00', '15:30'],
  ['ETU-003', 'IHM pervasive', 'A101', '08:30', '10:00'], ['ETU-003', 'Programmation et IA', 'C21', '10:15', '11:45'],
  ['PRO-001', 'IHM pervasive', 'A101', '08:30', '10:00'], ['PRO-001', 'Programmation et IA', 'B12', '10:15', '11:45'],
  [null, 'Cours de groupe', 'B14', '10:00', '12:00'],
];
const busyRoom = new Set(['0|A101', '1|B12', '1|C21', '1|AMPHI1', '2|A201', '1|B14']);
const busyProf = new Set(['0|PRO-001', '1|PRO-001']);
const teachRooms = rooms.filter(r => ['salle', 'amphi'].includes(r[5])).map(r => r[0]);
for (let g = 0; g < 6; g++) {
  const members = students.filter(s => s.group === g).map(s => s.id);
  const used = new Set();
  SLOTS.forEach(([start, end], si) => {
    if (rnd() < 0.2) return; // créneau libre pour ce groupe
    const free = teachRooms.filter(r => !busyRoom.has(`${si}|${r}`));
    const prof = [...profIds.slice(g), ...profIds.slice(0, g)].find(p => !busyProf.has(`${si}|${p}`));
    if (!free.length || !prof) return;
    let subject = pick(SUBJECTS); while (used.has(subject)) subject = pick(SUBJECTS);
    const room = pick(free);
    used.add(subject); busyRoom.add(`${si}|${room}`); busyProf.add(`${si}|${prof}`);
    [...members, prof].forEach(u => rows.push([u, subject, room, start, end]));
  });
}
fill('INSERT INTO seances (user_id,subject,room_id,start,end) VALUES (?,?,?,?,?)', rows);

const n = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
console.log(`BD : ${n('users')} utilisateurs, ${n('rooms')} lieux, ${n('seances')} séances`);
