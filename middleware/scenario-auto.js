// DÉMONSTRATION 100 % AUTOMATIQUE (plan B, « npm run demo:auto ») : le simulateur joue aussi les clics de l’utilisateur. Version interactive : scenario.js (« npm run demo »).
// chaque scénario se termine par une fin de session : la borne se met en veille (écran éteint) avant le suivant.
// Chaque capteur n'envoie que des événements au middleware (présence, comptage, carte NFC, lecture de balise RFID, pannes...).
// Quand un scan du QR code est nécessaire (scénarios 2 et 4), le simulateur ouvre lui-même le lien du QR code (/m/<session>) dans le navigateur (plus de scan à faire).
// La question « Vous êtes bien dans le couloir A ? » (scénario 4) s'affiche uniquement sur le TÉLÉPHONE, jamais sur la borne.
// Avant : npm start, borne ouverte sur http://localhost:5173 ; ouvrir aussi /context pour voir les règles s'activer.
import { api } from './api.js';
import { PORT } from './config.js';
import { exec } from 'node:child_process';

const SCALE = Number(process.env.TIME_SCALE || 1);                       // 0.1 = dix fois plus vite (tests)
const EVERY = Number(process.env.EVERY_MS || 6000);                      // délai entre deux balises RFID
const NO_PHONE = process.env.NO_PHONE === '1';                           // tests uniquement : ne pas attendre le téléphone
const VERTICAL = ['EA', 'EB', 'SA', 'SB', 'EC', 'SC'];                   // ascenseurs et escaliers : pas de balise "palier"
const FRONT = process.env.FRONT_URL || 'http://localhost:5173';           // adresse de la borne : le lien du QR code est ouvert sur cette adresse
const SERVICE = process.env.SERVICE === 'scolarite' ? { q: 'Scolarité', id: 'SCOL' } : { q: 'Administration', id: 'ADM' }; // scénario 1 : service cherché par le visiteur

let total = 0;                                                           // durée programmée (hors attentes d'un scan ou d'une réponse), en ms
const wait = ms => { total += ms; return new Promise(r => setTimeout(r, ms * SCALE)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));                 // attente réelle (scan, réponse de l'utilisateur)
const say = m => console.log(m);
const ev = async e => {
  const r = await fetch(`http://localhost:${PORT}/event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(e) });
  if (!r.ok) throw new Error(`événement refusé : ${JSON.stringify(e)}`);
};
const state = () => fetch(`http://localhost:${PORT}/state`).then(r => r.json());
const crowd = async (list, every) => { for (const n of list) { await ev({ type: 'crowd', count: n }); await wait(every); } };
const approach = async ms => { await ev({ type: 'presence', distance: 1.5 }); await wait(ms); };
// Fin de session : la personne s'éloigne ; le middleware éteint l'écran après 6 s sans présence, puis le scénario suivant commence
const screenOff = async () => { await ev({ type: 'presence', distance: 5 }); for (let k = 0; k < 3; k++) await ev({ type: 'crowd', count: 0 }); await wait(9000); }; // 3 mesures à 0 : la moyenne glissante revient à une affluence faible
const starts = [];                                                        // durée programmée de chaque scénario
const scenario = async (n, title, detail) => {
  starts.push({ n, at: total });
  say(`\n[${String(Math.round(total / 1000)).padStart(3)} s] ===== Scénario ${n} : ${title} =====\n        ${detail}`);
  await ev({ type: 'scenario', name: `Scénario ${n} : ${title}` });
};
const durations = () => starts.map((x, i) => `S${x.n} ≈ ${Math.round(((starts[i + 1]?.at ?? total) - x.at) / 1000)} s`).join(', ');

// La personne suit l'itinéraire affiché sur son téléphone : on lit la prochaine balise du trajet, puis le lecteur RFID la signale.
const PLACE = { A0c: 'dans le couloir A', P: 'dans la cour', B0: 'dans le hall B', B0c: 'dans le couloir B', C0: 'dans le hall C', C2c: 'dans le couloir C (étage 2)' };
const nextNode = async () => ((await api.sim())?.session?.route?.path ?? []).slice(1).find(n => !VERTICAL.includes(n));

// Ouvre une adresse dans le navigateur par défaut du PC (nouvel onglet)
const openBrowser = url => exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`, () => {});

// Affiche un itinéraire sur la borne (clic simulé sur « Itinéraire »), puis ouvre AUTOMATIQUEMENT le lien du QR code (/m/<session>) dans le navigateur : plus de scan à faire
async function showRouteAndWaitScan(card, to, accessible, showMs = 0) {
  const before = (await api.sim())?.session?.id;
  await ev({ type: 'navigate', view: 'route', to });
  await wait(showMs);                                                    // la borne montre l'itinéraire et son QR code avant l'ouverture du lien
  if (NO_PHONE) { await sleep(300); await api.createSession({ cardId: card, to, accessible, lang: 'fr' }); return; }
  let s;
  while (!(s = (await api.sim())?.session) || s.id === before || s.card !== card) await sleep(500);   // la borne a créé la session du QR code
  const url = `${FRONT}/m/${s.id}`;
  say(`        Ouverture du lien du QR code dans le navigateur : ${url}`);
  openBrowser(url);
  for (let i = 1; ; i++) {
    const cur = (await api.sim())?.session;
    if (cur && cur.id === s.id && cur.mobile) break;                     // la page /m/<session> est ouverte : le « téléphone » est connecté
    if (i % 15 === 0) say(`        … le lien ne s’est pas ouvert : ouvrez-le à la main : ${url}`);
    await sleep(1000);
  }
  say('        Page du téléphone ouverte. Revenez à l’onglet de la borne (localhost) pour suivre la suite.');
  await wait(4000);
}

// Fin du trajet : la borne passe en veille, puis la page de la borne (localhost) est rouverte dans le navigateur, déjà en veille
async function backToBorne() {
  await screenOff();
  for (let i = 0; i < 60 && (await state()).ui.mode !== 'standby'; i++) await sleep(500);   // attend que l'écran soit bien en veille
  if (NO_PHONE) return;
  say(`        Retour à la borne (en veille) : ${FRONT}`);
  openBrowser(FRONT);
  await wait(5000);                                                      // laisse le temps à la page de s'afficher
}

async function walk(card, { outAfter = 0, lowAt = 0 } = {}) {
  for (let step = 1; step <= 16; step++) {
    const node = await nextNode();
    if (!node) { say('        Arrivée à destination.'); return; }
    const conf = step === lowAt ? 0.3 : 0.9;
    await ev({ type: 'position', node, confidence: conf, cardId: card });
    if (conf < 0.5) {
      say(`        Confiance faible du lecteur RFID : la question « Vous êtes bien ${PLACE[node] ?? 'à cet endroit'} ? » s’affiche sur le TÉLÉPHONE (pas sur la borne). Répondez Oui ou Non (sans réponse, la question expire seule au bout de 20 s).`);
      await sleep(5000);                                                 // laisse voir la question sur le téléphone, puis répond « Oui » automatiquement
      if ((await state()).ui.confirm) { say('        Réponse automatique : « Oui ».'); await ev({ type: 'user', action: 'confirm_position' }); }
      while ((await state()).ui.confirm) await sleep(500);
      await wait(3000);                                                  // le trajet se met à jour sur le téléphone après la réponse
    }
    if (outAfter && step === outAfter) { await wait(1500); say('        L’ascenseur B tombe en panne : le trajet est recalculé.'); await ev({ type: 'facility', id: 'EB', status: 'out' }); }
    await wait(EVERY);
  }
}

try { await state(); } catch { console.error(`Middleware injoignable (port ${PORT}) : lancez d'abord « npm start ».`); process.exit(1); }

say('État initial : 10:05, équipements en service, borne en veille.');
await ev({ type: 'reset' }); await ev({ type: 'presence', distance: 5 }); await wait(5000);

await scenario(1, 'visiteur', 'réveil, mode visiteur, recherche de la Scolarité ou de l’Administration, itinéraire et QR code affichés, fin de session et borne en veille');
await approach(6000);
await ev({ type: 'navigate', view: 'find', q: SERVICE.q }); await wait(8000);
await ev({ type: 'navigate', view: 'route', to: SERVICE.id }); await wait(3000);
await screenOff(); await ev({ type: 'navigate', view: 'home' });

await scenario(2, 'étudiant en fauteuil', 'carte, interface abaissée et texte agrandi, notification de séance, « Itinéraire », scan, guidage, panne de l’ascenseur, trajet recalculé, fin de session et borne en veille');
await approach(5000);
await ev({ type: 'card', cardId: 'ETU-003' }); await wait(10000);
await showRouteAndWaitScan('ETU-003', 'C21', true, 6000);
await walk('ETU-003', { outAfter: 2 });
await wait(8000); await backToBorne();

await scenario(3, 'étudiant international', 'carte, interface en anglais, plus de 5 personnes, express, données masquées, borne libre suggérée, « Interface complète » (explication et retour en arrière), fin de session et borne en veille');
await approach(6000);
await ev({ type: 'card', cardId: 'ETU-002' }); await wait(9000);
await crowd([2, 4, 6, 7, 7], 3000); await wait(9000);
say('        L’utilisateur appuie sur « Interface complète » (retour en arrière).');
await ev({ type: 'user', action: 'full_interface' }); await wait(12000);
await screenOff();

await scenario(4, 'défaillant (professeur)', 'carte non captée, saisie manuelle du numéro, recherche d’un service, scan, confiance RFID faible, question « Vous êtes bien dans le couloir A ? » (Oui / Non) sur le téléphone, fin de session et borne en veille');
await approach(5000);
await ev({ type: 'fault', target: 'nfc', on: true });
say('        Le professeur présente sa carte : le lecteur est en panne, la carte n’est pas lue.');
await ev({ type: 'card', cardId: 'PRO-001' }); await wait(10000);
say('        Il saisit son numéro de carte au clavier de l’écran : PRO-001, puis connexion.');
await ev({ type: 'card', cardId: 'PRO-001', manual: true }); await wait(10000);
await ev({ type: 'navigate', view: 'find', q: 'Biblio' }); await wait(9000);
await showRouteAndWaitScan('PRO-001', 'BIB', false, 5000);
await walk('PRO-001', { lowAt: 1 });
await wait(7000);
await ev({ type: 'fault', target: 'nfc', on: false });
await backToBorne();

say(`\nDémonstration terminée. Durées programmées (réponse « Oui » à la question de position, hors attente des scans et des réponses) : ${durations()}.`);
