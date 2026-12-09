import express from 'express';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { db } from './db.js';
import { findRoute, NODES, EDGES } from './graph.js';

const app = express();
app.use(express.json());

// Horloge de la borne : heure réelle par défaut.
// POST /api/now {time:"09:50", speed:30} fixe l'heure et la fait avancer (speed = minutes simulées par minute réelle :
// 0 figée, 1 temps réel, 60 = une minute simulée par seconde). {speed:30} ou {advance:5} (minutes) modifient l'heure
// courante sans la redéfinir. {time:null} revient à l'heure réelle.
let clock = null; // { base: minutes depuis minuit, since: ms, speed }
const minutes = () => {
  if (!clock) { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; }
  return (clock.base + (Date.now() - clock.since) / 60000 * clock.speed) % 1440;
};
const now = () => { const m = Math.floor(minutes()); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const clockState = () => ({ time: now(), simulated: !!clock, speed: clock?.speed ?? 1 });
const outNodes = () => db.prepare("SELECT id FROM facilities WHERE status='out'").all().map(r => r.id);

app.get('/api/now', (_q, r) => r.json(clockState()));
app.post('/api/now', (q, r) => {
  const { time, speed, advance } = q.body ?? {};
  const sp = Number.isFinite(speed) && speed >= 0 ? speed : null;
  if (/^\d\d:\d\d$/.test(time)) {
    const [h, m] = time.split(':').map(Number);
    clock = { base: h * 60 + m, since: Date.now(), speed: sp ?? 0 };
  } else if (sp !== null || Number.isFinite(advance)) {
    clock = { base: (minutes() + (advance || 0)) % 1440, since: Date.now(), speed: sp ?? clock?.speed ?? 1 };
  } else clock = null;
  refreshAll();
  r.json(clockState());
});

// Identification (carte NFC ou numéro saisi) : profil + séances du jour
app.post('/api/login', (q, r) => {
  const id = String(q.body?.cardId ?? '').trim().toUpperCase();
  const user = db.prepare('SELECT * FROM users WHERE card_id=?').get(id);
  if (!user) return r.status(404).json({ error: 'unknown_card' });
  const seances = db.prepare(`SELECT s.*, r.name AS room_name FROM seances s JOIN rooms r ON r.id=s.room_id
                              WHERE s.user_id=? ORDER BY s.start`).all(id);
  r.json({ id: user.card_id, name: user.name, role: user.role, lang: user.lang, access: !!user.access, seances });
});

app.get('/api/rooms', (_q, r) => r.json(db.prepare('SELECT * FROM rooms ORDER BY name').all()));

app.get('/api/rooms/free', (_q, r) => {
  const t = now();
  r.json(db.prepare(`SELECT r.*, (SELECT MIN(start) FROM seances s WHERE s.room_id=r.id AND s.start>?) AS free_until
    FROM rooms r WHERE r.type IN ('salle','revision')
    AND NOT EXISTS (SELECT 1 FROM seances s WHERE s.room_id=r.id AND s.start<=? AND s.end>?) ORDER BY r.name`).all(t, t, t));
});

app.get('/api/route', (q, r) => {
  const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(String(q.query.to));
  if (!room) return r.status(404).json({ error: 'unknown_room' });
  const route = findRoute(String(q.query.from || 'A0'), room.node, { accessible: q.query.accessible === '1', out: outNodes() });
  if (!route) return r.status(404).json({ error: 'no_route', room });
  r.json({ room, route });
});

app.get('/api/map', (_q, r) => r.json({ nodes: NODES, edges: EDGES, out: outNodes() }));

// Signalement : une panne d'ascenseur met l'équipement hors service et recalcule les trajets
const FACILITY = { elevator_a: 'EA', elevator_b: 'EB' };
app.post('/api/reports', (q, r) => {
  const { kind = 'other', place = '', note = '' } = q.body ?? {};
  db.prepare('INSERT INTO reports (kind,place,note,created) VALUES (?,?,?,?)').run(kind, place, note, new Date().toISOString());
  if (FACILITY[kind]) { db.prepare("UPDATE facilities SET status='out' WHERE id=?").run(FACILITY[kind]); refreshAll(); }
  r.json({ ok: true });
});
app.post('/api/facilities/:id', (q, r) => {
  db.prepare('UPDATE facilities SET status=? WHERE id=?').run(q.body?.status === 'out' ? 'out' : 'ok', q.params.id);
  refreshAll();
  r.json({ out: outNodes() });
});

app.get('/api/qr', async (q, r) => r.json({ dataUrl: await QRCode.toDataURL(String(q.query.text), { margin: 1, width: 300 }) }));

// Adresse du PC sur le réseau local : localhost n'a aucun sens pour un téléphone. HOST_IP=192.168.x.x force le choix.
const lanIp = () => {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, l]) =>
    l.filter(i => i.family === 'IPv4' && !i.internal).map(i => ({ name, ip: i.address })));
  const real = all.filter(i => !/virtual|vmware|vbox|vethernet|wsl|docker|bluetooth/i.test(i.name));
  return (real.find(i => i.ip.startsWith('192.168.')) ?? real[0] ?? all[0])?.ip ?? null;
};
app.get('/api/info', (_q, r) => r.json({ lan: lanIp() }));

// ---- Sessions de trajet : la borne en crée une, le QR code l'ouvre sur le téléphone (/m/<id>) ----
const START = 'A0'; // balise de la borne = point de départ
const VERTICAL = ['elevator', 'stairs'];
const lang = l => (['fr', 'en', 'ar'].includes(l) ? l : 'fr');
const streams = new Map(); // id de session -> flux SSE ouverts (téléphone, borne)
const getS = id => db.prepare('SELECT * FROM sessions WHERE id=?').get(String(id));
const roomOf = s => db.prepare('SELECT * FROM rooms WHERE id=?').get(s.room_id);
const routeOf = s => findRoute(s.pos, roomOf(s).node, { accessible: !!s.accessible, out: outNodes() });
const snapshot = s => ({
  id: s.id, time: now(), room: roomOf(s), lang: s.lang, accessible: !!s.accessible, pos: s.pos, tracked: !!s.card_id,
  mobile: !!s.mobile, rerouted: !!s.rerouted, arrived: s.pos === roomOf(s).node, route: routeOf(s), out: outNodes(),
});

function push(id) {
  const s = getS(id);
  if (!s) return;
  const msg = `data: ${JSON.stringify(snapshot(s))}\n\n`;
  streams.get(id)?.forEach(r => r.write(msg));
}

// Recalcule le trajet restant puis prévient les écrans. Si le nouveau chemin n'est plus la suite de l'ancien
// (équipement en panne, déviation), la session est marquée « recalculée ». silent : changement d'option voulu par l'utilisateur.
function refresh(id, silent = false) {
  const s = getS(id);
  if (!s) return;
  const route = routeOf(s);
  if (route) {
    const old = JSON.parse(s.path), rest = old.slice(Math.max(0, old.indexOf(s.pos)));
    const changed = !silent && old.length > 0 && route.path.join() !== rest.join();
    db.prepare('UPDATE sessions SET path=?, rerouted=? WHERE id=?').run(JSON.stringify(route.path), changed ? 1 : s.rerouted, id);
  }
  push(id);
}
const refreshAll = () => db.prepare('SELECT id FROM sessions').all().forEach(s => refresh(s.id));

app.post('/api/sessions', (q, r) => {
  const { to, accessible, lang: l, cardId } = q.body ?? {};
  const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(String(to));
  if (!room) return r.status(404).json({ error: 'unknown_room' });
  const id = randomBytes(3).toString('hex');
  db.prepare('INSERT INTO sessions (id,card_id,room_id,accessible,lang,pos,created) VALUES (?,?,?,?,?,?,?)')
    .run(id, cardId ? String(cardId) : null, room.id, accessible ? 1 : 0, lang(l), START, new Date().toISOString());
  refresh(id, true);
  r.json({ id });
});

// La borne change une option (sans escaliers, langue) : le téléphone suit en direct
app.post('/api/sessions/:id', (q, r) => {
  const s = getS(q.params.id);
  if (!s) return r.status(404).json({ error: 'unknown_session' });
  const { accessible = !!s.accessible, lang: l = s.lang } = q.body ?? {};
  db.prepare('UPDATE sessions SET accessible=?, lang=? WHERE id=?').run(accessible ? 1 : 0, lang(l), s.id);
  refresh(s.id, true);
  r.json({ ok: true });
});

// Flux d'événements (Server-Sent Events) : un instantané à chaque changement. ?phone=1 : c'est le téléphone qui s'est connecté.
app.get('/api/sessions/:id/events', (q, r) => {
  const id = q.params.id;
  if (!getS(id)) return r.status(404).end();
  r.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  r.flushHeaders();
  if (!streams.has(id)) streams.set(id, new Set());
  streams.get(id).add(r);
  r.on('close', () => streams.get(id).delete(r));
  if (q.query.phone) db.prepare('UPDATE sessions SET mobile=1 WHERE id=?').run(id);
  push(id);
});

// Lecture d'une balise RFID par une carte : le même appel viendrait d'un vrai lecteur. Seules les cartes sont suivies.
const log = []; // dernières lectures, la plus récente en premier
function readBeacon(node, s, card) {
  log.unshift({ time: now(), node, card, session: s?.id ?? null });
  log.length = Math.min(log.length, 30);
  if (!s) return;
  db.prepare('UPDATE sessions SET pos=? WHERE id=?').run(node, s.id);
  refresh(s.id);
}
app.post('/api/beacons/:node/read', (q, r) => {
  const node = q.params.node;
  if (!NODES[node]) return r.status(404).json({ error: 'unknown_beacon' });
  const card = String(q.body?.cardId ?? '').trim().toUpperCase();
  const s = db.prepare('SELECT * FROM sessions WHERE card_id=? ORDER BY rowid DESC LIMIT 1').get(card);
  readBeacon(node, s, card);
  r.json({ ok: !!s, session: s?.id ?? null });
});

// ---- Simulation ----
// État de la simulation (lu par le middleware et par le simulateur de capteurs) : heure, pannes, journal des balises, dernière session.
app.get('/api/sim', (_q, r) => {
  const s = db.prepare('SELECT * FROM sessions ORDER BY rowid DESC LIMIT 1').get();
  r.json({ ...clockState(), out: outNodes(), log, session: s ? { ...snapshot(s), card: s.card_id } : null });
});

app.get('/api/bornes', (_q, r) => r.json(db.prepare('SELECT * FROM bornes ORDER BY id').all()));

// ---- Mesures de l'évaluation (alimentées par le middleware) ----
// Journal des messages reçus par le middleware (événements de capteurs) et mesures simples pour l'évaluation (volumes, délais de traitement)
app.post('/api/events', (q, r) => {
  const { source = 'capteur', topic = '', payload = {}, latency_ms = null } = q.body ?? {};
  db.prepare('INSERT INTO events (ts,source,topic,payload,latency_ms) VALUES (?,?,?,?,?)')
    .run(new Date().toISOString(), source, topic, JSON.stringify(payload), latency_ms);
  r.json({ ok: true });
});
app.get('/api/events', (q, r) => r.json(db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(Math.min(Number(q.query.limit) || 50, 500))));
app.get('/api/metrics', (_q, r) => r.json({
  total: db.prepare('SELECT COUNT(*) AS n FROM events').get().n,
  latency_ms: db.prepare('SELECT ROUND(AVG(latency_ms),1) AS avg, MAX(latency_ms) AS max FROM events').get(),
  par_sujet: db.prepare('SELECT topic, COUNT(*) AS n, ROUND(AVG(latency_ms),1) AS avg_ms FROM events GROUP BY topic ORDER BY n DESC').all(),
}));
app.get('/api/stats', (_q, r) => r.json({
  users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n, rooms: db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n,
  seances: db.prepare('SELECT COUNT(*) AS n FROM seances').get().n, reports: db.prepare('SELECT COUNT(*) AS n FROM reports').get().n,
}));

// Chaque seconde : nouvel instantané si l'heure affichée a changé, sinon un signal pour garder les flux ouverts
let last = now();
setInterval(() => {
  const t = now();
  if (t !== last) { last = t; streams.forEach((_set, id) => push(id)); }
  else streams.forEach(set => set.forEach(r => r.write(': ping\n\n')));
}, 1000);

app.listen(3001, () => {
  console.log('API : http://localhost:3001');
  console.log(`Supervision : http://localhost:5173/context   |   téléphone (même Wi-Fi) : http://${lanIp() ?? '<IP du PC>'}:5173`);
});
