/**
 * Zufällige, aber je "Seed" reproduzierbare Auswahl für die Reihen auf Home.
 * Der Seed wechselt beim Neu-Mischen; innerhalb eines Seeds bleibt die Reihe stabil.
 */
export function newSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

/** mulberry32: kleiner, deterministischer Zufallsgenerator (Werte in [0, 1)). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Höchstens `count` Elemente in zufälliger, seed-abhängiger Reihenfolge; das Eingabe-Array bleibt unverändert. */
export function sampleItems<T>(items: readonly T[], count: number, seed: number): T[] {
  const copy = [...items];
  const random = seededRandom(seed);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy.slice(0, Math.max(0, count));
}
