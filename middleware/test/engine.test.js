// Tests du moteur de contexte : une vérification par contexte et par règle (sans backend ni horloge réelle).
import assert from 'node:assert/strict';
import { createEngine } from '../engine.js';

const PROFILS = {
  'ETU-003': { id: 'ETU-003', name: 'Yassine', role: 'etudiant', lang: 'fr', access: true,
    seances: [{ subject: 'Programmation et IA', room_id: 'B12', room_name: 'Salle B12', start: '10:15', end: '11:45' }] },
  'ETU-002': { id: 'ETU-002', name: 'Mark', role: 'etudiant', lang: 'en', access: false, seances: [] },
};
const BORNES = [{ id: 'B1', name: 'A', load: 0, accessible: 1, distance_m: 0 }, { id: 'B2', name: 'B', load: 1, accessible: 1, distance_m: 30 },
  { id: 'B3', name: 'A étage', load: 4, accessible: 0, distance_m: 25 }, { id: 'B4', name: 'Bib', load: 0, accessible: 1, distance_m: 80 }];

let T = 0, beacons, facilities, simSession = null;
const api = {
  login: async id => (PROFILS[id] ? JSON.parse(JSON.stringify(PROFILS[id])) : null),
  beacon: async (n, c) => { beacons.push([n, c]); },
  facility: async (id, st) => { facilities.push([id, st]); },
  setClock: async () => {},
  sim: async () => ({ session: simSession }),
};
const make = () => {
  T = 0; beacons = []; facilities = [];
  const e = createEngine({ api, now: () => T, presentMs: 3000, absentMs: 10000, confirmTtlMs: 20000 });
  e.setBornes(BORNES); e.setClock('10:05');
  return e;
};
const wake = async e => { await e.ingest({ type: 'presence', distance: 1.5 }); T += 3500; e.tick(); };
const rfid = (e, node, confidence = 0.9, cardId = 'ETU-003') => e.ingest({ type: 'position', node, confidence, cardId }); // lecture d'une balise RFID
const ids = st => st.rules.filter(r => r.active).map(r => r.id);
let n = 0; const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// C1 Présence : veille au départ, réveil après 3 s de présence stable, veille après 10 s d'absence
{
  const e = make();
  let st = e.state(); ok(st.ui.mode === 'standby' && ids(st).join() === 'R5', 'C1 : veille au départ (R5)');
  await e.ingest({ type: 'presence', distance: 1.5 }); T += 1000; e.tick();
  ok(e.state().ui.mode === 'standby' && e.state().derived.approaching, 'C1 : « une personne approche », pas de réveil avant 3 s');
  T += 2500; e.tick(); st = e.state();
  ok(st.ui.mode === 'normal' && ids(st).includes('R1') && !st.derived.approaching, 'C1 : réveil après 3 s (R1)');
  await e.ingest({ type: 'presence', distance: 5 }); T += 9000; e.tick();
  ok(e.state().derived.awake, 'C1 : toujours réveillée à 9 s d’absence');
  T += 1500; e.tick(); ok(e.state().ui.mode === 'standby', 'C1 : veille après 10 s d’absence (R5)');
}
// C5 Profil, C3 Séance imminente, visiteur
{
  const e = make(); await wake(e);
  let st = e.state(); ok(st.ui.visitor && ids(st).includes('R9') && st.ui.explain.key === 'ex_R9', 'C5 : visiteur sans carte (R9)');
  const v0 = st.settingsVersion;
  await e.ingest({ type: 'card', cardId: 'ETU-003' }); st = e.state();
  ok(st.settings.low && st.settings.fontScale === 1.25 && st.settings.lang === 'fr' && st.settingsVersion > v0, 'C5 : profil appliqué, interface abaissée et texte agrandi (R4)');
  ok(!st.ui.visitor && ids(st).includes('R4'), 'C5 : plus visiteur après la carte');
  ok(st.ui.notice?.minutes === 10 && !st.ui.notice.ongoing && ids(st).includes('R2'), 'C3 : séance dans 10 min affichée en tête (R2)');
  e.setClock('10:30'); st = e.state(); ok(st.ui.notice.ongoing && st.ui.notice.remaining === 75, 'C3 : séance en cours, 75 min restantes');
  e.setClock('09:00'); ok(e.state().ui.notice === null, 'C3 : séance à plus de 15 min : pas de notification');
  await e.ingest({ type: 'card', cardId: 'ETU-002' }); st = e.state();
  ok(st.settings.lang === 'en' && !st.settings.low && st.settings.fontScale === 1, 'C5 : étudiant international, langue anglaise sans mode abaissé');
  await e.ingest({ type: 'card', cardId: 'INCONNU' }); ok(e.state().user.id === 'ETU-002', 'Carte inconnue : session inchangée');
}
// C2 Affluence : moyenne glissante, hystérésis, redirection, choix de l'utilisateur
{
  const e = make(); await wake(e); await e.ingest({ type: 'card', cardId: 'ETU-003' });
  for (const c of [2, 4, 6]) await e.ingest({ type: 'crowd', count: c });
  ok(e.state().derived.crowd === 'faible', 'C2 : moyenne 4, pas encore forte');
  await e.ingest({ type: 'crowd', count: 7 }); let st = e.state();
  ok(st.derived.crowd === 'forte' && st.ui.mode === 'express' && st.ui.masked && ids(st).includes('R3'), 'C2 : forte affluence, express, données masquées (R3)');
  ok(st.ui.redirect?.id === 'B2' && st.ui.redirect.meters === 30, 'C2 : redirection vers la borne B (30 m, accessible)');
  ok(st.ui.explain.key === 'ex_R3' && st.ui.explain.undo === 'full_interface', 'C2 : explication et possibilité d’annuler');
  ok(ids(st).includes('R4') && st.settings.low, 'C2 : l’accessibilité (R4) reste appliquée avec le mode express');
  for (const c of [4, 4, 4]) await e.ingest({ type: 'crowd', count: c });
  ok(e.state().derived.crowd === 'forte', 'C2 : hystérésis, reste forte à moyenne 4');
  await e.ingest({ type: 'user', action: 'full_interface' }); st = e.state();
  ok(st.ui.mode === 'normal' && !ids(st).includes('R3') && st.ui.explain.key === 'ex_override', 'C2 : « Interface complète » annule le mode express');
  for (const c of [3, 3, 3]) await e.ingest({ type: 'crowd', count: c });
  ok(e.state().derived.crowd === 'faible', 'C2 : redescend à moyenne 3');
  const e2 = make(); e2.setBornes([BORNES[0], BORNES[2]]); await wake(e2); await e2.ingest({ type: 'card', cardId: 'ETU-003' });
  for (const c of [7, 7, 7]) await e2.ingest({ type: 'crowd', count: c });
  ok(e2.state().ui.redirect === null, 'C2 : aucune borne accessible proche : pas de redirection');
}
// C4 Orientation : balises RFID, confiance, pannes
{
  const e = make(); await wake(e); await e.ingest({ type: 'card', cardId: 'ETU-003' });
  await rfid(e, 'A0c');
  ok(beacons.length === 1 && beacons[0][0] === 'A0c' && ids(e.state()).includes('R8'), 'C4 : balise A0c lue, suivi actif (R8)');
  await rfid(e, 'P', 0.3); let st = e.state();
  ok(beacons.length === 1 && st.ui.confirm && ids(st).includes('R7') && st.ui.explain.key === 'ex_R7', 'C4 : confiance 0,3, balise non adoptée, confirmation demandée (R7)');
  await e.ingest({ type: 'user', action: 'confirm_position' });
  ok(beacons.length === 2 && beacons[1][0] === 'P' && e.state().ui.confirm === null, 'C4 : confirmation de l’utilisateur, balise adoptée');
  await rfid(e, 'B0', 0.3); await e.ingest({ type: 'user', action: 'reject_position' });
  ok(beacons.length === 2 && e.state().ui.confirm === null, 'C4 : refus de l’utilisateur, balise ignorée');
  await rfid(e, 'B0', 0.3); T += 21000; e.tick();
  ok(beacons.length === 2 && e.state().ui.confirm === null, 'C4 : sans réponse après 20 s, aucune adaptation');
  await e.ingest({ type: 'facility', id: 'EB', status: 'out' }); st = e.state();
  ok(JSON.stringify(facilities.at(-1)) === '["EB","out"]' && st.ui.alert?.[0] === 'EB' && ids(st).includes('R6'), 'C4 : ascenseur B hors service (R6)');
  await e.ingest({ type: 'facility', id: 'EB', status: 'ok' }); ok(e.state().ui.alert === null, 'C4 : ascenseur remis en service');
}
// Équipements : un signalement à la borne (backend) est relu par le middleware
{
  const e = make(); await wake(e);
  e.syncFacilities(['EB']); let st = e.state();
  ok(st.raw.elevators.EB === 'out' && st.ui.alert?.[0] === 'EB' && ids(st).includes('R6'), 'Équipements : panne relue depuis le backend (R6)');
  e.syncFacilities([]); ok(e.state().ui.alert === null, 'Équipements : remise en service relue');
  await e.ingest({ type: 'facility', id: 'EA', status: 'out' }); e.syncFacilities([]);
  ok(e.state().raw.elevators.EA === 'out', 'Équipements : un changement local récent n’est pas écrasé par une lecture périmée');
  T += 4000; e.syncFacilities([]); ok(e.state().raw.elevators.EA === 'ok', 'Équipements : le backend fait ensuite foi');
}
// C6 Défaillances : la borne ne s'adapte pas sur une donnée indisponible
{
  const e = make(); await wake(e); await e.ingest({ type: 'card', cardId: 'ETU-003' });
  for (const c of [7, 7, 7]) await e.ingest({ type: 'crowd', count: c });
  ok(e.state().ui.mode === 'express', 'C6 : express actif avant la panne');
  await e.ingest({ type: 'fault', target: 'crowd', on: true }); let st = e.state();
  ok(st.ui.mode === 'normal' && st.ui.degraded?.[0] === 'crowd' && st.ui.redirect === null && ids(st).includes('R11'), 'C6 : capteur d’affluence en panne : plus d’express ni de redirection (R11)');
  ok(st.ui.explain.key === 'ex_R11', 'C6 : explication de la défaillance');
  await e.ingest({ type: 'crowd', count: 0 }); ok(e.state().derived.crowd === 'inconnue', 'C6 : mesures ignorées pendant la panne');
  await e.ingest({ type: 'fault', target: 'crowd', on: false }); ok(e.state().ui.mode === 'express' && e.state().ui.degraded === null, 'C6 : capteur rétabli, express de retour');
  await e.ingest({ type: 'fault', target: 'db', on: true }); st = e.state();
  ok(st.ui.notice === null && st.ui.degraded.includes('db'), 'C6 : base indisponible : séance non affichée, mode dégradé');
  const e2 = make(); await e2.ingest({ type: 'fault', target: 'db', on: true }); await wake(e2);
  await e2.ingest({ type: 'card', cardId: 'ETU-003' });
  ok(e2.state().user === null && e2.state().ui.visitor, 'C6 : base indisponible : carte non lue, interface standard');
  await e2.ingest({ type: 'fault', target: 'db', on: false }); await e2.ingest({ type: 'card', cardId: 'ETU-003' });
  ok(e2.state().user?.id === 'ETU-003', 'C6 : base rétablie : carte lue');
  const e3 = make(); await wake(e3); await e3.ingest({ type: 'card', cardId: 'ETU-003' });
  await e3.ingest({ type: 'fault', target: 'rfid', on: true }); await rfid(e3, 'A0c');
  ok(beacons.length === 0 && e3.state().ui.degraded.includes('rfid'), 'C6 : lecteur RFID en panne : balise ignorée, trajet statique');
  await e3.ingest({ type: 'fault', target: 'rfid', on: false }); await rfid(e3, 'A0c');
  ok(beacons.length === 1, 'C6 : lecteur rétabli : la balise est lue');
}
// C3 Changement de salle
{
  const e = make(); await wake(e); await e.ingest({ type: 'card', cardId: 'ETU-003' });
  await e.ingest({ type: 'room_change', subject: 'Programmation et IA', room_id: 'C22', room_name: 'Salle C22' }); let st = e.state();
  ok(st.ui.roomChange?.to === 'Salle C22' && st.ui.roomChange.from === 'Salle B12' && st.ui.notice.room_id === 'C22' && ids(st).includes('R10'), 'C3 : changement de salle signalé, séance mise à jour (R10)');
  T += 26000; e.tick(); ok(e.state().ui.roomChange === null && e.state().ui.notice.room_id === 'C22', 'C3 : bandeau retiré après 25 s, nouvelle salle conservée');
  await e.ingest({ type: 'room_change', subject: 'Inconnue', room_id: 'X' }); ok(e.state().ui.roomChange === null, 'C3 : séance inconnue ignorée');
}
// Fin de session : veille, réglages remis par défaut, mémoire effacée
{
  const e = make(); await wake(e); await e.ingest({ type: 'card', cardId: 'ETU-003' }); await e.ingest({ type: 'user', action: 'full_interface' });
  const v = e.state().settingsVersion;
  await e.ingest({ type: 'presence', distance: 5 }); T += 10500; e.tick(); const st = e.state();
  ok(st.ui.mode === 'standby' && st.user === null && !st.settings.low && st.settingsVersion > v, 'Fin de session : veille, utilisateur effacé, réglages par défaut');
  await e.ingest({ type: 'reset' }); ok(facilities.filter(f => f[1] === 'ok').length === 4, 'Réinitialisation : 4 équipements remis en service');
}
// Scénario défaillant : lecteur de carte en panne, saisie manuelle, confirmation sur le téléphone
{
  const e = make(); await wake(e);
  await e.ingest({ type: 'fault', target: 'nfc', on: true });
  await e.ingest({ type: 'card', cardId: 'ETU-003' }); let st = e.state();
  ok(st.user === null && st.ui.visitor && st.ui.degraded.includes('nfc') && ids(st).includes('R11'), 'C6 : lecteur de carte en panne : carte non lue, bandeau (R11)');
  await e.ingest({ type: 'card', cardId: 'ETU-003', manual: true }); st = e.state();
  ok(st.user?.id === 'ETU-003' && st.settings.low && st.ui.degraded.includes('nfc'), 'C6 : saisie manuelle du numéro : profil chargé malgré la panne');
  // La question « Vous êtes bien dans … ? » s'adresse toujours au téléphone, qu'un trajet y soit déjà ouvert ou non
  simSession = { card: 'ETU-003', mobile: true };
  await rfid(e, 'A0c', 0.3); ok(e.state().ui.confirm?.target === 'phone' && e.state().ui.confirm.node === 'A0c', 'C4 : trajet ouvert sur le téléphone : la question s’affiche sur le téléphone');
  await e.ingest({ type: 'user', action: 'reject_position' });
  simSession = { card: 'ETU-003', mobile: false };
  await rfid(e, 'A0c', 0.3); ok(e.state().ui.confirm?.target === 'phone', 'C4 : même sans téléphone connecté, la question n’est jamais affichée sur la borne');
  await e.ingest({ type: 'user', action: 'confirm_position' }); ok(beacons.at(-1)[0] === 'A0c', 'C4 : réponse Oui : balise adoptée');
  simSession = null;
}
// Pilotage de la démonstration : étiquette de scénario et commandes d'interface
{
  const e = make();
  await e.ingest({ type: 'scenario', name: 'Scénario 2 : étudiant en fauteuil' });
  ok(e.state().scenario === 'Scénario 2 : étudiant en fauteuil', 'Démo : scénario en cours affiché');
  await e.ingest({ type: 'navigate', view: 'find', q: 'Administration' }); const a = e.state().nav;
  await e.ingest({ type: 'navigate', view: 'route', to: 'ADM' }); const b = e.state().nav;
  ok(a.view === 'find' && a.q === 'Administration' && b.view === 'route' && b.to === 'ADM' && b.seq > a.seq, 'Démo : commandes d’interface numérotées (recherche, itinéraire)');
}
// Démonstration interactive : vues ouvertes par de vrais clics, consigne, question de position livrée au téléphone même borne en veille
{
  const e = make(); await wake(e);
  await e.ingest({ type: 'view', name: 'find' }); const a = e.state().view;
  await e.ingest({ type: 'view', name: 'route', to: 'ADM' }); const b = e.state().view;
  ok(a.name === 'find' && b.name === 'route' && b.to === 'ADM' && b.seq > a.seq, 'Démo : vues ouvertes sur la borne reconnues (numérotées)');
  await e.ingest({ type: 'hint', text: 'cliquez' }); ok(e.state().hint === 'cliquez', 'Démo : consigne du présentateur');
  await e.ingest({ type: 'hint', text: null }); ok(e.state().hint === null, 'Démo : consigne effacée');
  await e.ingest({ type: 'card', cardId: 'ETU-003' });
  await e.ingest({ type: 'presence', distance: 5 }); T += 10500; e.tick();
  ok(e.state().ui.mode === 'standby', 'Démo : borne en veille après le départ de la personne');
  await rfid(e, 'A0c', 0.3); const st = e.state();
  ok(st.ui.mode === 'standby' && st.ui.confirm?.target === 'phone', 'Démo : borne en veille, la question de position reste adressée au téléphone');
  await e.ingest({ type: 'user', action: 'confirm_position' }); ok(beacons.at(-1)[0] === 'A0c' && e.state().ui.confirm === null, 'Démo : réponse Oui sur le téléphone, trajet mis à jour');
}
console.log(`engine.test.js : ${n} vérifications ok`);
