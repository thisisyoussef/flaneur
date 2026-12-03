import * as G from "./google.js";
import { dist, distToLine, maxDetour, rad, rankRoutes, scoreRoute, simplify } from "./route-ranking.js";
// Flâneur: take the scenic route.

const OSRM = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/";
const PHOTON = "https://photon.komoot.io/api/";
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const COLORS = ["#1F3D2B", "#F2A541", "#E4572E", "#7A9E7E"];
const FAST_COLOR = "#9C9A90";

const $ = (s) => document.querySelector(s);
const state = { from: null, to: null, routes: [], sel: 0, pois: [], prefs: new Set(["green", "life", "arch", "water"]) };

// ---------- map ----------
const START = [42.5803, -83.1497];
const toLL = (c) => [c[1], c[0]];
function leafletMap() {
  const map = L.map("map", { zoomControl: false, attributionControl: true }).setView(START, 13);
  L.control.zoom({ position: "topright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "tiles", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  return {
    kind: "osm",
    center() { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
    marker(ll, html, o = {}) {
      const m = L.marker(toLL(ll), { icon: L.divIcon({ html, className: "", iconSize: o.size, iconAnchor: o.size.map((x) => x / 2) }), zIndexOffset: o.z || 0 }).addTo(map);
      if (o.title) m.bindPopup(`<div class="poi-pop">${o.titleHtml}</div>`, { closeButton: false });
      return m;
    },
    clearLines() { layer.clearLayers(); },
    line(coords, st, onClick) {
      const pl = L.polyline(coords.map(toLL), { color: st.color, weight: st.weight, opacity: st.opacity, lineCap: "round", lineJoin: "round", dashArray: st.dash ? "1 9" : null }).addTo(layer);
      if (onClick) pl.on("click", onClick);
    },
    fit(coords, p) { map.fitBounds(L.latLngBounds(coords.map(toLL)), { paddingTopLeft: [p.left, p.top], paddingBottomRight: [p.right, p.bottom] }); },
    flyTo(ll, z) { map.flyTo(toLL(ll), z); },
  };
}
const USE_G = !!window.FLANEUR_GKEY;
let M;
if (USE_G) {
  try { M = await G.makeMap(document.getElementById("map"), START); }
  catch (e) { console.info("Google map unavailable, using OSM", e); }
}
if (!M) M = leafletMap();
document.body.dataset.map = M.kind;
const center = () => M.center();
const markers = { from: null, to: null };
let poiMarkers = [];

// ---------- geocoding ----------
function setupSuggest(inputId, listId, key) {
  const input = $(inputId), list = $(listId);
  let t, items = [], act = -1;
  input.addEventListener("input", () => {
    clearTimeout(t);
    state[key] = null;
    const q = input.value.trim();
    if (q.length < 3) { list.innerHTML = ""; return; }
    t = setTimeout(async () => {
      const c = center();
      try {
        if (USE_G) { items = await G.autocomplete(q, c); act = -1; render(); return; }
        const r = await fetch(`${PHOTON}?q=${encodeURIComponent(q)}&limit=5&lat=${c.lat}&lon=${c.lng}`);
        const j = await r.json();
        items = j.features.map((f) => ({
          name: f.properties.name || f.properties.street || q,
          sub: [f.properties.housenumber && f.properties.street ? `${f.properties.housenumber} ${f.properties.street}` : f.properties.street, f.properties.city, f.properties.state].filter(Boolean).join(", "),
          ll: f.geometry.coordinates,
        }));
        act = -1;
        render();
      } catch { /* offline */ }
    }, 250);
  });
  function render() {
    list.innerHTML = items.map((it, i) => `<li data-i="${i}" class="${i === act ? "act" : ""}">${esc(it.name)}<small>${esc(it.sub)}</small></li>`).join("");
  }
  async function pick(i) {
    const it = items[i];
    if (!it) return;
    input.value = it.name;
    list.innerHTML = "";
    try { if (!it.ll) it.ll = await G.placeLL(it.id); } catch { return; }
    state[key] = { name: it.name, ll: it.ll };
    placeMarker(key);
  }
  list.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) pick(+li.dataset.i); });
  input.addEventListener("keydown", (e) => {
    if (!items.length || !list.innerHTML) return;
    if (e.key === "ArrowDown") { act = Math.min(items.length - 1, act + 1); render(); e.preventDefault(); }
    if (e.key === "ArrowUp") { act = Math.max(0, act - 1); render(); e.preventDefault(); }
    if (e.key === "Enter" && act >= 0) { pick(act); e.preventDefault(); }
  });
  input.addEventListener("blur", () => setTimeout(() => (list.innerHTML = ""), 150));
}
async function geocodeOnce(q) {
  const c = center();
  if (!q.trim()) throw new Error("Add a start and a destination.");
  if (USE_G) { try { return await G.geocode(q, c); } catch (e) { if (/find/.test(e.message)) throw e; } }
  const r = await fetch(`${PHOTON}?q=${encodeURIComponent(q)}&limit=1&lat=${c.lat}&lon=${c.lng}`);
  const j = await r.json();
  if (!j.features.length) throw new Error(`Couldn't find “${q}”`);
  return { name: q, ll: j.features[0].geometry.coordinates };
}
function placeMarker(key) {
  if (!state[key]) return;
  if (markers[key]) markers[key].remove();
  const html = `<div style="width:18px;height:18px;box-sizing:border-box;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3);background:${key === "from" ? "#1F3D2B" : "#E4572E"}"></div>`;
  markers[key] = M.marker(state[key].ll, html, { size: [18, 18], z: 1000 });
  if (state.from && state.to) fitTo([state.from.ll, state.to.ll]);
  else M.flyTo(state[key].ll, 15);
}
function fitTo(coords) {
  const mobile = innerWidth < 700;
  const panel = document.getElementById("panel");
  const bottom = mobile ? Math.max(80, Math.round(innerHeight - panel.getBoundingClientRect().top) + 16) : 60;
  M.fit(coords, mobile ? { top: 50, left: 30, right: 30, bottom } : { top: 60, left: 450, right: 60, bottom: 60 });
}

$("#locate").addEventListener("click", () => {
  if (!navigator.geolocation) return;
  status("Finding you…");
  navigator.geolocation.getCurrentPosition(
    (p) => {
      state.from = { name: "My location", ll: [p.coords.longitude, p.coords.latitude] };
      $("#from").value = "My location";
      status("");
      placeMarker("from");
    },
    () => status("Location is off. Type a starting point instead."),
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

// ---------- prefs ----------
$("#chips").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  b.classList.toggle("on");
  b.classList.contains("on") ? state.prefs.add(b.dataset.k) : state.prefs.delete(b.dataset.k);
  if (state.routes.length) rerank();
});
const alive = $("#alive");
function updateDetourLabel() {
  $("#detour-label").textContent = alive.value < 5 ? "fastest only" : `up to +${Math.round(maxDetour(alive.value) * 100)}% time`;
}
alive.addEventListener("input", updateDetourLabel);
alive.addEventListener("change", () => state.routes.length && rerank());
updateDetourLabel();

// ---------- data ----------
async function osrm(coords) {
  if (USE_G) { try { return await G.routes(coords); } catch (e) { console.info("Google routing failed, using OSRM", e.message); } }
  const path = coords.map((c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`).join(";");
  const alt = coords.length === 2 ? "&alternatives=3" : "";
  const r = await fetch(`${OSRM}${path}?overview=full&geometries=geojson&continue_straight=false${alt}`, { signal: AbortSignal.timeout(15000) }).catch(() => { throw new Error("Routing is slow right now. Try again in a moment."); });
  if (!r.ok) throw new Error("Routing is busy. Try again in a moment.");
  const j = await r.json();
  if (j.code !== "Ok") throw new Error("No walking route found.");
  return j.routes.map((rt) => ({ line: rt.geometry.coordinates, dur: rt.duration, dist: rt.distance }));
}

async function overpass(bbox) {
  const [s, w, n, e] = bbox;
  const b = `${s},${w},${n},${e}`;
  const q = `[out:json][timeout:25];
(
  nwr["leisure"~"^(park|garden|nature_reserve|playground)$"](${b});
  nwr["landuse"~"^(forest|meadow|village_green|recreation_ground)$"](${b});
  nwr["natural"~"^(wood|water|beach)$"](${b});
  way["waterway"~"^(river|stream|canal)$"](${b});
  node["amenity"~"^(cafe|restaurant|bar|pub|ice_cream|marketplace|library|theatre|cinema|arts_centre|fountain)$"](${b});
  node["shop"~"^(bakery|books|florist|deli|coffee|art|gift|clothes|antiques|music)$"](${b});
  nwr["historic"](${b});
  nwr["tourism"~"^(artwork|attraction|museum|gallery|viewpoint)$"](${b});
  nwr["amenity"="place_of_worship"](${b});
  nwr["heritage"](${b});
  way["highway"~"^(pedestrian|footway|path|living_street)$"]["name"](${b});
  way["highway"~"^(trunk|primary|motorway)$"](${b});
);
out center bb tags qt 4000;`;
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      return j.elements.map(classify).filter(Boolean);
    } catch (e) { lastErr = e; }
  }
  console.warn("overpass failed", lastErr);
  return [];
}

function classify(el) {
  const t = el.tags || {};
  const ll = el.type === "node" ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;
  if (!ll) return null;
  const name = t.name || "";
  let k = null, radius = 40, w = 1;
  if (/^(park|garden|nature_reserve)$/.test(t.leisure) || /^(forest|meadow|village_green|recreation_ground)$/.test(t.landuse) || t.natural === "wood") { k = "green"; radius = 140; w = name ? 3 : 1.5; }
  else if (t.leisure === "playground") { k = "green"; radius = 50; w = 0.6; }
  else if (t.natural === "water" || t.natural === "beach" || t.waterway) { k = "water"; radius = 160; w = 2.5; }
  else if (t.amenity === "fountain") { k = "water"; radius = 40; w = 1; }
  else if (t.historic || t.heritage || /^(artwork|attraction|museum|gallery|viewpoint)$/.test(t.tourism) || t.amenity === "place_of_worship") { k = "arch"; radius = 55; w = name ? 2 : 1; }
  else if (t.amenity || t.shop) { k = "life"; radius = 35; w = t.amenity === "cafe" || t.shop === "bakery" || t.shop === "books" ? 1.4 : 1; }
  else if (/^(pedestrian|footway|path|living_street)$/.test(t.highway) && /river|lake|harbou?r|canal|water|creek|pier/i.test(name)) { k = "water"; radius = 30; w = 2.5; }
  else if (/^(pedestrian|footway|path|living_street)$/.test(t.highway)) { k = "quiet"; radius = 25; w = 1.2; }
  else if (/^(trunk|primary|motorway)$/.test(t.highway)) { k = "loud"; radius = 30; w = 1; }
  if (!k) return null;
  const bb = el.bounds ? [el.bounds.minlon, el.bounds.minlat, el.bounds.maxlon, el.bounds.maxlat] : null;
  if (bb && (k === "green" || k === "water")) radius = 35;
  return { k, ll, bb, name, radius, w, kind: t.amenity || t.shop || t.leisure || t.historic || t.tourism || t.natural || t.waterway || t.landuse || t.highway };
}

// ---------- candidate generation ----------
function pickWaypoints(pois, a, b, base, limit) {
  const direct = dist(a, b);
  const budget = Math.max(direct, base.dist) * (1 + limit) * 1.05;
  const cands = [];
  const seen = [];
  const anchors = pois.filter((p) => p.k !== "loud" && p.k !== "quiet" && (p.name || p.k === "green" || p.k === "water"));
  // life clusters: group cafes into hotspots
  const life = pois.filter((p) => p.k === "life");
  for (const p of anchors) {
    const da = dist(a, p.ll), db = dist(p.ll, b);
    if (da + db > budget || da < 80 || db < 80) continue;
    let val = p.w;
    if (p.k === "life") val += life.filter((q) => dist(q.ll, p.ll) < 120).length * 0.5;
    if (!state.prefs.has(p.k) && p.k !== "life") val *= 0.3;
    if (p.k === "life" && !state.prefs.has("life")) val *= 0.3;
    const offLine = distToLine(p.ll, base.line);
    if (offLine < 30) continue; // already on fastest path
    val = val / (1 + (da + db - direct) / 400);
    cands.push({ p, val });
  }
  cands.sort((x, y) => y.val - x.val);
  const out = [];
  for (const c of cands) {
    if (seen.some((s) => dist(s, c.p.ll) < Math.max(150, direct * 0.12))) continue;
    seen.push(c.p.ll);
    out.push(c.p);
    if (out.length >= 6) break;
  }
  return out;
}

// ---------- main search ----------
let poiCache = { key: "", pois: [] };
async function search() {
  try {
    $("#go").disabled = true;
    if (!state.from) state.from = await geocodeOnce($("#from").value);
    if (!state.to) state.to = await geocodeOnce($("#to").value);
    placeMarker("from"); placeMarker("to");
    const a = state.from.ll, b = state.to.ll;
    if (dist(a, b) > 15000) throw new Error("Flâneur is built for walks. Try somewhere under 15 km.");
    status("Finding the fastest way…");
    const base = await osrm([a, b]);
    const fastest = base[0];
    status("Looking for parks, cafés and beautiful streets nearby…");
    const pad = Math.max(0.004, dist(a, b) / 111320 * 0.35);
    const bbox = [Math.min(a[1], b[1]) - pad, Math.min(a[0], b[0]) - pad / Math.cos(rad(a[1])), Math.max(a[1], b[1]) + pad, Math.max(a[0], b[0]) + pad / Math.cos(rad(a[1]))];
    const key = bbox.map((x) => x.toFixed(3)).join(",");
    if (poiCache.key !== key) {
      let pois = USE_G ? await G.pois(a, b, Math.max(dist(a, b), fastest.dist * 0.7)) : [];
      if (!pois.length) pois = await overpass(bbox);
      poiCache = { key, pois };
    }
    // ignore places at the start or end themselves (your own building isn't a discovery)
    state.pois = poiCache.pois.filter((p) => dist(p.ll, a) > 120 && dist(p.ll, b) > 120);

    status("Walking the options for you…");
    const routes = base.map((r, i) => ({ ...r, via: null, alt: i }));
    const wps = pickWaypoints(state.pois, a, b, fastest, 0.4);
    const jobs = wps.map((p) => osrm([a, p.ll, b]).then(([r]) => r.dur <= fastest.dur * 1.45 && routes.push({ ...r, via: p })).catch(() => {}));
    // two-stop combo through the two best anchors, ordered along the way
    if (wps.length >= 2) {
      const [p1, p2] = wps.slice(0, 2).sort((x, y) => dist(a, x.ll) - dist(a, y.ll));
      jobs.push(osrm([a, p1.ll, p2.ll, b]).then(([r]) => r.dur <= fastest.dur * 1.45 && routes.push({ ...r, via: p1, via2: p2 })).catch(() => {}));
    }
    await Promise.all(jobs);
    state.all = routes.map((r) => scoreRoute(r, state.pois));
    state.fastest = state.all[0];
    rerank(true);
    if (!state.pois.length) status("Map details are slow right now, so scores may be rough. Try again soon for a better pick.");
    else status("");
    const u = new URL(location);
    u.searchParams.set("from", `${a[1].toFixed(5)},${a[0].toFixed(5)}`);
    u.searchParams.set("to", `${b[1].toFixed(5)},${b[0].toFixed(5)}`);
    u.searchParams.set("fromName", $("#from").value);
    u.searchParams.set("toName", $("#to").value);
    history.replaceState(null, "", u);
  } catch (e) {
    status(e.message || "Something went wrong.");
  } finally {
    $("#go").disabled = false;
  }
}

function rerank(fit) {
  state.routes = rankRoutes(state.all, state.fastest, state.prefs, Number(alive.value));
  if (alive.value >= 5 && state.routes.length === 1) setTimeout(() => status("The fastest way is already the most alive one here. Slide right for longer wanders."), 0);
  state.sel = 0;
  draw(fit);
  list();
}

// ---------- render ----------
function describe(r) {
  const n = r.near;
  const named = (arr) => arr.filter((p) => p.name).sort((x, y) => y.w - x.w);
  const bits = [];
  const park = named(n.green)[0];
  if (park) bits.push(`past ${park.name}`);
  else if (r.via && r.via.name) bits.push(`via ${r.via.name}`);
  const cafes = n.life.filter((p) => /cafe|coffee|bakery/.test(p.kind)).length;
  const life = n.life.length;
  if (cafes) bits.push(`${cafes} café${cafes > 1 ? "s" : ""}`);
  if (life - cafes > 2) bits.push(`${life - cafes} shops & spots`);
  const arch = named(n.arch)[0];
  if (arch) bits.push(arch.name);
  else if (n.arch.length) bits.push(`${n.arch.length} landmark${n.arch.length > 1 ? "s" : ""}`);
  const water = named(n.water)[0];
  if (water) bits.push(`along ${water.name}`);
  return bits.slice(0, 3).join(" · ") || (r === state.fastest ? "the direct way" : "a calmer way through quieter streets");
}
function title(r, i) {
  if (r === state.fastest) return "The fastest way";
  const s = r.sub;
  const top = Object.entries(s).filter(([k]) => state.prefs.has(k)).sort((x, y) => y[1] - x[1])[0];
  const names = { green: "The green way", life: "The lively way", arch: "The beautiful way", water: "The waterside way", quiet: "The quiet way" };
  if (i === 0) return "The scenic route";
  const used = state.routes.slice(0, i).map((x) => x._title);
  let t = names[top?.[0]] || "The wander";
  if (used.includes(t)) t = ["The wander", "The detour", "The long way round"].find((x) => !used.includes(x));
  return t;
}
function fmtMin(s) { return Math.max(1, Math.round(s / 60)); }

function list() {
  const f = state.fastest;
  state.routes.forEach((r, i) => (r._title = title(r, i)));
  $("#routes").innerHTML = state.routes.map((r, i) => {
    const extra = fmtMin(r.dur) - fmtMin(f.dur);
    const color = r === f ? FAST_COLOR : COLORS[i % COLORS.length];
    const tags = [];
    if (r.near.green.length) tags.push(`🌳 ${r.near.green.length}`);
    if (r.near.life.length) tags.push(`☕ ${r.near.life.length}`);
    if (r.near.arch.length) tags.push(`🏛 ${r.near.arch.length}`);
    if (r.near.water.length) tags.push(`💧 ${r.near.water.length}`);
    const gmaps = gmapsLink(r);
    return `<li class="route ${i === state.sel ? "sel" : ""}" data-i="${i}">
      <div class="top"><h3><span class="swatch" style="background:${color}"></span>${esc(r._title)}</h3>
      <span class="time">${fmtMin(r.dur)} min ${r !== f && extra > 0 ? `<span class="extra">+${extra}</span>` : r !== f ? `<span class="extra">same time</span>` : ""}</span></div>
      <p class="why">${esc(describe(r))}</p>
      <div class="bar" title="Aliveness"><i style="width:${Math.round(r.alive * 100)}%"></i></div>
      <div class="tags">${tags.map((t) => `<span>${t}</span>`).join("")}<span>${(r.dist / 1000).toFixed(1)} km</span></div>
      ${i === state.sel ? `<a class="open" href="${gmaps}" target="_blank" rel="noopener">Walk it with turn-by-turn →</a>` : ""}
    </li>`;
  }).join("");
}
$("#routes").addEventListener("click", (e) => {
  if (e.target.closest("a")) return;
  const li = e.target.closest(".route");
  if (!li) return;
  state.sel = +li.dataset.i;
  draw(false);
  list();
});
function showSel() { const el = document.querySelector('.route.sel'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }

function gmapsLink(r) {
  const a = state.from.ll, b = state.to.ll;
  const wp = [r.via, r.via2].filter(Boolean).map((p) => `${p.ll[1]},${p.ll[0]}`).join("|");
  const u = new URL("https://www.google.com/maps/dir/");
  u.searchParams.set("api", "1");
  u.searchParams.set("origin", `${a[1]},${a[0]}`);
  u.searchParams.set("destination", `${b[1]},${b[0]}`);
  u.searchParams.set("travelmode", "walking");
  if (wp) u.searchParams.set("waypoints", wp);
  return u.toString();
}

function draw(fit) {
  M.clearLines();
  const order = state.routes.map((r, i) => i).sort((x, y) => (x === state.sel) - (y === state.sel));
  for (const i of order) {
    const r = state.routes[i], sel = i === state.sel;
    const color = r === state.fastest ? FAST_COLOR : COLORS[i % COLORS.length];
    const z = sel ? 10 : 1;
    if (r !== state.fastest) M.line(r.line, { color: "#fff", weight: sel ? 11 : 7, opacity: 0.9, z });
    M.line(r.line, { color, weight: sel ? 6 : 4, opacity: sel ? 1 : 0.6, dash: r === state.fastest, z: z + 1 },
      () => { state.sel = i; draw(false); list(); showSel(); $("#panel").classList.remove("min"); });
  }
  // POIs on selected route
  poiMarkers.forEach((m) => m.remove());
  poiMarkers = [];
  const r = state.routes[state.sel];
  const icons = { green: "🌳", life: "☕", arch: "🏛", water: "💧" };
  const shown = ["green", "arch", "water", "life"].flatMap((k) => r.near[k].filter((p) => p.name).slice(0, k === "life" ? 6 : 4));
  for (const p of shown) {
    const html = `<div style="font-size:16px;background:#FBF6EC;border-radius:50%;width:26px;height:26px;display:grid;place-items:center;box-shadow:0 1px 4px rgba(0,0,0,.25);cursor:pointer">${icons[p.k]}</div>`;
    poiMarkers.push(M.marker(p.ll, html, { size: [26, 26], title: p.name, titleHtml: esc(p.name) }));
  }
  if (fit) fitTo(state.routes.flatMap((r) => simplify(r.line)));
}

function status(msg) { const s = $("#status"); s.hidden = !msg; s.textContent = msg; }
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

$("#form").addEventListener("submit", (e) => { e.preventDefault(); search(); });
setupSuggest("#from", "#from-s", "from");
setupSuggest("#to", "#to-s", "to");

// mobile sheet toggle
$("#grab").addEventListener("click", () => $("#panel").classList.toggle("min"));

// deep links: ?from=lat,lon&to=lat,lon
const qs = new URLSearchParams(location.search);
function parseLL(v) { const m = v && v.split(",").map(Number); return m && m.length === 2 && m.every(Number.isFinite) ? [m[1], m[0]] : null; }
const qf = parseLL(qs.get("from")), qt = parseLL(qs.get("to"));
setTimeout(() => {
  if (qf && qt) {
    state.from = { name: "Start", ll: qf }; state.to = { name: "Destination", ll: qt };
    $("#from").value = qs.get("fromName") || "Start";
    $("#to").value = qs.get("toName") || "Destination";
    search();
  }
}, 0);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
