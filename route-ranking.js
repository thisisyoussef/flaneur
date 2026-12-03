const R = 6371000;
export const rad = (d) => (d * Math.PI) / 180;
export function dist(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// distance from point p to polyline (approx, local equirectangular)
export function distToLine(p, line) {
  const k = Math.cos(rad(p[1]));
  const P = [p[0] * k, p[1]];
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const A = [line[i - 1][0] * k, line[i - 1][1]], B = [line[i][0] * k, line[i][1]];
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const L = dx * dx + dy * dy;
    let t = L ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = A[0] + t * dx - P[0], qy = A[1] + t * dy - P[1];
    const d = Math.sqrt(qx * qx + qy * qy) * 111320;
    if (d < best) best = d;
  }
  return best;
}

export function scoreRoute(rt, pois) {
  const near = { green: [], life: [], arch: [], water: [], quiet: [], loud: [] };
  // cheap prefilter by bbox
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const c of rt.line) { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); }
  const pad = 0.002;
  const line = simplify(rt.line);
  for (const p of pois) {
    if (p.ll[0] < w - pad || p.ll[0] > e + pad || p.ll[1] < s - pad || p.ll[1] > n + pad) continue;
    if (p.bb && touchesBox(line, p.bb, p.radius)) near[p.k].push(p);
    else if (!p.bb && distToLine(p.ll, line) <= p.radius) near[p.k].push(p);
  }
  const km = Math.max(0.3, rt.dist / 1000);
  const sum = (arr) => arr.reduce((a, p) => a + p.w, 0);
  const sub = {
    green: Math.min(1, sum(near.green) / (4 * km)),
    life: Math.min(1, sum(near.life) / (10 * km)),
    arch: Math.min(1, sum(near.arch) / (4 * km)),
    water: Math.min(1, sum(near.water) / (2.5 * km)),
    quiet: Math.min(1, sum(near.quiet) / (3 * km)),
  };
  const loud = Math.min(1, near.loud.length / (6 * km));
  rt.near = near;
  rt.sub = sub;
  rt.loud = loud;
  return rt;
}
function touchesBox(line, bb, m) {
  const dLat = m / 111320, dLon = dLat / Math.cos(rad(bb[1]));
  // ignore giant areas (whole-city landuse) to avoid false positives
  if ((bb[2] - bb[0]) * (bb[3] - bb[1]) > 0.0004) return false;
  return line.some((c) => c[0] >= bb[0] - dLon && c[0] <= bb[2] + dLon && c[1] >= bb[1] - dLat && c[1] <= bb[3] + dLat);
}
function aliveness(rt, preferences) {
  const keys = [...preferences];
  if (!keys.length) return 0;
  let s = keys.reduce((a, k) => a + rt.sub[k], 0) / keys.length;
  s -= (preferences.has("quiet") ? 0.35 : 0.15) * rt.loud;
  // variety bonus: serendipity loves a mix
  const variety = ["green", "life", "arch", "water"].filter((k) => rt.near[k].length).length;
  s += variety * 0.04;
  return Math.max(0, Math.min(1, s));
}
export function simplify(line) {
  if (line.length < 200) return line;
  const step = Math.ceil(line.length / 200);
  return line.filter((_, i) => i % step === 0 || i === line.length - 1);
}

function overlap(a, b) {
  const sa = simplify(a.line), sb = simplify(b.line);
  let hit = 0;
  for (const p of sa) if (distToLine(p, sb) < 25) hit++;
  return hit / sa.length;
}

export function maxDetour(value) {
  return 0.05 + (value / 100) * 0.35;
}

export function rankRoutes(routes, fastest, preferences, detour) {
  const limit = maxDetour(detour);
  const pool = routes.filter((r) => r !== fastest && !r.dropped && (r.dur - fastest.dur) / fastest.dur <= limit + 0.001);
  const weight = detour / 100; // how much the user trades time for life
  for (const r of [fastest, ...pool]) {
    r.alive = aliveness(r, preferences);
    const extra = (r.dur - fastest.dur) / fastest.dur;
    r.rank = r.alive - (1 - weight) * extra * 1.5 - extra * 0.4;
  }
  pool.sort((x, y) => y.rank - x.rank);
  const picks = [];
  for (const r of pool) {
    if (r.alive <= fastest.alive + 0.005) continue;
    if (picks.some((p) => overlap(p, r) > 0.85) || overlap(fastest, r) > 0.92) continue;
    picks.push(r);
    if (picks.length === 3) break;
  }
  return detour < 5 ? [fastest] : [...picks, fastest];
}
