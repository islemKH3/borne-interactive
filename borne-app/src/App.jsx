import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ctx } from './ctx.js';
import { DIR, makeT } from './i18n.js';
import { useMiddleware } from './mw.js';
import { AlertBar, ConfirmModal, DegradedBar, ExplainBar, ExpressHome, NoticeBanner, RoomChangeBar, Standby, hintText } from './overlays.jsx';
import { Find, Free, Home, RouteView, Schedule, Settings, Trip } from './screens.jsx';
import { Icon } from './icons.jsx';

const DEFAULTS = { fontScale: 1, lang: 'fr', contrast: false, low: false, voice: false };
const IDLE_MS = 60000; // retour à l'accueil après 60 s sans toucher l'écran
const NAV = ['home', 'schedule', 'find', 'free', 'settings'];
const NAV_ICON = { home: 'home', schedule: 'calendar', find: 'search', free: 'door', settings: 'gear' };
const mobileId = location.pathname.match(/^\/m\/(\w+)/)?.[1]; // /m/<session> : page ouverte depuis le QR code d'un téléphone
const mobile = !!mobileId;

export default function App() {
  const [settings, setS] = useState(DEFAULTS);
  const [user, setUser] = useState(null);
  const [view, setView] = useState({ name: 'home' });
  const [now, setNow] = useState('00:00');
  const { mw, send } = useMiddleware(true); // décisions du middleware (contexte, règles, adaptation) ; le téléphone y reçoit aussi les questions de confirmation

  const setSettings = useCallback(p => setS(s => ({ ...s, ...p })), []);
  const go = useCallback((name, param) => setView({ name, param }), []);
  const reset = useCallback(() => setS(DEFAULTS), []);
  const logout = useCallback(() => { setS(DEFAULTS); setUser(null); setView({ name: 'home' }); send({ type: 'logout' }); }, [send]);
  const login = useCallback(async cardId => {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId }) });
    if (!r.ok) return false;
    setUser(await r.json());
    send({ type: 'card', cardId, manual: true });   // saisie à l'écran : fonctionne même si le lecteur de carte est en panne
    return true;
  }, [send]);

  useEffect(() => {
    const load = () => fetch('/api/now').then(r => r.json()).then(d => setNow(d.time)).catch(() => {});
    load();
    const i = setInterval(load, 1000); // l'heure simulée peut avancer vite
    return () => clearInterval(i);
  }, []);

  // Réglages décidés par le middleware (profil de la carte, fin de session) : appliqués quand leur version change
  const lastVer = useRef(null);
  useEffect(() => {
    if (!mw || mw.settingsVersion === lastVer.current) return;
    lastVer.current = mw.settingsVersion;
    setS(s => ({ ...s, ...mw.settings }));
  }, [mw]);

  // Carte lue par un capteur (et non saisie à l'écran) : l'utilisateur est connecté automatiquement ; fin de session : déconnexion
  const mwUser = mw?.user?.id ?? null;
  useEffect(() => {
    if (!mw) return;
    if (mwUser && user?.id !== mwUser) setUser(mw.user);
    if (!mwUser && user) { setUser(null); setView({ name: 'home' }); }
  }, [mwUser]); // eslint-disable-line react-hooks/exhaustive-deps

  // Commandes d'interface envoyées par le simulateur (clic simulé de l'utilisateur : recherche, affichage d'un itinéraire)
  const lastNav = useRef(undefined);
  useEffect(() => {
    if (!mw || mobile) return;
    const seq = mw.nav?.seq ?? 0;
    if (lastNav.current === undefined) { lastNav.current = seq; return; }   // commande déjà présente à l'ouverture : non rejouée
    if (seq > lastNav.current) {
      lastNav.current = seq;
      if (mw.nav.view === 'route') go('route', { to: mw.nav.to, from: 'find' }); else go(mw.nav.view, { q: mw.nav.q });
    }
  }, [mw]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const r = document.documentElement;
    r.style.setProperty('--scale', settings.fontScale);
    r.lang = settings.lang; r.dir = DIR[settings.lang];
    r.dataset.contrast = settings.contrast ? 'high' : 'normal';
    r.dataset.low = settings.low && !mobile ? '1' : '0';
  }, [settings]);

  // La borne signale au middleware la vue ouverte par la personne (trouver une salle, itinéraire...) : la démonstration attend ces clics
  useEffect(() => { if (!mobile) send({ type: 'view', name: view.name, to: view.param?.to ?? null }); }, [view, send]);

  
  const idle = useRef();

  useEffect(() => {
    // Pendant une démonstration, la session reste active
    // jusqu'à la fin prévue par le scénario.
    if (mobile || mw?.scenario) {
      clearTimeout(idle.current);
      return;
    }

    const arm = () => {
      clearTimeout(idle.current);
      idle.current = setTimeout(logout, IDLE_MS);
    };

    ['pointerdown', 'keydown'].forEach(e => addEventListener(e, arm));
    arm();

    return () => {
      clearTimeout(idle.current);
      ['pointerdown', 'keydown'].forEach(e => removeEventListener(e, arm));
    };
  }, [logout, user?.id, mw?.scenario]);


  // Point d'entrée pour la simulation : window.borne.set({ fontScale: 1.5, lang: 'ar', low: true })
  useEffect(() => {
    window.borne = {
      set: setSettings, reset, go, login, logout, send,
      setTime: time => fetch('/api/now', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ time }) }),
    };
  }, [setSettings, reset, go, login, logout, send]);

  const t = useMemo(() => makeT(settings.lang), [settings.lang]);
  const value = { t, settings, setSettings, reset, user, login, logout, view, go, now, mw, send };

  if (mobile) return (
    <Ctx.Provider value={value}>
      <div className="mobile"><Trip sid={mobileId} />{mw?.ui.confirm && <ConfirmModal />}</div>
    </Ctx.Provider>
  );

  const screens = { home: Home, schedule: Schedule, find: Find, free: Free, settings: Settings };
  const Current = screens[view.name]; // l'itinéraire est rendu directement : un composant recréé à chaque rendu se réinitialiserait à chaque tic d'horloge
  const express = mw?.ui.mode === 'express' && view.name === 'home';
  const low = settings.low && !mobile; // interface abaissée (accès fauteuil)

  return (
    <Ctx.Provider value={value}>
      <div className="shell">
        <header className="top">
          <b className="brand"><span className="logo"><Icon name="flag" /></span>{t('app')}</b>
          <span className="clock">{now}</span>
          <span className="grow" />
          <div className="seg">{[['fr', 'FR'], ['en', 'EN'], ['ar', 'ع']].map(([v, l]) => (
            <button key={v} className="btn small" aria-pressed={settings.lang === v} onClick={() => setSettings({ lang: v })}>{l}</button>))}</div>
          {user && <button className="btn small" onClick={logout}>{user.name}, {t('logout')}</button>}
        </header>
        <div className="hintbar" aria-live="polite">{mw ? hintText(mw, t) : ''}</div>
        <nav className="nav" aria-label="Navigation">
          {NAV.map(k => (
            <button
              key={k}
              className="btn navbtn"
              aria-current={
                view.name === k ||
                (view.name === 'route' && view.param?.from === k)
              }
              onClick={() => go(k)}
            >
              <Icon name={NAV_ICON[k]} />
              {t(k)}
            </button>
          ))}

        </nav>
        <main className="main">
          {mw && <><DegradedBar /><AlertBar /><RoomChangeBar />{view.name !== 'route' && <>{!low && <NoticeBanner />}<ExplainBar /></>}</>}
          {express ? <ExpressHome /> : Current ? <Current /> : <RouteView roomId={view.param.to} />}
        </main>
        {/* Interface abaissée (fauteuil) : la notification est collée au-dessus de la barre de navigation du bas */}
        {low && mw && view.name !== 'route' && <NoticeBanner dock />}
        <p className="rotate">{t('rotate')}</p>
        {mw?.ui.mode === 'standby' && <Standby />}
      </div>
    </Ctx.Provider>
  );
}
