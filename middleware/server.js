// Middleware : reçoit les événements des capteurs simulés (POST /event), exécute le moteur de contexte
// (interprétation + règles ECA) et diffuse l'état d'interface à la borne en temps réel (Server-Sent Events, GET /stream).
// Il parle au back (REST) pour lire profils, bornes, heure simulée et état des équipements, jamais à la base directement.
import http from 'node:http';
import { api } from './api.js';
import { PORT } from './config.js';
import { createEngine } from './engine.js';

const engine = createEngine({
  api, log: m => console.log(`[${new Date().toLocaleTimeString()}] ${m}`),
  presentMs: Number(process.env.PRESENT_MS || 3000), absentMs: Number(process.env.ABSENT_MS || 6000),
  confirmTtlMs: Number(process.env.CONFIRM_TTL_MS || 20000),
});

const clients = new Set();
let last = '';
const broadcast = () => {
  const body = JSON.stringify(engine.state());
  if (body === last) return;
  last = body;
  for (const c of clients) c.write(`data: ${body}\n\n`);
};

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
const json = (r, code, obj) => { r.writeHead(code, { ...CORS, 'Content-Type': 'application/json' }); r.end(JSON.stringify(obj)); };

http.createServer(async (q, r) => {
  if (q.method === 'OPTIONS') { r.writeHead(204, CORS); return r.end(); }
  if (q.url === '/stream') {
    r.writeHead(200, { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    r.write(`data: ${JSON.stringify(engine.state())}\n\n`);
    clients.add(r); q.on('close', () => clients.delete(r));
    return;
  }
  if (q.url === '/state') return json(r, 200, engine.state());
  if (q.url === '/event' && q.method === 'POST') {
    let body = '';
    q.on('data', c => { body += c; });
    q.on('end', async () => {
      try {
        const t0 = Date.now(), ev = JSON.parse(body);
        await engine.ingest(ev); broadcast(); json(r, 200, { ok: true });
        api.event({ source: 'capteur', topic: ev.type, payload: ev, latency_ms: Date.now() - t0 }); // mesures de l'évaluation
      } catch (e) { json(r, 400, { ok: false, error: e.message }); }
    });
    return;
  }
  json(r, 404, { error: 'not_found' });
}).listen(PORT, () => console.log(`Middleware : http://localhost:${PORT}  (flux /stream, événements POST /event, état /state)`));

// Boucle de fond : minuteries du moteur (présence), heure simulée et état des équipements relus au backend, liste des bornes
setInterval(() => { engine.tick(); broadcast(); }, 500);
setInterval(async () => {
  const t = await api.time(); if (t) engine.setClock(t);
  const m = await api.map(); if (m) engine.syncFacilities(m.out ?? []);
}, 1000);
const loadBornes = async () => { const b = await api.bornes(); if (b) engine.setBornes(b); };
loadBornes(); setInterval(loadBornes, 10000);
