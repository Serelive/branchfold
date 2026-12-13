import { arrange, type Card, type Graph } from './goals';

export type Edge = { from: string; to: string; skip: boolean };

export function mapEdges(cards: Map<string, Card>): Edge[] {
  const edges: Edge[] = [];
  for (const { goal, key } of cards.values()) {
    if (!goal) continue;
    for (const id of goal.parents) {
      const parent = cards.get('g'+id)!;
      edges.push({ from: parent.key, to: key, skip: goal.level > parent.level + 1 });
    }
    for (const id of goal.projects) {
      const project = cards.get('p'+id);
      if (project) edges.push({ from: key, to: project.key, skip: project.level > goal.level + 1 });
    }
  }
  return edges;
}

// Edges follow layer order. Keep the two passes independent so shared
// parents and children don't pull unrelated branches into the selection.
export function selectionPaths(edges: Edge[], selected?: string) {
  const ancestors = new Set<string>(), descendants = new Set<string>();
  if (selected) {
    for (const { from, to } of edges) {
      if (from === selected || descendants.has(from)) descendants.add(to);
    }
    for (let i = edges.length - 1; i >= 0; i--) {
      const { from, to } = edges[i];
      if (to === selected || ancestors.has(to)) ancestors.add(from);
    }
  }
  return { ancestors, descendants };
}

export function removeLayer(graph: Graph, columns: Card[][], home: number, level: number) {
  if (columns.length <= 1 || columns[level - 1]?.length !== 0) return graph;
  const remaining = columns.filter((_, i) => i !== level - 1);
  const renumber = (n: number) => Math.min(remaining.length, n > level ? n - 1 : n);
  // Include temporarily missing project references when closing a gap.
  const layout = graph.layout && { depth: remaining.length, home: renumber(home),
    positions: graph.layout.positions.map(p => ({ ...p, level: renumber(p.level) })) };
  return arrange({ ...graph, layout }, remaining, renumber(home));
}

type Rank = Map<string, number>;
function ranks(columns: Card[][]): Rank {
  const rank = new Map<string, number>();
  for (const rows of columns) rows.forEach((card, i) => rank.set(card.key, (i + .5) / rows.length));
  return rank;
}

// Score each gap between layers. A skipped link leaves and enters via
// the bottom of the intervening layers, below all regular endpoints.
type Segment = { from?: string; to?: string };
function score(groups: Segment[][], rank: Rank) {
  let crossings = 0, span = 0;
  for (const edges of groups) {
    const pairs = edges.map(({ from, to }) => [from ? rank.get(from)! : 1, to ? rank.get(to)! : 1]);
    pairs.sort(([x, y], [u, v]) => x - u || y - v);
    const sorted: number[] = [];
    for (const [x, y] of pairs) {
      span += Math.abs(x - y);
      let lo = 0, hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sorted[mid] <= y) lo = mid + 1;
        else hi = mid;
      }
      crossings += sorted.length - lo;
      sorted.splice(lo, 0, y);
    }
  }
  return { crossings, span };
}

// Alternate barycenter sweeps. Keep the best order encountered, including
// the original. Unconnected cards keep their slots.
export function autoLayout(graph: Graph, columns: Card[][], home: number, edges: Edge[]) {
  const parents = new Map<string, string[]>(), children = new Map<string, string[]>();
  const levels = new Map(columns.flat().map(c => [c.key, c.level]));
  const links = columns.map((): Segment[] => []);
  const below = ''; // Card keys always start with g or p.
  for (const edge of edges) {
    const { from, to } = edge;
    const left = levels.get(from)! - 1;
    const right = levels.get(to)! - 1;
    if (edge.skip) {
      links[left].push({ from });
      links[right - 1].push({ to });
    } else links[left].push(edge);
    if (!parents.has(to)) parents.set(to, []);
    if (!children.has(from)) children.set(from, []);
    parents.get(to)!.push(edge.skip ? below : from);
    children.get(from)!.push(edge.skip ? below : to);
  }
  let best = columns;
  let cost = score(links, ranks(columns));
  for (const first of [parents, children]) {
    const rows = columns.map(col => col.slice());
    const rank = ranks(rows);
    rank.set(below, 1);
    for (let sweep = 0; sweep < 8; sweep++) {
      const forward = (first === parents) === (sweep % 2 === 0);
      const neighbors = forward ? parents : children;
      for (const col of forward ? rows : [...rows].reverse()) {
        const connected = col.filter(card => neighbors.has(card.key));
        if (connected.length < 2) continue;
        const ordered = connected.map(card => {
          const ids = neighbors.get(card.key)!;
          return { card, mean: ids.reduce((n, id) => n + rank.get(id)!, 0) / ids.length };
        }).sort((a, b) => a.mean - b.mean);
        let next = 0;
        col.forEach((card, i) => {
          if (!neighbors.has(card.key)) return;
          col[i] = ordered[next++].card;
          rank.set(col[i].key, (i + .5) / col.length);
        });
      }
      const candidate = score(links, rank);
      if (candidate.crossings < cost.crossings ||
          (candidate.crossings === cost.crossings && candidate.span < cost.span - 1e-8)) {
        best = rows.map(col => col.slice());
        cost = candidate;
      }
    }
  }
  return best === columns ? graph : arrange(graph, best, home);
}
