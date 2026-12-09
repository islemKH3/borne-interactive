// Plan du campus sous forme de graphe : halls, couloirs, ascenseurs, escaliers.
export const NODES = {
  // Bâtiment A (la borne est au Hall A)
  A0:  { x: 40,  y: 250, kind: 'hall' },
  A0c: { x: 140, y: 250, kind: 'corridor' }, A1c: { x: 140, y: 150, kind: 'corridor' },
  EA:  { x: 175, y: 200, kind: 'elevator' },  SA:  { x: 105, y: 200, kind: 'stairs' },
  P:   { x: 250, y: 250, kind: 'corridor' },  // cour intérieure
  // Bâtiment B
  B0:  { x: 360, y: 250, kind: 'hall' },     B0c: { x: 460, y: 250, kind: 'corridor' }, B1c: { x: 360, y: 150, kind: 'corridor' },
  EB:  { x: 395, y: 200, kind: 'elevator' },  SB:  { x: 325, y: 200, kind: 'stairs' },
  // Bâtiment C (3 niveaux)
  C0:  { x: 570, y: 250, kind: 'hall' },     C1c: { x: 570, y: 150, kind: 'corridor' }, C2c: { x: 570, y: 50, kind: 'corridor' },
  EC:  { x: 605, y: 200, kind: 'elevator' },  SC:  { x: 535, y: 200, kind: 'stairs' },
};
// [noeud, noeud, mètres]. Le bâtiment A n'est relié à B et C que par le rez-de-chaussée (cour) ;
// B et C sont reliés au rez-de-chaussée (couloir B) et à l'étage 1 (passerelle) : un ascenseur en panne impose un détour.
export const EDGES = [
  ['A0', 'A0c', 30], ['A0c', 'P', 80], ['P', 'B0', 60], ['B0', 'B0c', 50], ['B0c', 'C0', 90], ['B1c', 'C1c', 90],
  ['A0c', 'EA', 6], ['EA', 'A1c', 6], ['A0c', 'SA', 6], ['SA', 'A1c', 6],
  ['B0', 'EB', 6], ['EB', 'B1c', 6], ['B0', 'SB', 6], ['SB', 'B1c', 6],
  ['C0', 'EC', 6], ['EC', 'C1c', 6], ['EC', 'C2c', 6], ['C0', 'SC', 6], ['SC', 'C1c', 6], ['SC', 'C2c', 6],
];

const meters = (a, b) => EDGES.find(([x, y]) => (x === a && y === b) || (x === b && y === a))[2];

// Plus court chemin (Dijkstra). accessible : évite les escaliers. out : noeuds hors service.
export function findRoute(from, to, { accessible = false, out = [] } = {}) {
  const blocked = n => out.includes(n) || (accessible && NODES[n].kind === 'stairs');
  const adj = Object.fromEntries(Object.keys(NODES).map(n => [n, []]));
  for (const [a, b, m] of EDGES) if (!blocked(a) && !blocked(b)) { adj[a].push([b, m]); adj[b].push([a, m]); }
  const dist = { [from]: 0 }, prev = {}, todo = new Set(Object.keys(NODES));
  while (todo.size) {
    let u = null;
    for (const n of todo) if (dist[n] !== undefined && (u === null || dist[n] < dist[u])) u = n;
    if (u === null) break;
    todo.delete(u);
    if (u === to) break;
    for (const [v, m] of adj[u]) if (dist[u] + m < (dist[v] ?? Infinity)) { dist[v] = dist[u] + m; prev[v] = u; }
  }
  if (dist[to] === undefined) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev[path[0]]);
  const steps = [];
  for (let i = 1; i < path.length; i++) {
    const n = path[i], kind = NODES[n].kind;
    if ((kind === 'elevator' || kind === 'stairs') && path[i + 1]) {
      steps.push({ kind, to: path[i + 1], m: meters(path[i - 1], n) + meters(n, path[i + 1]) });
      i++;
    } else steps.push({ kind: 'walk', to: n, m: meters(path[i - 1], n) });
  }
  return { path, steps, total: dist[to], minutes: Math.max(1, Math.ceil(dist[to] / 60)) };
}
