import { useState } from 'react';
import { useMiddleware } from './mw.js';

const CARDS = ['ETU-001', 'ETU-002', 'ETU-003', 'PRO-001'];
const VERTICAL = ['EA', 'EB', 'SA', 'SB', 'EC', 'SC'];
const pause = ms => new Promise(r => setTimeout(r, ms));

// Supervision du contexte (/context) : capteurs, contexte interprété, règles actives, journal,
// et commandes du simulateur de capteurs pour faire varier le contexte en direct, scénario par scénario.
export default function Context() {
  const { mw, send } = useMiddleware(true);
  const [card, setCard] = useState('ETU-003');
  if (!mw) return <main className="ctxpage"><h1>Supervision du contexte</h1><p className="note warn">Middleware injoignable : lancez <code>npm start</code>.</p></main>;
  const { raw, derived, ui, rules, log, user } = mw;

  const seq = async list => { for (const e of list) await send(e); };             // événements dans l'ordre
  const crowd = n => seq([n, n, n].map(count => ({ type: 'crowd', count })));       // le comptage est lissé sur 3 mesures
  // La personne suit l'itinéraire affiché sur son téléphone : le lecteur RFID signale la prochaine balise du trajet
  const nextBeacon = async confidence => {
    const s = (await fetch('/api/sim').then(r => r.json()).catch(() => ({}))).session;
    const node = (s?.route?.path ?? []).slice(1).find(n => !VERTICAL.includes(n));
    if (node) send({ type: 'position', node, confidence, cardId: s.card });
  };
  const search = async (q, to) => { await send({ type: 'navigate', view: 'find', q }); await pause(2500); await send({ type: 'navigate', view: 'route', to }); };
  const btn = (label, run) => [label, run];
  const ev = (label, e) => btn(label, () => send(e));
  const start = (name, extra = []) => btn('Démarrer le scénario', () => seq([...(extra), { type: 'scenario', name }, { type: 'presence', distance: 1.5 }]));
  const end = btn('Fin de session (l’écran s’éteint)', () => seq([{ type: 'presence', distance: 5 }, { type: 'crowd', count: 0 }]));

  const scenarios = [
    { name: 'Scénario 1 : visiteur', steps: [
      { title: 'Réveil et mode visiteur', what: 'Borne en veille, heure 10:05, équipements en service. Après 3 s de présence : réveil (R1), visiteur sans carte, interface standard (R9). La ligne grise sous l’en-tête dit ce qui est détecté.', acts: [start('Scénario 1 : visiteur', [{ type: 'reset' }])] },
      { title: 'Recherche de la Scolarité ou de l’Administration, itinéraire et QR code', what: 'Le service est cherché puis l’itinéraire s’affiche sur la borne avec son QR code (Scolarité : 30 m, Administration : 170 m). Pas de scan.', acts: [btn('Chercher « Scolarité »', () => search('Scolarité', 'SCOL')), btn('Chercher « Administration »', () => search('Administration', 'ADM'))] },
      { title: 'Fin de session, borne en veille', what: 'La personne s’éloigne : après 6 s sans présence, l’écran de la borne se met en veille, session effacée.', acts: [end] },
    ] },
    { name: 'Scénario 2 : étudiant en fauteuil', steps: [
      { title: 'La borne s’allume', what: 'Réveil après 3 s (R1).', acts: [start('Scénario 2 : étudiant en fauteuil')] },
      { title: 'Carte ETU-003', what: 'Interface abaissée, texte agrandi (R4) ; séance dans 10 min : notification en tête (R2).', acts: [ev('Scanner ETU-003', { type: 'card', cardId: 'ETU-003' })] },
      { title: 'Itinéraire et scan', what: 'Clic sur « Itinéraire » : 284 m sans escaliers et QR code. Scannez-le avec le téléphone.', acts: [ev('Cliquer sur Itinéraire (salle C21)', { type: 'navigate', view: 'route', to: 'C21' })] },
      { title: 'Guidage sur le téléphone', what: 'À chaque balise RFID lue, le téléphone avance (R8).', acts: [btn('Balise RFID suivante', () => nextBeacon(0.9))] },
      { title: 'L’ascenseur tombe en panne', what: 'Alerte, trajet recalculé sur le téléphone (322 m au lieu de 284 m) (R6). Continuez avec « Balise RFID suivante » jusqu’à l’arrivée.', acts: [ev('Ascenseur B en panne', { type: 'facility', id: 'EB', status: 'out' })] },
      { title: 'Fin de session, borne en veille', what: 'L’écran s’éteint après 6 s.', acts: [end] },
    ] },
    { name: 'Scénario 3 : étudiant international', steps: [
      { title: 'La borne s’allume', what: 'Réveil après 3 s (R1).', acts: [start('Scénario 3 : étudiant international')] },
      { title: 'Carte ETU-002', what: 'Interface en anglais (R4).', acts: [ev('Scanner ETU-002', { type: 'card', cardId: 'ETU-002' })] },
      { title: 'Forte affluence', what: 'Plus de 5 personnes : mode express, données personnelles masquées, borne B suggérée, avec l’explication « Pourquoi cet affichage ? » (R3).', acts: [btn('Forte affluence (7 personnes)', () => crowd(7))] },
      { title: 'Explication et retour en arrière', what: 'La barre « Pourquoi cet affichage ? » explique l’adaptation ; le bouton « Interface complète » annule l’express et le choix est conservé (retour en arrière).', acts: [ev('Clic « Interface complète »', { type: 'user', action: 'full_interface' })] },
      { title: 'Fin de session, borne en veille', what: 'L’écran s’éteint après 6 s.', acts: [end] },
    ] },
    { name: 'Scénario 4 : défaillant (professeur)', steps: [
      { title: 'La borne s’allume, le lecteur de carte tombe en panne', what: 'Réveil (R1) ; le lecteur de carte devient indisponible (R11).', acts: [start('Scénario 4 : défaillant (professeur)'), ev('Panne du lecteur de carte', { type: 'fault', target: 'nfc', on: true })] },
      { title: 'Carte non lue, saisie manuelle', what: 'La carte n’est pas lue : bandeau « saisissez votre numéro ». La saisie manuelle charge le profil malgré la panne (vous pouvez aussi taper PRO-001 sur la borne).', acts: [ev('Présenter la carte PRO-001', { type: 'card', cardId: 'PRO-001' }), ev('Saisir le numéro PRO-001', { type: 'card', cardId: 'PRO-001', manual: true })] },
      { title: 'Recherche d’un service, scan', what: 'Itinéraire vers la Bibliothèque ; scannez le QR code avec le téléphone (la question de l’étape suivante s’affichera sur ce téléphone).', acts: [btn('Chercher « Bibliothèque »', () => search('Biblio', 'BIB'))] },
      { title: 'Confiance faible du lecteur RFID : question sur le téléphone', what: 'La question « Vous êtes bien dans le couloir A ? » s’affiche sur le téléphone (jamais sur la borne), avec Oui / Non (R7). Oui : balise adoptée. Non ou sans réponse sous 20 s : lecture ignorée, la balise suivante recalcule le trajet. Rien n’est supposé.', acts: [btn('Balise douteuse (confiance 0,3)', () => nextBeacon(0.3)), btn('Balise RFID suivante', () => nextBeacon(0.9))] },
      { title: 'Rétablissement, fin de session, borne en veille', what: 'Lecteur de carte rétabli ; l’écran s’éteint après 6 s.', acts: [ev('Lecteur de carte rétabli', { type: 'fault', target: 'nfc', on: false }), end] },
    ] },
  ];

  return (
    <main className="ctxpage">
      <h1>Supervision du contexte <span className="sub">heure simulée {raw.clock}</span></h1>
      {mw.scenario && <p className="scenario-now">{mw.scenario}</p>}
      {mw.hint && <p className="hint-now" role="status">À vous : {mw.hint}</p>}
      <div className="ctxgrid">
        <section>
          <h2>Capteurs (valeurs brutes)</h2>
          <table><tbody>
            <tr><th>Distance</th><td>{raw.distance} m</td></tr>
            <tr><th>Personnes autour (moyenne)</th><td>{raw.people} ({raw.avg})</td></tr>
            <tr><th>Ascenseurs</th><td>A : {raw.elevators.EA}, B : {raw.elevators.EB}</td></tr>
          </tbody></table>
          <h2>Contexte interprété</h2>
          <table><tbody>
            <tr><th>Présence</th><td>{derived.awake ? 'détectée (réveillée)' : 'aucune (veille)'}</td></tr>
            <tr><th>Affluence</th><td>{derived.crowd}</td></tr>
            <tr><th>Sources défaillantes</th><td>{derived.faults.length ? derived.faults.join(', ') : 'aucune'}</td></tr>
            <tr><th>Utilisateur</th><td>{user ? `${user.name} (${user.role}, ${user.lang}${user.access ? ', mobilité réduite' : ''})` : 'aucun (visiteur si présent)'}</td></tr>
            <tr><th>Séance proche</th><td>{derived.seance ? `${derived.seance.subject}, ${derived.seance.room_name}, ${derived.seance.ongoing ? `en cours, ${derived.seance.remaining} min restantes` : `dans ${derived.seance.minutes} min`}` : 'aucune'}</td></tr>
            <tr><th>Réglages décidés</th><td>langue {mw.settings.lang}, texte ×{mw.settings.fontScale}, interface abaissée : {mw.settings.low ? 'oui' : 'non'}</td></tr>
          </tbody></table>
          <h2>État d’interface décidé</h2>
          <table><tbody>
            <tr><th>Mode</th><td>{ui.mode}{ui.masked ? ', données masquées' : ''}</td></tr>
            <tr><th>Redirection</th><td>{ui.redirect ? `borne ${ui.redirect.name}, ${ui.redirect.meters} m` : 'aucune'}</td></tr>
            <tr><th>Explication</th><td>{ui.explain ? ui.explain.key : 'aucune'}</td></tr>
          </tbody></table>
        </section>
        <section>
          <h2>Règles ECA</h2>
          <table className="rules"><tbody>
            {rules.map(r => <tr key={r.id} className={r.active ? 'on' : ''}><th>{r.id}</th><td>{r.context}</td><td>{r.name}</td><td>{r.active ? 'active' : ''}</td></tr>)}
          </tbody></table>
          <h2>Journal</h2>
          <ul className="log">{log.map((l, i) => <li key={i}><span>{l.clock}</span>{l.text}</li>)}</ul>
        </section>
      </div>

      <h2>Démonstration en direct : trois scénarios et un scénario défaillant</h2>
      <p className="sub">Chaque scénario commence borne éteinte et se termine par « Fin de session » (l’écran s’éteint) : on passe ensuite au scénario suivant. Les actions de l’utilisateur (clics, scans, réponses) peuvent aussi être faites directement sur la borne et le téléphone.</p>
      {scenarios.map(sc => (
        <div key={sc.name} className="scen">
          <h3>{sc.name}</h3>
          <ol className="steps demo">
            {sc.steps.map(s => (
              <li key={s.title}>
                <div className="grow"><b>{s.title}</b><span className="sub">{s.what}</span></div>
                <div className="testbar">{s.acts.map(([label, run]) => <button key={label} className="btn small" onClick={run}>{label}</button>)}</div>
              </li>
            ))}
          </ol>
        </div>
      ))}

      <h2>Autres commandes du simulateur de capteurs</h2>
      <div className="testbar">
        <select value={card} onChange={e => setCard(e.target.value)}>{CARDS.map(c => <option key={c}>{c}</option>)}</select>
        <button className="btn small" onClick={() => send({ type: 'card', cardId: card })}>Scanner la carte</button>
        <button className="btn small" onClick={() => send({ type: 'room_change', subject: 'Programmation et IA', room_id: 'C22', room_name: 'Salle C22' })}>Changement de salle (C22)</button>
        <button className="btn small" onClick={() => send({ type: 'fault', target: 'crowd', on: true })}>Panne capteur d’affluence</button>
        <button className="btn small" onClick={() => send({ type: 'fault', target: 'crowd', on: false })}>Capteur d’affluence rétabli</button>
        <button className="btn small" onClick={() => send({ type: 'fault', target: 'db', on: true })}>Panne base de données</button>
        <button className="btn small" onClick={() => send({ type: 'fault', target: 'db', on: false })}>Base rétablie</button>
        <button className="btn small" onClick={() => send({ type: 'fault', target: 'rfid', on: true })}>Panne lecteur RFID</button>
        <button className="btn small" onClick={() => send({ type: 'fault', target: 'rfid', on: false })}>Lecteur RFID rétabli</button>
        <button className="btn small" onClick={() => send({ type: 'facility', id: 'EB', status: 'ok' })}>Ascenseur B en service</button>
        <button className="btn small" onClick={() => send({ type: 'reset' })}>Réinitialiser</button>
      </div>
    </main>
  );
}
