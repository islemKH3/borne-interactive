import { useCallback, useEffect, useState } from 'react';

const MW = `http://${location.hostname}:3002`; // middleware (flux d'état par Server-Sent Events + envoi d'événements)

// mw : dernier état décidé par le middleware (ui, règles actives, utilisateur, réglages). Null si le middleware est arrêté :
// la borne fonctionne alors comme avant, sans adaptation automatique.
export function useMiddleware(enabled = true) {
  const [mw, setMw] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource(`${MW}/stream`);
    es.onmessage = e => setMw(JSON.parse(e.data));
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setMw(null); };
    return () => es.close();
  }, [enabled]);
  const send = useCallback(ev => fetch(`${MW}/event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {}), []);
  return { mw, send };
}
