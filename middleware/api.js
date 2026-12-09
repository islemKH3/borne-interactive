// Client du backend de la borne (REST). Retourne null en cas d'erreur.
import { API } from './config.js';

const j = async (method, path, body) => {
  try {
    const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

export const api = {
  login: cardId => j('POST', '/api/login', { cardId }),
  time: async () => (await j('GET', '/api/now'))?.time ?? null,
  bornes: () => j('GET', '/api/bornes'),
  map: () => j('GET', '/api/map'),               // contient la liste des équipements hors service (out)
  sim: () => j('GET', '/api/sim'),                 // session en cours (utilisé par le simulateur de capteurs)
  beacon: (node, cardId) => j('POST', `/api/beacons/${node}/read`, { cardId }),
  facility: (id, status) => j('POST', `/api/facilities/${id}`, { status }),
  setClock: (time, speed) => j('POST', '/api/now', { time, speed }),
  createSession: b => j('POST', '/api/sessions', b),
  event: e => j('POST', '/api/events', e),
};
