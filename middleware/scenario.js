// DÉMONSTRATION INTERACTIVE (« npm run demo ») : les capteurs sont simulés automatiquement, en temps réel
// (présence, carte NFC, panne du lecteur de carte, affluence, balises RFID qui suivent la personne, absence = veille),
// et la démonstration ATTEND vos vrais clics sur la borne et le scan du QR code avec le téléphone, sans limite de temps.
// Dès qu'un clic attendu est reconnu, elle patiente 3 s au plus, met la borne en veille (fin de session) et enchaîne.
// Après le scan du QR code, la borne se met en veille mais le trajet continue sur le téléphone (balises RFID, panne, question de position).
// Aucun réglage : npm start dans un terminal, borne ouverte sur http://localhost:5173, /context ouvert à côté (il affiche la consigne « À vous »).
// Version 100 % automatique (plan B) : npm run demo:auto.
import { api } from './api.js';
import { PORT } from './config.js';

const SCALE = Number(process.env.TIME_SCALE || 1);                       // 0.1 = dix fois plus vite (tests)
const EVERY = Number(process.env.EVERY_MS || 6000);                      // délai entre deux balises RFID
const GRACE = 3000;                                                      // après le clic reconnu, la borne reste affichée 3 s au plus
const VERTICAL = ['EA', 'EB', 'SA', 'SB', 'EC', 'SC'];                   // ascenseurs et escaliers : pas de balise "palier"
const PLACE = { A0c: 'dans le couloir A', P: 'dans la cour', B0: 'dans le hall B', B0c: 'dans le couloir B', C0: 'dans le hall C', C2c: 'dans le couloir C (étage 2)' };

const sleep = ms => new Promise(r => setTimeout(r, ms * SCALE));        // attente programmée (capteurs simulés)
const poll = ms => new Promise(r => setTimeout(r, ms));                  // attente réelle (clic, scan, réponse de la personne)
const say = m => console.log(m);
const ev = async e => {
  const r = await fetch(`http://localhost:${PORT}/event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(e) });
  if (!r.ok) throw new Error(`événement refusé : ${JSON.stringify(e)}`);
};
const state = () => fetch(`http://localhost:${PORT}/state`).then(r => r.json());
const crowd = async (list, every) => { for (const n of list) { await ev({ type: 'crowd', count: n }); await sleep(every); } };
const approach = async ms => { await ev({ type: 'presence', distance: 1.5 }); await sleep(ms); };

// Attend, sans limite de temps, une action de la personne. La consigne s'affiche dans le terminal et sur /context.
async function waitUser(text, check) {
  say(`        >>> À vous : ${text}`);
  await ev({ type: 'hint', text });
  for (let i = 1; ; i++) {
    const r = await check(await state());
    if (r) { await ev({ type: 'hint', text: null }); return r; }
    if (i % 60 === 0) say('        … toujours en attente.');
    await poll(500);
  }
}
// Un clic sur la borne est reconnu quand le middleware reçoit la vue ouverte (seq plus grand que celui de départ)
const seqNow = async () => (await state()).view?.seq ?? 0;
const clickedRoute = base => st => !!st.view && st.view.seq > base && st.view.name === 'route';

// Fin de session : la personne s'éloigne, le middleware éteint l'écran après quelques secondes sans présence. On attend la veille.
async function leave() {
  await ev({ type: 'presence', distance: 5 });
  for (let k = 0; k < 3; k++) await ev({ type: 'crowd', count: 0 });   // la foule s'en va : trois mesures à 0 (moyenne glissante sur 3) pour revenir à une affluence faible
  for (let i = 0; i < 100 && (await state()).ui.mode !== 'standby'; i++) await poll(250);
  say('        Borne en veille (fin de session).');
  await sleep(1500);
}

const scenario = async (n, title, detail) => {
  say(`\n===== Scénario ${n} : ${title} =====\n        ${detail}`);
  await ev({ type: 'scenario', name: `Scénario ${n} : ${title}` });
};

// La personne suit l'itinéraire affiché sur son téléphone : on lit la prochaine balise du trajet, puis le lecteur RFID la signale.
const nextNode = async () => ((await api.sim())?.session?.route?.path ?? []).slice(1).find(n => !VERTICAL.includes(n));

// Attend le scan du QR code par le téléphone (nouvelle session ouverte par la carte de la personne)
async function waitScan(card, before) {
  await waitUser('scannez le QR code affiché à droite de l’itinéraire avec le téléphone.', async () => {
    const s = (await api.sim())?.session;
    return s && s.id !== before && s.mobile && s.card === card;
  });
  say('        Téléphone connecté : la borne affiche « Trajet envoyé sur votre téléphone ».');
  await sleep(GRACE);                                                    // la notification reste visible 3 s, puis la borne se met en veille
}

async function walk(card, { outAfter = 0, lowAt = 0 } = {}) {
  for (let step = 1; step <= 16; step++) {
    const node = await nextNode();
    if (!node) { say('        Arrivée à destination (le téléphone l’indique).'); return; }
    const conf = step === lowAt ? 0.3 : 0.9;
    await ev({ type: 'position', node, confidence: conf, cardId: card });
    if (conf < 0.5) {
      say(`        Confiance faible du lecteur RFID : la question « Vous êtes bien ${PLACE[node] ?? 'à cet endroit'} ? » s’affiche sur le TÉLÉPHONE (pas sur la borne). Répondez Oui ou Non (sans réponse, elle expire seule au bout de 20 s).`);
      while ((await state()).ui.confirm) await poll(500);
      await sleep(3000);
    }
    if (outAfter && step === outAfter) { await sleep(1500); say('        L’ascenseur B tombe en panne : le trajet est recalculé sur le téléphone.'); await ev({ type: 'facility', id: 'EB', status: 'out' }); }
    await sleep(EVERY);
  }
}

try { await state(); } catch { console.error(`Middleware injoignable (port ${PORT}) : lancez d'abord « npm start ».`); process.exit(1); }

say('État initial : 10:05, équipements en service, borne en veille.');
await ev({ type: 'reset' }); await ev({ type: 'presence', distance: 5 }); await sleep(5000);

// ---------- Scénario 1 : visiteur ----------
await scenario(1, 'visiteur', 'réveil, mode visiteur, recherche de la Scolarité ou de l’Administration, itinéraire et QR code affichés, fin de session et borne en veille');
await approach(5000);
let base = await seqNow();
await waitUser('« Trouver une salle », cherchez la Scolarité ou l’Administration, puis « Itinéraire ».', async st => clickedRoute(base)(st));
say('        Itinéraire et QR code affichés (pas de scan).'); await sleep(GRACE);
await leave();
await ev({ type: 'navigate', view: 'home' });

// ---------- Scénario 2 : étudiant en fauteuil ----------
await scenario(2, 'étudiant en fauteuil', 'carte, interface abaissée et texte agrandi, notification de séance, « Itinéraire », scan, guidage, panne de l’ascenseur, trajet recalculé, fin de session et borne en veille');
await approach(4000);
await ev({ type: 'card', cardId: 'ETU-003' });
const before2 = (await api.sim())?.session?.id; base = await seqNow();
await waitUser('cliquez sur « Itinéraire » (depuis la notification de séance ou « Trouver une salle »).', async st => clickedRoute(base)(st));
await waitScan('ETU-003', before2);
await leave();                                                           // la borne se met en veille...
await walk('ETU-003', { outAfter: 2 });                                  // ...mais le trajet continue sur le téléphone (balises RFID, panne, recalcul)
await sleep(3000);

// ---------- Scénario 3 : étudiant international ----------
await scenario(3, 'étudiant international', 'carte, interface en anglais, plus de 5 personnes, express, données masquées, borne libre suggérée, « Interface complète » (explication et retour en arrière), fin de session et borne en veille');
await approach(4000);
await ev({ type: 'card', cardId: 'ETU-002' }); await sleep(5000);
await crowd([2, 4, 6, 7, 7], 2500); await sleep(4000);
await waitUser('lisez « Why this display? » puis cliquez sur « Full interface » (retour en arrière).', async st => st.ui.explain?.key === 'ex_override');
say('        Interface complète conservée.'); await sleep(GRACE);
await leave();                                 // ...mais le trajet continue sur le téléphone (balises RFID, panne, recalcul)
await sleep(3000);

// ---------- Scénario 4 : défaillant (professeur) ----------
await scenario(4, 'défaillant (professeur)', 'carte non captée, saisie manuelle du numéro, recherche d’un service, scan, confiance RFID faible, question « Vous êtes bien dans le couloir A ? » (Oui / Non) sur le téléphone, fin de session et borne en veille');
await approach(4000);
await ev({ type: 'fault', target: 'nfc', on: true });
say('        Le professeur présente sa carte : le lecteur est en panne, la carte n’est pas lue.');
await ev({ type: 'card', cardId: 'PRO-001' }); await sleep(5000);
const card4 = await waitUser('saisissez votre numéro de carte sur la borne (PRO-001), puis « Se connecter ».', async st => st.user?.id);
say(`        Saisie manuelle reconnue : ${card4}.`);
const before4 = (await api.sim())?.session?.id; base = await seqNow();
await waitUser('« Trouver une salle », cherchez un service (par exemple la Bibliothèque), puis « Itinéraire ».', async st => clickedRoute(base)(st));
await waitScan(card4, before4);
await leave();
await walk(card4, { lowAt: 1 });
await ev({ type: 'fault', target: 'nfc', on: false });
await sleep(3000);

say('\nDémonstration terminée.');
