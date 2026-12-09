import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from './ctx.js';
import { Icon } from './icons.jsx';

const toMin = h => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const VOICE = { fr: 'fr-FR', en: 'en-US', ar: 'ar-SA' };
export const speak = (text, lang) => {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text); u.lang = VOICE[lang]; speechSynthesis.speak(u);
};
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// Suit une session de trajet en direct (Server-Sent Events). phone : c'est le téléphone qui s'est connecté (QR scanné).
function useSession(sid, phone = false) {
  const [s, setS] = useState(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!sid) return;
    setS(null); setGone(false);
    const es = new EventSource(`/api/sessions/${sid}/events${phone ? '?phone=1' : ''}`);
    es.onmessage = e => setS(JSON.parse(e.data));
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setGone(true); }; // session inconnue : lien expiré
    return () => es.close();
  }, [sid, phone]);
  return { s, gone };
}


// ---- Listes paginées : le nombre d'éléments par page est calculé d'après la place disponible, donc jamais de défilement ----
function usePaged(items, { rowRem = 5.4, colRem = 21, maxCols = 3 } = {}) {
  const ref = useRef(null);
  const [cap, setCap] = useState({ cols: 1, n: 4 });
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const calc = () => {
      const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const cols = Math.max(1, Math.min(maxCols, Math.floor(el.clientWidth / (colRem * fs))));
      const rows = Math.max(1, Math.floor((el.clientHeight + 0.8 * fs) / (rowRem * fs)));
      setCap({ cols, n: cols * rows });
    };
    calc();
    const ro = new ResizeObserver(calc); ro.observe(el);
    return () => ro.disconnect();
  }, [rowRem, colRem, maxCols]);
  useEffect(() => setPage(0), [items.length]);
  const pages = Math.max(1, Math.ceil(items.length / cap.n));
  const p = Math.min(page, pages - 1);
  return { ref, cols: cap.cols, view: items.slice(p * cap.n, (p + 1) * cap.n), page: p, pages, setPage };
}

function Pager({ pg }) {
  const { t } = useApp();
  if (pg.pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn" disabled={pg.page === 0} onClick={() => pg.setPage(pg.page - 1)}>‹ {t('prevPage')}</button>
      <span className="count">{pg.page + 1} / {pg.pages}</span>
      <button className="btn" disabled={pg.page >= pg.pages - 1} onClick={() => pg.setPage(pg.page + 1)}>{t('nextPage')} ›</button>
    </div>
  );
}

const TILE_ICON = { schedule: 'calendar', find: 'search', free: 'door' };


export function Home() {
  const { t, user, login, go } = useApp();
  const [id, setId] = useState('');
  const [bad, setBad] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(false);

  const addKey = (key) => {
    setId(value => (value + key).toUpperCase().slice(0, 7));
    setBad(false);
  };

  const removeKey = () => {
    setId(value => value.slice(0, -1));
    setBad(false);
  };

  const clearId = () => {
    setId('');
    setBad(false);
  };

  
  if (user) {
    const lang = user.lang || 'fr';

    const labels = {
      fr: {
        student: 'Étudiant',
        teacher: 'Professeur',
        card: 'Numéro de carte',
        profile: 'Mon profil',
        access: 'Accessibilité',
        yes: 'Mobilité réduite',
        no: 'Accès standard',
        sessions: 'Mes séances du jour',
        room: 'Salle',
        time: 'Horaire',
        empty: "Aucune séance prévue aujourd'hui."
      },
      en: {
        student: 'Student',
        teacher: 'Teacher',
        card: 'Card number',
        profile: 'My profile',
        access: 'Accessibility',
        yes: 'Reduced mobility',
        no: 'Standard access',
        sessions: "Today's sessions",
        room: 'Room',
        time: 'Time',
        empty: 'No sessions scheduled for today.'
      },
      ar: {
        student: 'طالب',
        teacher: 'أستاذ',
        card: 'رقم البطاقة',
        profile: 'ملفي الشخصي',
        access: 'إمكانية الوصول',
        yes: 'محدودية الحركة',
        no: 'وصول عادي',
        sessions: 'حصصي اليوم',
        room: 'القاعة',
        time: 'التوقيت',
        empty: 'لا توجد حصص اليوم.'
      }
    };

    const l = labels[lang] || labels.fr;

    return (
      <section className="home-dashboard">
        <div className="home-heading">
          <div>
            <p className="home-eyebrow">{l.profile}</p>
            <h1>{t('hello')}, {user.name}</h1>
          </div>
          <span className="home-role">
            {user.role === 'prof' ? l.teacher : l.student}
          </span>
        </div>

        <div className="home-profile card">
          <div className="home-profile-title">
            <span className="home-profile-icon">👤</span>
            <div>
              <h2>{l.profile}</h2>
              <p>{user.name}</p>
            </div>
          </div>

          <div className="home-profile-details">
            <div className="home-detail">
              <span>{l.card}</span>
              <strong>{user.id}</strong>
            </div>

            <div className="home-detail">
              <span>{l.access}</span>
              <strong className={user.access ? 'access-enabled' : ''}>
                {user.access ? l.yes : l.no}
              </strong>
            </div>
          </div>
        </div>

        <div className="home-sessions">
          <div className="home-section-heading">
            <div>
              <p className="home-eyebrow">{l.profile}</p>
              <h2>{l.sessions}</h2>
            </div>
            <span className="home-session-count">
              {user.seances?.length || 0}
            </span>
          </div>

          {user.seances?.length > 0 ? (
            <div className="home-session-grid">
              {user.seances.map((s, i) => (
                <article className="home-session-card" key={s.id ?? i}>
                  <div className="home-session-top">
                    <span className="home-session-number">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="home-session-time">
                      {s.start} – {s.end}
                    </span>
                  </div>

                  <h3>{s.subject}</h3>

                  <div className="home-session-room">
                    <span>📍</span>
                    <span>{l.room}: <strong>{s.room_name}</strong></span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="home-empty card">
              <span>📅</span>
              <p>{l.empty}</p>
            </div>
          )}
        </div>
      </section>
    );
  }


  return (
    <section>
      <h1>{t('welcome')}</h1>
      <p className="sub">{t('scan')}</p>

      <form
        className="stack card-entry"
        onSubmit={async e => {
          e.preventDefault();
          const success = await login(id);
          setBad(!success);
          if (success) setShowKeyboard(false);
        }}
      >
        <label>
          {t('cardId')}
          <input
            value={id}
            onChange={e => {
              setId(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 7));
              setBad(false);
            }}
            onFocus={() => setShowKeyboard(true)}
            placeholder="ETU-001"
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={7}
          />
        </label>

        {showKeyboard && (
          <div className="virtual-keyboard" aria-label="Clavier virtuel">
            <div className="keyboard-row">
              {['E', 'T', 'U', 'P', 'R', 'O'].map(key => (
                <button
                  type="button"
                  className="key"
                  key={key}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => addKey(key)}
                >
                  {key}
                </button>
              ))}
            </div>

            <div className="keyboard-row">
              {['1', '2', '3', '4', '5'].map(key => (
                <button
                  type="button"
                  className="key"
                  key={key}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => addKey(key)}
                >
                  {key}
                </button>
              ))}
            </div>

            <div className="keyboard-row">
              {['6', '7', '8', '9', '0'].map(key => (
                <button
                  type="button"
                  className="key"
                  key={key}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => addKey(key)}
                >
                  {key}
                </button>
              ))}
            </div>

            <div className="keyboard-row">
              <button
                type="button"
                className="key key-action"
                onMouseDown={e => e.preventDefault()}
                onClick={() => addKey('-')}
              >
                -
              </button>

              <button
                type="button"
                className="key key-action"
                onMouseDown={e => e.preventDefault()}
                onClick={removeKey}
              >
                ⌫
              </button>

              <button
                type="button"
                className="key key-action"
                onMouseDown={e => e.preventDefault()}
                onClick={clearId}
              >
                Effacer
              </button>
            </div>

            <button
              type="button"
              className="btn keyboard-close"
              onMouseDown={e => e.preventDefault()}
              onClick={() => setShowKeyboard(false)}
            >
              Masquer le clavier
            </button>
          </div>
        )}

        <button type="submit" className="btn primary">
          {t('login')}
        </button>
      </form>

    </section>
  );
}


export function Schedule() {
  const { t, user, now, go } = useApp();
  const list = user?.seances ?? [];
  const pg = usePaged(list, { rowRem: 6, maxCols: 1 });
  if (!user) return <section><h1>{t('schedule')}</h1><p className="note">{t('needCard')}</p></section>;
  const status = s => {
    if (toMin(now) >= toMin(s.end)) return t('done');
    if (toMin(now) >= toMin(s.start)) return t('ongoing');
    return t('inMin', { n: toMin(s.start) - toMin(now) });
  };
  return (
    <section className="listpage">
      <h1>{t('schedule')}</h1>
      {list.length === 0 && <p className="note">{t('noSeance')}</p>}
      <div className="pagearea" ref={pg.ref}>
        <div className="pgrid" style={{ '--cols': pg.cols }}>
          {pg.view.map(s => (
            <div key={s.id} className="item">
              <div className="grow"><b>{s.subject}</b>
                <span className="sub">{s.start}–{s.end} · {s.room_name}</span></div>
              <span className="pill">{status(s)}</span>
              <button className="btn primary" onClick={() => go('route', { to: s.room_id, from: 'schedule' })}>{t('route')}<Icon name="arrow" /></button>
            </div>
          ))}
        </div>
      </div>
      <Pager pg={pg} />
    </section>
  );
}

export function Find() {
  const { t, go, view } = useApp();
  const [rooms, setRooms] = useState([]);
  const [q, setQ] = useState(view.param?.q ?? '');
  const [type, setType] = useState('all');
  useEffect(() => { fetch('/api/rooms').then(r => r.json()).then(setRooms); }, []);
  const types = ['all', ...Array.from(new Set(rooms.map(r => r.type)))];
  const shown = rooms.filter(r => (type === 'all' || r.type === type) && (r.name + r.id).toLowerCase().includes(q.toLowerCase()));
  const pg = usePaged(shown, { rowRem: 5.6, colRem: 22, maxCols: 2 });
  return (
    <section className="listpage">
      <h1>{t('find')}</h1>
      <div className="toolbar">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('search')} aria-label={t('search')} />
        <div className="chips">{types.map(k => <button key={k} className="chip" aria-pressed={type === k} onClick={() => setType(k)}>{k === 'all' ? t('all') : t('type_' + k)}</button>)}</div>
      </div>
      {rooms.length > 0 && shown.length === 0 && <p className="note">{t('noResult')}</p>}
      <div className="pagearea" ref={pg.ref}>
        <div className="pgrid" style={{ '--cols': pg.cols }}>
          {pg.view.map(r => (
            <div key={r.id} className="item">
              <div className="grow"><b>{r.name}</b><span className="sub">{t('type_' + r.type)} · {r.building}</span></div>
              <button className="btn primary" onClick={() => go('route', { to: r.id, from: 'find' })}>{t('route')}<Icon name="arrow" /></button>
            </div>
          ))}
        </div>
      </div>
      <Pager pg={pg} />
    </section>
  );
}

export function Free() {
  const { t, now, go } = useApp();
  const [rooms, setRooms] = useState([]);
  useEffect(() => { fetch('/api/rooms/free').then(r => r.json()).then(setRooms); }, [now]);
  const pg = usePaged(rooms, { rowRem: 5.6, colRem: 22, maxCols: 2 });
  return (
    <section className="listpage">
      <h1>{t('free')} <span className="sub">{now}</span></h1>
      <div className="pagearea" ref={pg.ref}>
        <div className="pgrid" style={{ '--cols': pg.cols }}>
          {pg.view.map(r => (
            <div key={r.id} className="item">
              <div className="grow"><b>{r.name}</b>
                <span className="sub">{r.free_until ? t('freeUntil', { h: r.free_until }) : t('freeDay')}</span></div>
              <button className="btn primary" onClick={() => go('route', { to: r.id, from: 'free' })}>{t('route')}<Icon name="arrow" /></button>
            </div>
          ))}
        </div>
      </div>
      <Pager pg={pg} />
    </section>
  );
}

export function Settings() {
  const { t, settings, setSettings, reset } = useApp();
  return (
    <section>
      <h1>{t('settings')}</h1>
      <div className="sgrid">
        <div className="scard"><span>{t('fontSize')}</span>
          <div className="seg">{[[1, 'A'], [1.25, 'A+'], [1.5, 'A++']].map(([v, l]) => (
            <button key={v} className="btn" aria-pressed={settings.fontScale === v} onClick={() => setSettings({ fontScale: v })}>{l}</button>))}</div></div>
        <div className="scard"><span>{t('language')}</span>
          <div className="seg">{[['fr', 'Français'], ['en', 'English'], ['ar', 'العربية']].map(([v, l]) => (
            <button key={v} className="btn" aria-pressed={settings.lang === v} onClick={() => setSettings({ lang: v })}>{l}</button>))}</div></div>
        {[['contrast', 'contrast'], ['low', 'low'], ['voice', 'voice']].map(([k, label]) => (
          <label key={k} className="scard toggle"><span>{t(label)}</span>
            <input type="checkbox" role="switch" checked={settings[k]} onChange={e => setSettings({ [k]: e.target.checked })} /></label>))}
        <button className="btn big" onClick={reset}>{t('reset')}</button>
      </div>
    </section>
  );
}

const stepText = (t, s) =>
  `${t(s.kind === 'walk' ? 'stepWalk' : s.kind === 'elevator' ? 'stepElevator' : 'stepStairs')} ${t('n_' + s.to)} (${s.m} ${t('m')})`;
const STEP_ICON = { walk: 'walk', elevator: 'lift', stairs: 'stairs' };

// ---- Plan : étages en bandes, bâtiments, trajet épais avec flèches, étapes numérotées comme dans la liste ----
const LBL = { A0: 'b', A0c: 'b', P: 'b', B0: 'b', B0c: 'b', C0: 'b', A1c: 't', B1c: 't', C1c: 't', C2c: 'l', EA: 'r', SA: 'l', EB: 'r', SB: 'l', EC: 'r', SC: 'b' };
const BUILDINGS = [['A', 15, 112, 200, 188], ['B', 295, 112, 200, 188], ['C', 505, 12, 185, 288]];
const labelPos = (id, x, y) => {
  const k = LBL[id] ?? 'b';
  return k === 'b' ? { x, y: y + 27, a: 'middle' } : k === 't' ? { x, y: y - 17, a: 'middle' } : k === 'r' ? { x: x + 15, y: y + 4, a: 'start' } : { x: x - 15, y: y + 4, a: 'end' };
};

function MapSvg({ map, path, steps = [], t, pos, destLabel, fit = false }) {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 1, h: 1 });
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => { const r = el.getBoundingClientRect(); if (r.width && r.height) setBox({ w: r.width, h: r.height }); };
    f();
    const ro = new ResizeObserver(f); ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  if (!map) return null;
  const N = map.nodes, out = map.out ?? [];
  const onPath = new Set(path);
  const vertical = id => ['elevator', 'stairs'].includes(N[id].kind);
  const end = path.length ? path[path.length - 1] : null;
  const num = {}; steps.forEach((s, i) => { num[s.to] = i + 1; });
  // Cadre : tout le campus sur la borne ; sur le téléphone, zoom sur la position et les prochaines étapes. Le cadre épouse la forme de la zone d'affichage.
  let x0 = -30, x1 = 700, y0 = 0, y1 = 310;
  if (fit && path.length) {
    const ids = [...path.slice(0, 5), ...(pos && N[pos] ? [pos] : [])];
    const xs = ids.map(i => N[i].x), ys = ids.map(i => N[i].y);
    x0 = Math.min(...xs) - 85; x1 = Math.max(...xs) + 105; y0 = Math.min(...ys) - 60; y1 = Math.max(...ys) + 55;
    if (x1 - x0 < 230) { const c = (x0 + x1) / 2; x0 = c - 115; x1 = c + 115; }
  }
  const asp = box.w / box.h; let W = x1 - x0, H = y1 - y0;
  if (W / H < asp) { const nw = H * asp; x0 -= (nw - W) / 2; W = nw; } else { const nh = W / asp; y0 -= (nh - H) / 2; H = nh; }
  const vb = `${x0.toFixed(1)} ${y0.toFixed(1)} ${W.toFixed(1)} ${H.toFixed(1)}`;
  const lbl = (id, text, cls = '') => { const n = N[id], p = labelPos(id, n.x, n.y); return <text key={'l' + id} x={p.x} y={p.y} textAnchor={p.a} className={`lbl ${cls}`}>{text}</text>; };
  const BIG = 2000;
  return (
    <svg ref={ref} viewBox={vb} className="map" role="img" aria-label={t('route')} preserveAspectRatio="xMidYMid meet">
      <rect x={-BIG} y={-BIG} width={2 * BIG} height={BIG + 100} className="band alt" />
      <rect x={-BIG} y="100" width={2 * BIG} height="100" className="band" />
      <rect x={-BIG} y="200" width={2 * BIG} height={BIG} className="band alt" />
      {[[50, 'floor2'], [150, 'floor1'], [252, 'floor0']].map(([y, k]) => (y > y0 - 10 && y < y0 + H + 10) && (
        <text key={k} className="fl" transform={`translate(${x0 + 12} ${y}) rotate(-90)`} textAnchor="middle">{t(k)}</text>))}
      {BUILDINGS.map(([b, x, y, w, h]) => (
        <g key={b}><rect x={x} y={y} width={w} height={h} rx="14" className="bld" /><text x={x + w / 2} y={y + h - 4} textAnchor="middle" className="bl">{t('bldg', { b })}</text></g>))}
      {map.edges.map(([a, b], i) => <line key={'e' + i} x1={N[a].x} y1={N[a].y} x2={N[b].x} y2={N[b].y} className={'e' + (out.includes(a) || out.includes(b) ? ' off' : '')} />)}
      {path.slice(1).map((b, i) => { const a = path[i]; return <line key={'c' + i} x1={N[a].x} y1={N[a].y} x2={N[b].x} y2={N[b].y} className="rc" />; })}
      {path.slice(1).map((b, i) => { const a = path[i]; return <line key={'r' + i} x1={N[a].x} y1={N[a].y} x2={N[b].x} y2={N[b].y} className="rl" />; })}
      {path.slice(1).map((b, i) => {
        const a = path[i], mx = (N[a].x + N[b].x) / 2, my = (N[a].y + N[b].y) / 2, ang = Math.atan2(N[b].y - N[a].y, N[b].x - N[a].x) * 180 / Math.PI;
        return <path key={'a' + i} d="M-4 -5 L4 0 L-4 5" className="ar" transform={`translate(${mx} ${my}) rotate(${ang})`} />;
      })}
      {Object.entries(N).map(([id, n]) => {
        const o = out.includes(id), on = onPath.has(id);
        return <g key={id}>
          <circle cx={n.x} cy={n.y} r={o ? 9 : on ? 7 : 5} className={'dot' + (vertical(id) ? ' vt' : '') + (on ? ' on' : '') + (o ? ' out' : '')} />
          {o && <text x={n.x} y={n.y} textAnchor="middle" dominantBaseline="central" style={{ fontSize: 11, fontWeight: 700, fill: '#fff' }}>✕</text>}
        </g>;
      })}
      {Object.entries(N).map(([id, n]) => {
        const o = out.includes(id), on = onPath.has(id) || id === pos;
        if (id === end && destLabel) return lbl(id, destLabel, '');
        if (id === path[0] && !pos) return lbl(id, t('kioskHere'), '');
        if (o) { const p = labelPos(id, n.x, n.y); return <text key={'l' + id} x={p.x} y={p.y} textAnchor={p.a} className="lbl bad">{t('n_' + id)} ({t('outOfService')})</text>; }
        if (on || vertical(id) || n.kind === 'hall' || id === 'P') return lbl(id, t('n_' + id), on ? '' : 'dim');
        return null;
      })}
      {path.length > 0 && !pos && <g><circle cx={N[path[0]].x} cy={N[path[0]].y} r="12" className="bdg start" /><circle cx={N[path[0]].x} cy={N[path[0]].y} r="4" fill="#fff" /></g>}
      {Object.entries(num).map(([id, k]) => (id === end ? null : <g key={'b' + id}><circle cx={N[id].x} cy={N[id].y} r="12" className="bdg" /><text x={N[id].x} y={N[id].y} className="bn">{k}</text></g>))}
      {end && N[end] && <g><circle cx={N[end].x} cy={N[end].y} r="14" className="bdg end" /><text x={N[end].x} y={N[end].y} className="bn">{num[end] ?? '★'}</text></g>}
      {pos && N[pos] && (
        <g className="me">
          <circle cx={N[pos].x} cy={N[pos].y} r="12" className="halo" />
          <circle cx={N[pos].x} cy={N[pos].y} r="9" className="core" />
          <rect x={N[pos].x - 4.2 * t('youAreHere').length - 8} y={N[pos].y - 46} width={8.4 * t('youAreHere').length + 16} height="22" rx="11" className="pill" />
          <text x={N[pos].x} y={N[pos].y - 31}>{t('youAreHere')}</text>
        </g>)}
    </svg>
  );
}

// Adresse que le téléphone peut joindre : localhost n'a aucun sens sur un autre appareil, on met l'IP du PC.
const phoneBase = lan => {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  return local && lan ? `${location.protocol}//${lan}${location.port ? ':' + location.port : ''}` : location.origin;
};

export function RouteView({ roomId }) {
  const { t, user, settings, go, view } = useApp();
  const [acc, setAcc] = useState(!!user?.access);
  const [data, setData] = useState(null);
  const [map, setMap] = useState(null);
  const [sid, setSid] = useState(null);
  const [lan, setLan] = useState();
  const [qr, setQr] = useState('');
  const { s } = useSession(sid);
  useEffect(() => {
    setData(null);
    fetch(`/api/route?to=${roomId}&accessible=${acc ? 1 : 0}`).then(r => r.json()).then(setData);
    fetch('/api/map').then(r => r.json()).then(setMap);
  }, [roomId, acc]);
  // Une session de trajet par destination affichée ; le QR code ouvre cette session sur le téléphone.
  useEffect(() => {
    let alive = true;
    setSid(null);
    post('/api/sessions', { to: roomId, accessible: acc, lang: settings.lang, cardId: user?.id ?? null })
      .then(r => r.json()).then(d => alive && setSid(d.id));
    return () => { alive = false; };
  }, [roomId]);
  // Sans escaliers / langue changés sur la borne : le téléphone suit en direct.
  useEffect(() => { if (sid) post(`/api/sessions/${sid}`, { accessible: acc, lang: settings.lang }); }, [sid, acc, settings.lang]);
  useEffect(() => { fetch('/api/info').then(r => r.json()).then(d => setLan(d.lan)); }, []);
  const link = sid && lan !== undefined ? `${phoneBase(lan)}/m/${sid}` : '';
  useEffect(() => {
    if (link) fetch('/api/qr?text=' + encodeURIComponent(link)).then(r => r.json()).then(d => setQr(d.dataUrl));
  }, [link]);
  const route = data?.route;
  const lines = route ? [...route.steps.map(s => stepText(t, s)), `${t('arrive')} ${data.room.name}`] : [];
  useEffect(() => { if (settings.voice && lines.length) speak(lines.join('. '), settings.lang); }, [data, settings.voice]);
  return (
    <section className="route">
      <div className="route-top">
        <button className="btn ghost" onClick={() => go(view.param?.from ?? 'find')}>‹ {t('back')}</button>
        <h1>{data?.room?.name ?? roomId}</h1>
        {route && <div className="chips"><span>{route.total} {t('m')}</span><span>{route.minutes} {t('min')}</span></div>}
        <button className="btn small" style={{ marginInlineStart: 'auto' }} onClick={() => speak(lines.join('. '), settings.lang)}><Icon name="volume" />{t('readAloud')}</button>
        <label className="switch" style={{ marginInlineStart: 0 }}><span>{t('noStairs')}</span>
          <input type="checkbox" role="switch" checked={acc} onChange={e => setAcc(e.target.checked)} /></label>
      </div>
      {data?.error && <p className="note warn">{t('noRoute')}</p>}
      {route && (
        <div className="route-body">
          <div className="mapcard"><MapSvg map={map} path={route.path} steps={route.steps} t={t} destLabel={data.room.name} /></div>
          <aside className="route-side">
            
            <div className="qrcard">
              {qr && link ? (
                <>
                  <img src={qr} alt="" />
                  <div className="qt">
                    <span><Icon name="phone" /> {t('scanQr')}</span>

                    <a
                      className="mobile-link"
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="external-link" />
                      {t('openOnPhone')}
                    </a>

                    <span className="phone-url">{link}</span>

                    {s?.mobile && (
                      <span className="pill">{t('sentToPhone')}</span>
                    )}
                  </div>
                </>
              ) : <p className="sub">{t('loading')}</p>}
            </div>

            <ol className="stepcards" aria-label={t('stepsTitle')}>
              {route.steps.map((st, i) => (
                <li key={i}><span className={'badge' + (i === route.steps.length - 1 ? ' end' : '')}>{i + 1}</span><span className="grow">{stepText(t, st).replace(/ \(\d+ [^)]*\)$/, '')}</span><span className="sub nowrap">{st.m} {t('m')}</span></li>))}
            </ol>
          </aside>
        </div>
      )}
    </section>
  );
}

// Page du téléphone, ouverte par le QR code : une seule page, sans défilement (prochaine étape, plan zoomé sur le trajet).
export function Trip({ sid }) {
  const { t, settings, setSettings } = useApp();
  const { s, gone } = useSession(sid, true);
  const [map, setMap] = useState(null);
  const [all, setAll] = useState(false);
  useEffect(() => { fetch('/api/map').then(r => r.json()).then(setMap); }, []);
  useEffect(() => { if (s?.lang) setSettings({ lang: s.lang }); }, [s?.lang, setSettings]);
  if (gone) return <div className="m-center"><p className="note warn">{t('expired')}</p></div>;
  if (!s) return <div className="m-center"><p className="sub">{t('loading')}</p></div>;
  const steps = s.route?.steps ?? [];
  const lines = s.route ? [...steps.map(x => stepText(t, x)), `${t('arrive')} ${s.room.name}`] : [];
  const cur = steps[0];
  return (
    <>
      <div className="m-head">
        <h1>{s.room.name}</h1>
        {s.route && !s.arrived && <span className="chip-m">{s.route.total} {t('m')} · {s.route.minutes} {t('min')}</span>}
      </div>
      <p className="m-where">{s.time} · {t('youAreHere')} : {t('n_' + s.pos)}{!s.tracked && <><br />{t('untracked')}</>}</p>
      {s.rerouted && !s.arrived && (
        <div className="banner warn" style={{ margin: 0, padding: '.5rem .8rem', fontSize: '.9rem' }}>
          <span>{t('rerouted')}{s.out.length > 0 && ` ${s.out.map(n => `${t('n_' + n)} (${t('outOfService')})`).join(', ')}`}</span>
        </div>)}
      {s.arrived ? <div className="m-done">{t('arrive')} {s.room.name}</div>
        : !s.route ? <p className="note warn">{t('noRoute')}</p>
        : cur && (
          <div className="m-next">
            <Icon name={STEP_ICON[cur.kind]} />
            <div>
              <div className="k">{t('nextStep')} · {t('stepN', { n: 1, m: steps.length })}</div>
              <div className="v">{stepText(t, cur)}</div>
              {steps[1] && <div className="then">{t('thenStep')} : {stepText(t, steps[1])}</div>}
            </div>
          </div>)}
      <div className="m-map">{map && <MapSvg fit map={{ ...map, out: s.out }} path={s.route?.path ?? []} steps={steps} pos={s.pos} destLabel={s.room.name} t={t} />}</div>
      <div className="m-actions">
        <button className="btn" onClick={() => setAll(true)}><Icon name="list" />{t('stepsTitle')}</button>
        <button className="btn" onClick={() => speak(lines.join('. '), settings.lang)}><Icon name="volume" />{t('readAloud')}</button>
      </div>
      {all && (
        <div className="sheet" onClick={() => setAll(false)}>
          <div onClick={e => e.stopPropagation()}>
            <b style={{ fontSize: '1.2rem' }}>{t('stepsTitle')}</b>
            <ol>{lines.map((l, i) => <li key={i} className={i === 0 ? 'cur' : undefined}><span className={'badge' + (i === lines.length - 1 ? ' end' : '')}>{i + 1}</span><span>{l}</span></li>)}</ol>
            <button className="btn primary big" onClick={() => setAll(false)}>{t('close')}</button>
          </div>
        </div>)}
    </>
  );
}
