// Moteur de contexte : capteurs (événements) -> contexte interprété -> règles -> état d'interface.
// Aucune dépendance : les appels au backend passent par l'objet `api` (remplaçable dans les tests).
import { RULES } from './rules.js';

const DEFAULT_SETTINGS = { fontScale: 1, lang: 'fr', low: false, voice: false };
const toMin = h => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };

export function createEngine({ api, now = Date.now, log = () => {}, presentMs = 3000, absentMs = 10000, confirmTtlMs = 20000, roomChangeMs = 25000, minConfidence = 0.5 } = {}) {
  let ver = 0, navSeq = 0, viewSeq = 0, prevActive = [], lines = [], s;

  const fresh = () => ({
    raw: { distance: 5, people: 0, clock: '10:05', elevators: { EA: 'ok', EB: 'ok', SA: 'ok', SB: 'ok' } },
    hist: [], crowd: 'faible', presentSince: null, absentSince: null, awake: false,
    user: null, override: false, confirm: null, lastBeaconAt: -1e9,
    faults: { crowd: false, db: false, rfid: false, nfc: false }, roomChange: null, facilityAt: {}, nav: null, scenario: null, view: null, hint: null,
    settings: { ...DEFAULT_SETTINGS }, settingsVersion: ver, bornes: [],
  });
  s = fresh();

  const say = text => { lines.unshift({ clock: s.raw.clock, text }); lines = lines.slice(0, 40); log(text); };
  const mean = () => (s.hist.length ? s.hist.reduce((a, b) => a + b, 0) / s.hist.length : 0);

  function setSettings(patch) {
    const next = { ...s.settings, ...patch };
    if (JSON.stringify(next) === JSON.stringify(s.settings)) return;
    s.settings = next; s.settingsVersion = ++ver;
  }

  // Autre borne vers laquelle rediriger : peu chargée, proche, et accessible si l'utilisateur en a besoin
  function pickRedirect() {
    const needAccess = !!s.user?.access;
    const b = s.bornes.filter(x => x.id !== 'B1' && x.load <= 2 && x.distance_m <= 50 && (!needAccess || x.accessible))
      .sort((p, q) => p.load - q.load || p.distance_m - q.distance_m)[0];
    return b ? { id: b.id, name: b.name, meters: b.distance_m } : null;
  }

  function derive() {
    const clock = toMin(s.raw.clock);
    let seance = null;
    if (!s.faults.db) {                                  // base indisponible : emploi du temps inaccessible
      for (const x of s.user?.seances ?? []) {
        const st = toMin(x.start), en = toMin(x.end);
        if (en <= clock) continue;                       // déjà terminée
        if (st - clock <= 15) seance = { ...x, minutes: Math.max(st - clock, 0), ongoing: st <= clock, remaining: en - clock };
        break;                                            // première séance non terminée
      }
    }
    const crowd = s.faults.crowd ? 'inconnue' : s.crowd;  // capteur en panne : on ne s'adapte pas sur cette donnée
    return {
      awake: s.awake, approaching: !s.awake && s.raw.distance < 2, crowd, avg: mean(), user: s.user, seance, override: s.override,
      alerts: ['EA', 'EB'].filter(id => s.raw.elevators[id] === 'out'),
      confirm: s.confirm && { node: s.confirm.node, target: 'phone' },
      tracking: now() - s.lastBeaconAt < 8000,
      redirect: crowd === 'forte' ? pickRedirect() : null,
      faults: Object.keys(s.faults).filter(k => s.faults[k]),
      roomChange: s.roomChange,
    };
  }

  function compute() {
    const d = derive();
    const ui = { mode: 'normal', masked: false, notice: null, redirect: null, alert: null, confirm: null, visitor: false, explain: null, tracking: false, degraded: null, roomChange: null };
    const active = [];
    for (const r of RULES) {
      if (!r.when(d)) continue;
      active.push(r.id); r.apply(ui, d);
      if (r.id === 'R5') break;                         // en veille, aucune autre règle ne s'applique
    }
    if (d.confirm) ui.confirm = d.confirm;               // la question de position va au téléphone, même si la borne est en veille (la personne est partie avec son téléphone)
    if (d.override && d.crowd === 'forte' && ui.explain?.key !== 'ex_R7') ui.explain = { key: 'ex_override', undo: null }; // dernier choix de l'utilisateur
    return { d, ui, active };
  }

  function commit() {
    const { active } = compute();
    for (const id of active.filter(r => !prevActive.includes(r))) say(`Règle ${id} activée : ${RULES.find(r => r.id === id).name}`);
    for (const id of prevActive.filter(r => !active.includes(r))) say(`Règle ${id} désactivée`);
    prevActive = active;
  }

  function endSession(reason) {
    s.user = null; s.override = false; s.roomChange = null;   // une question de position en attente reste adressée au téléphone (elle expire seule après 20 s)
    s.settings = { ...DEFAULT_SETTINGS }; s.settingsVersion = ++ver;
    say(`Session terminée (${reason}) : réglages remis par défaut.`);
  }

  // Présence : stable pendant presentMs pour réveiller, absente pendant absentMs pour mettre en veille
  function tick(t = now()) {
    if (s.raw.distance < 2) {
      s.absentSince = null; s.presentSince ??= t;
      if (!s.awake && t - s.presentSince >= presentMs) s.awake = true;
    } else {
      s.presentSince = null; s.absentSince ??= t;
      if (s.awake && t - s.absentSince >= absentMs) { s.awake = false; endSession('absence prolongée'); }
    }
    if (s.roomChange && t - s.roomChange.at >= roomChangeMs) s.roomChange = null;
    if (s.confirm && t - s.confirm.at >= confirmTtlMs) {
      say('Confirmation sans réponse : aucune adaptation sur une position douteuse.'); s.confirm = null;
    }
    commit();
  }

  async function onCard(cardId, manual) {
    if (s.faults.db) {
      s.awake = true; s.absentSince = null; s.presentSince ??= now();
      say('Base de données indisponible : carte non lue, profil et séances inaccessibles.'); return;
    }
    if (s.faults.nfc && !manual) {                       // lecteur NFC en panne : la carte présentée n'est pas lue, la saisie manuelle reste possible
      s.awake = true; s.absentSince = null; s.presentSince ??= now();
      say('Lecteur de carte en panne : carte non lue, saisie manuelle du numéro proposée.'); return;
    }
    const u = await api.login(cardId);
    if (!u) { say(`Carte inconnue : ${cardId}`); return; }
    s.user = u; s.override = false; s.awake = true; s.absentSince = null; s.presentSince ??= now();
    setSettings({ lang: u.lang, low: !!u.access, fontScale: u.access ? 1.25 : 1 });
    say(`Carte lue : ${u.name} (${u.role}, ${u.lang}${u.access ? ', mobilité réduite' : ''})`);
  }

  // Une balise RFID lue : adoptée seulement si la confiance est suffisante, sinon l'utilisateur confirme
  async function onPosition(node, conf, cardId) {
    const card = cardId ?? s.user?.id ?? null;
    if (s.faults.rfid) { say(`Lecteur RFID en panne : balise ${node} ignorée, le trajet reste statique.`); return; }
    if (conf < minConfidence) {
      // La question « Vous êtes bien dans … ? » s'adresse toujours au téléphone (la personne marche avec lui), jamais à l'écran de la borne.
      s.confirm = { node, cardId: card, at: now() };
      say(`Position douteuse : ${node} (confiance ${conf}), question envoyée sur le téléphone.`);
      return;
    }
    await api.beacon(node, card);
    s.lastBeaconAt = now();
    say(`Balise ${node} lue (confiance ${conf}) : trajet mis à jour.`);
  }

  // Relit l'état des équipements au backend (ex. signalement d'une panne à la borne) : même vérité pour la borne, le téléphone et le middleware
  function syncFacilities(out) {
    for (const id of Object.keys(s.raw.elevators)) {
      const st = out.includes(id) ? 'out' : 'ok';
      if (s.raw.elevators[id] === st || now() - (s.facilityAt[id] ?? -1e9) < 3000) continue; // changement local récent : on laisse le backend le rattraper
      s.raw.elevators[id] = st;
      say(`Équipement ${id} : ${st === 'out' ? 'hors service' : 'remis en service'} (état relu depuis le backend, par exemple un signalement à la borne).`);
    }
    commit();
  }

  async function onFacility(id, status) {
    const st = status === 'out' ? 'out' : 'ok';
    s.facilityAt[id] = now();
    await api.facility(id, st);
    s.raw.elevators[id] = st;
    say(`Équipement ${id} : ${st === 'out' ? 'hors service' : 'remis en service'}.`);
  }

  async function onUser(action) {
    if (action === 'full_interface') { s.override = true; say('Choix de l’utilisateur : interface complète conservée jusqu’à la fin de la session.'); }
    else if (action === 'reset_settings') { s.settings = { ...DEFAULT_SETTINGS }; s.settingsVersion = ++ver; say('Choix de l’utilisateur : réglages remis par défaut.'); }
    else if (action === 'confirm_position') {
      const c = s.confirm; s.confirm = null;
      if (c) { await api.beacon(c.node, c.cardId); s.lastBeaconAt = now(); say(`Position confirmée par l’utilisateur : balise ${c.node} lue.`); }
    } else if (action === 'reject_position') { s.confirm = null; say('Position refusée par l’utilisateur : lecture ignorée.'); }
  }

  async function reset() {
    const bornes = s.bornes;
    ver++; lines = []; prevActive = []; s = fresh(); s.bornes = bornes; s.settingsVersion = ++ver;
    for (const id of ['EA', 'EB', 'SA', 'SB']) await api.facility(id, 'ok');
    await api.setClock('10:05', 10);
    say('Démo réinitialisée : 10:05 (accélérée), équipements en service.');
  }

  async function ingest(ev) {
    switch (ev?.type) {
      case 'presence': s.raw.distance = Number(ev.distance); break;
      case 'crowd': { if (s.faults.crowd) break; const n = Number(ev.count); s.raw.people = n; s.hist.push(n); if (s.hist.length > 3) s.hist.shift();
        const a = mean(); if (a >= 5) s.crowd = 'forte'; else if (a <= 3) s.crowd = 'faible'; break; } // hystérésis : 5 pour monter, 3 pour redescendre
      case 'clock': s.raw.clock = String(ev.time); break;
      case 'clock_set': await api.setClock(ev.time, ev.speed); break;
      case 'card': await onCard(ev.cardId, !!ev.manual); break;
      case 'scenario': s.scenario = ev.name ?? null; say(`Scénario : ${ev.name}`); break;
      case 'view': s.view = { name: ev.name, to: ev.to ?? null, seq: ++viewSeq }; break;   // vue ouverte par un vrai clic sur la borne (reconnue par la démonstration)
      case 'hint': s.hint = ev.text ?? null; break;                                          // consigne affichée au présentateur sur /context
      case 'navigate': s.nav = { view: ev.view, to: ev.to, q: ev.q, seq: ++navSeq }; break; // commande d'interface (clic simulé de l'utilisateur)
      case 'logout': endSession('départ de l’utilisateur'); break;
      case 'position': await onPosition(ev.node, ev.confidence ?? 1, ev.cardId); break;
      case 'facility': await onFacility(ev.id, ev.status); break;
      case 'user': await onUser(ev.action); break;
      case 'fault': if (ev.target in s.faults) { s.faults[ev.target] = !!ev.on; say(`Source « ${ev.target} » : ${ev.on ? 'défaillance détectée' : 'rétablie'}.`); } break;
      case 'room_change': {
        const x = s.user?.seances?.find(q => q.subject === ev.subject);
        if (!x) { say('Changement de salle ignoré : aucune séance correspondante.'); break; }
        s.roomChange = { subject: x.subject, from: x.room_name, to: ev.room_name ?? ev.room_id, at: now() };
        x.room_id = ev.room_id; x.room_name = ev.room_name ?? ev.room_id;
        say(`Changement de salle : ${x.subject}, ${s.roomChange.from} -> ${s.roomChange.to}.`); break;
      }
      case 'reset': await reset(); break;
      default: return state();
    }
    tick();
    return state();
  }

  function state() {
    const { d, ui, active } = compute();
    return {
      raw: { ...s.raw, avg: +d.avg.toFixed(1) },
      derived: { awake: s.awake, approaching: d.approaching, crowd: d.crowd, seance: d.seance, faults: d.faults },
      user: s.user, ui, rule: active[0] ?? null,
      rules: RULES.map(r => ({ id: r.id, context: r.context, name: r.name, active: active.includes(r.id) })),
      settings: s.settings, settingsVersion: s.settingsVersion, scenario: s.scenario, nav: s.nav, view: s.view, hint: s.hint, log: lines,
    };
  }

  return { ingest, tick, state, syncFacilities, setClock: t => { s.raw.clock = String(t); }, setBornes: b => { s.bornes = b; } };
}
