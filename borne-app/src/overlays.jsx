import { useEffect } from 'react';
import { useApp } from './ctx.js';

// Veille : écran sombre tant que personne n'est détecté (contexte C1)
export function Standby() {
  const { t, now, send, mw } = useApp();
  return (
    <div className="standby" role="status" onClick={() => send({ type: 'presence', distance: 1.5 })}>
      <p className="clock-big">{now}</p>
      <p>{t('standby')}</p>
      <p className="hint-s">{hintText(mw, t)}</p>
    </div>
  );
}

// Indication discrète de ce que la borne a détecté (présence, affluence, séance, pannes...), affichée dans l'en-tête
export function hintText(mw, t) {
  const { ui, derived: d, raw, user } = mw;
  if (ui.mode === 'standby') return d.approaching ? t('h_approach') : t('h_standby');
  const parts = [user ? t('h_card', { name: user.name }) : t('h_visitor')];
  if (d.crowd === 'forte') parts.push(t('h_crowdHigh', { n: raw.people }));
  else if (d.crowd !== 'inconnue' && raw.people >= 3) parts.push(t('h_crowd', { n: raw.people }));
  if (d.seance) parts.push(d.seance.ongoing ? t('h_seanceOn') : t('h_seance', { n: d.seance.minutes }));
  if (ui.roomChange) parts.push(t('h_room'));
  if (ui.alert) parts.push(t('alertElevator', { id: ui.alert.map(x => x.slice(1)).join(', ') }));
  if (ui.confirm) parts.push(t('h_confirm'));
  else if (ui.tracking) parts.push(t('h_beacon'));
  if (ui.degraded) parts.push(t('h_fault', { list: ui.degraded.map(k => t('f_' + k)).join(', ') }));
  return parts.join(' · ');
}

// Séance proche : notification bien visible (contexte C3)
export function NoticeBanner({ dock = false }) {
  const { t, mw, go } = useApp();
  const n = mw.ui.notice;
  if (!n || mw.ui.mode === 'express') return null;
  return (
    <div className={dock ? 'banner notice dock' : 'banner notice'} role={dock ? 'status' : undefined}>
      <div className="grow">
        <b>{n.ongoing ? t('sessionOn', { n: n.remaining }) : t('sessionIn', { n: n.minutes })}</b>
        <span className="sub">{n.subject}, {n.room_name}, {n.start}</span>
      </div>
      <button className="btn primary" onClick={() => go('route', { to: n.room_id, from: 'home' })}>{t('route')}</button>
    </div>
  );
}

// Équipement hors service (contexte C4)
export function AlertBar() {
  const { t, mw } = useApp();
  if (!mw.ui.alert) return null;
  return <div className="banner warn" role="alert">{mw.ui.alert.map(id => t('alertElevator', { id: id.slice(1) })).join(', ')}. {t('ex_R6')}</div>;
}

// Changement de salle (contexte C3)
export function RoomChangeBar() {
  const { t, mw } = useApp();
  const c = mw.ui.roomChange;
  if (!c) return null;
  return <div className="banner warn" role="alert">{t('roomChanged', { subject: c.subject, from: c.from, to: c.to })}</div>;
}

// Défaillance d'une source de données : mode dégradé (contexte C6)
export function DegradedBar() {
  const { t, mw } = useApp();
  if (!mw.ui.degraded) return null;
  return <>{mw.ui.degraded.map(k => <div key={k} className="banner warn" role="alert">{t('deg_' + k)}</div>)}</>;
}

// Explication de l'adaptation et retour possible à l'état précédent
export function ExplainBar() {
  const { t, mw, send, reset } = useApp();
  const e = mw.ui.explain;
  if (!e) return null;
  return (
    <div className="explain" role="status">
      <span><b>{t('whyThis')}</b> {t(e.key)}</span>
      {e.undo === 'full_interface' && <button className="btn small" onClick={() => send({ type: 'user', action: 'full_interface' })}>{t('fullInterface')}</button>}
      {e.undo === 'reset_settings' && <button className="btn small" onClick={() => { reset(); send({ type: 'user', action: 'reset_settings' }); }}>{t('reset')}</button>}
    </div>
  );
}

// Mode express : une seule information, un grand bouton, données personnelles masquées (contexte C2)
export function ExpressHome() {
  const { t, mw, go } = useApp();
  const { notice: n, masked, redirect: rd } = mw.ui;
  return (
    <section className="express">
      <h1>{t('expressTitle')}</h1>
      {n && (
        <div className="bigcard">
          <b>{n.ongoing ? t('sessionOn', { n: n.remaining }) : t('sessionIn', { n: n.minutes })}</b>
          {masked ? <span className="sub">{t('maskedSession')}</span> : <span>{n.subject}, {n.room_name}</span>}
          <button className="btn primary big" onClick={() => go('route', { to: n.room_id, from: 'home' })}>{t('seeRoute')}</button>
        </div>
      )}
      {!n && (
        <div className="tiles">
          {['find', 'free'].map(k => <button key={k} className="tile" onClick={() => go(k)}>{t(k)}</button>)}
        </div>
      )}
      {rd && <div className="card"><b>{t('redirectTo', { name: rd.name, m: rd.meters })}</b></div>}
    </section>
  );
}

// Position RFID douteuse : l'utilisateur confirme avant toute adaptation (règle R7).
// Cette question n'est affichée que sur le TÉLÉPHONE (page /m/<session>), jamais sur la borne.
export function ConfirmModal() {
  const { t, mw, send } = useApp();
  const c = mw.ui.confirm;
  useEffect(() => { try { navigator.vibrate?.([200, 100, 200]); } catch { /* non disponible */ } }, [c.node]); // attire l'attention du téléphone
  return (
    <div className="modal phone-ask" role="alertdialog" aria-modal="true" aria-label={t('confirmPos', { place: t('in_' + c.node) })}>
      <div className="dialog">
        <p><b>{t('confirmPos', { place: t('in_' + c.node) })}</b></p>
        <p className="sub">{t('confirmHelp')}</p>
        <div className="row">
          <button className="btn primary big" onClick={() => send({ type: 'user', action: 'confirm_position' })}>{t('yes')}</button>
          <button className="btn big" onClick={() => send({ type: 'user', action: 'reject_position' })}>{t('no')}</button>
        </div>
      </div>
    </div>
  );
}
