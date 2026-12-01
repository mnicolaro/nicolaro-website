/* CAT Assessment Wall — National Catastrophe Intelligence (Phase 1 + Phase 2)
 * A second view of Weather Wall. Uses the same map and the same data downloads (window.WW).
 * Public data only: no insured locations, policies, claims, exposure values or company notes.
 *
 * Pipeline:  shared feeds → observations → grouped events → damage characteristics + priority index → UI
 *   Observations: NWS warnings/watches (kept locally after they expire), NWS/IEM storm reports,
 *                 NWS damage surveys, NWS river gauges, USGS earthquakes, SPC Day 1–2 outlooks.
 *   Phase 2:      NHC tropical cyclones, NIFC wildfire perimeters, NWS river forecasts, USGS ShakeMap, MRMS rainfall tiles,
 *                 estimated/surveyed footprints with Census population & housing units, CSV/GeoJSON exports.
 *   Priority index (0–100): severity 35 · population 25 · extent 15 · damage evidence 15 · escalation 10 (configurable).
 *   Missing factors are never treated as zero; they lower confidence and can withhold the score.
 */
(() => {
'use strict';
const W = window.WW;
if (!W) return;
const BUILD = '2.1.2';
// Shared files are resolved from this script's own address, never from the page address: switching views changes the
// address to /weather/cat/, which would otherwise send data/… requests to /weather/cat/data/… (the board opens /weather/ first).
const SELF = (document.currentScript && document.currentScript.src) || '';
const asset = p => { try { return new URL(p, SELF ? new URL('..', SELF) : location.href).href; } catch (e) { return p; } };
const VQ = /^https?:/.test(location.protocol) ? '?v=' + BUILD : '';   // cache-busting on the website only

// ---------------------------------------------------------------- utilities
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = W.esc;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const interp = (v, pts) => {                 // piecewise-linear, clamped
  if (v == null || isNaN(v)) return null;
  if (v <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (v <= pts[i][0]){
    const [a, fa] = pts[i-1], [b, fb] = pts[i]; return fa + (fb - fa)*(v - a)/(b - a);
  }
  return pts[pts.length-1][1];
};
const logInterp = (v, pts) => v == null || v <= 0 ? null : interp(Math.log10(v), pts.map(([x, y]) => [Math.log10(x), y]));
const fmtN = n => n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString();
const fmtMi = n => n == null ? 'N/A' : n >= 100 ? fmtN(n) : n.toFixed(1);
const ago = t => {
  if (!t) return '—';
  const m = Math.round((Date.now() - t)/60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m/60); if (h < 48) return h + ' h ago';
  return Math.round(h/24) + ' days ago';
};
const when = t => t ? new Date(t).toLocaleString([], {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'}) : '—';
const store = {
  get(k, d){ try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).toUpperCase().slice(-5).padStart(5, '0'); };
const ICON = {
  shield:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v6M12 16v1" stroke="currentColor" stroke-width="2"/></svg>',
  cloud:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 18h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.3 1.4A3.3 3.3 0 0 0 6.5 18z" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  refresh:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  gear:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="2"/></svg>',
  screen:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  layers:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  dots:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>',
  back:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  zoom:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2"/></svg>'
};

// ---------------------------------------------------------------- settings
const DEFAULTS = {
  startView:'last', theme:'dark', clock:true, period:24,
  cycle:true, cycleSec:20, resumeSec:60, chime:false, night:false, nightFrom:22, nightTo:6, demo:false,
  weights:{sev:35, pop:25, ext:15, dmg:15, esc:10},
  thresholds:{crit:80, high:65, elev:40},
  layers:{statenames:true, labels:true, warnings:true, forecast:true, surveys:true, dmgrep:true, hail:true, tornado:true, wind:true, flood:true, winter:true,
    quakes:true, radar:false, counties:false, states:true, pins:false,
    hailswath:true, fires:true, tropical:true, shake:true, rain:false, density:false},
  rainH:24,
  opacity:0.55
};
let C = Object.assign({}, DEFAULTS, store.get('cat.settings', {}));
C.weights = Object.assign({}, DEFAULTS.weights, C.weights);
C.thresholds = Object.assign({}, DEFAULTS.thresholds, C.thresholds);
C.layers = Object.assign({}, DEFAULTS.layers, C.layers);
const saveC = () => store.set('cat.settings', C);
if (!C.migr24){ C.period = 24; C.migr24 = true; saveC(); }   // 2.0.3: 24 hours became the default monitoring period

const PERIODS = [[24, '24 hours'], [72, '3 days'], [168, '7 days'], [720, '30 days']];
const periodLabel = h => 'Last ' + (PERIODS.find(p => p[0] === h) || [0, h + ' hours'])[1];

// ---------------------------------------------------------------- reference tables
const STATE_FIPS = {'01':'AL','02':'AK','04':'AZ','05':'AR','06':'CA','08':'CO','09':'CT','10':'DE','11':'DC','12':'FL','13':'GA','15':'HI','16':'ID','17':'IL',
  '18':'IN','19':'IA','20':'KS','21':'KY','22':'LA','23':'ME','24':'MD','25':'MA','26':'MI','27':'MN','28':'MS','29':'MO','30':'MT','31':'NE','32':'NV','33':'NH',
  '34':'NJ','35':'NM','36':'NY','37':'NC','38':'ND','39':'OH','40':'OK','41':'OR','42':'PA','44':'RI','45':'SC','46':'SD','47':'TN','48':'TX','49':'UT','50':'VT',
  '51':'VA','53':'WA','54':'WV','55':'WI','56':'WY','60':'AS','66':'GU','69':'MP','72':'PR','78':'VI'};
const REGION_OF = {};
for (const [r, list] of Object.entries({
  'Northeast':'ME NH VT MA RI CT NY NJ PA', 'Mid-Atlantic':'DE MD DC VA WV', 'Southeast':'NC SC GA FL AL MS TN KY',
  'South Central':'TX OK AR LA', 'Central Plains':'KS NE MO IA', 'Northern Plains':'ND SD MN', 'Great Lakes':'WI MI IL IN OH',
  'Rockies':'MT WY CO ID UT', 'Southwest':'AZ NM NV', 'West Coast':'CA OR WA', 'Alaska':'AK', 'Hawaii':'HI', 'Caribbean':'PR VI', 'Pacific Islands':'GU AS MP'
})) for (const st of list.split(' ')) REGION_OF[st] = r;
const REGIONS = [...new Set(Object.values(REGION_OF))];
const SOUTH = new Set('TX LA MS AL GA FL SC NC TN AR OK AZ NM'.split(' '));

// Property damage classification engine (potential damage — never verified damage)
const DAMAGE = {
  hail:     {label:'Hail', dmg:['Roofing','siding','windows','vehicles','skylights','HVAC','solar panels'], ops:[]},
  wind:     {label:'Straight-line wind', dmg:['Roof uplift','structural damage','trees','debris','utility interruption'], ops:['Utility disruption','Potential business interruption']},
  tornado:  {label:'Tornado', dmg:['Structural failure','debris impact','potentially extensive property destruction'], ops:['Utility disruption','Restricted access','Potential business interruption']},
  flood:    {label:'Flood', dmg:['Building inundation','contents','machinery','electrical equipment'], ops:['Transportation interruption','Restricted access','Potential business interruption']},
  hurricane:{label:'Hurricane / tropical', dmg:['Wind damage','water intrusion','storm surge','utility interruption'], ops:['Utility disruption','Transportation interruption','Restricted access','Infrastructure disruption','Potential business interruption']},
  surge:    {label:'Storm surge', dmg:['Building inundation','foundation scour','contents','machinery'], ops:['Restricted access','Infrastructure disruption']},
  wildfire: {label:'Wildfire', dmg:['Fire','smoke','ash','heat exposure','access restrictions'], ops:['Restricted access','Utility disruption','Potential business interruption']},
  freeze:   {label:'Freeze', dmg:['Burst pipes','frozen sprinkler systems','resulting water damage'], ops:['Potential business interruption']},
  snow:     {label:'Heavy snow', dmg:['Roof loading','structural stress','potential collapse'], ops:['Transportation interruption','Potential business interruption']},
  ice:      {label:'Ice storm', dmg:['Ice loading','falling trees','utility damage','access interruption'], ops:['Utility disruption','Transportation interruption']},
  lightning:{label:'Lightning', dmg:['Electrical damage','equipment damage','fire'], ops:[]},
  quake:    {label:'Earthquake', dmg:['Structural','foundation','contents','equipment damage'], ops:['Infrastructure disruption','Utility disruption','Potential business interruption']},
  heat:     {label:'Extreme heat', dmg:['Mechanical equipment failure','refrigeration','utility interruption'], ops:['Utility disruption']}
};
const FAMILY = {   // grouping rules: max gap between footprints (degrees), time gap (hours), max event span (degrees) and duration (hours)
  severe:{label:'Severe storms', d:1.0, t:4, span:5, hrs:18}, flood:{label:'Flooding', d:1.0, t:24, span:5, hrs:96}, winter:{label:'Winter storm', d:2.5, t:36, span:14},
  freeze:{label:'Freeze', d:3, t:48}, tropical:{label:'Tropical', d:4, t:72}, highwind:{label:'High wind', d:2, t:24, span:10},
  heat:{label:'Extreme heat', d:3, t:72}, wildfire:{label:'Wildfire', d:0.5, t:168}, quake:{label:'Earthquake', d:0.5, t:72},
  outlook:{label:'Forecast threat', d:0, t:0}
};
// NWS products considered by CAT: [peril, family, kind]
const ALERTS = {
  'Tornado Warning':['tornado','severe','warning'], 'Tornado Watch':['tornado','severe','watch'],
  'Severe Thunderstorm Warning':['wind','severe','warning'], 'Severe Thunderstorm Watch':['wind','severe','watch'],
  'Flash Flood Warning':['flood','flood','warning'], 'Flash Flood Watch':['flood','flood','watch'], 'Flood Warning':['flood','flood','warning'],
  'Flood Watch':['flood','flood','watch'], 'Coastal Flood Warning':['flood','flood','warning'], 'Lakeshore Flood Warning':['flood','flood','warning'],
  'Winter Storm Warning':['snow','winter','warning'], 'Blizzard Warning':['snow','winter','warning'], 'Ice Storm Warning':['ice','winter','warning'],
  'Lake Effect Snow Warning':['snow','winter','warning'], 'Snow Squall Warning':['snow','winter','warning'], 'Heavy Snow Warning':['snow','winter','warning'],
  'Winter Storm Watch':['snow','winter','watch'],
  'Hard Freeze Warning':['freeze','freeze','warning'], 'Freeze Warning':['freeze','freeze','warning'], 'Extreme Cold Warning':['freeze','freeze','warning'],
  'Wind Chill Warning':['freeze','freeze','warning'], 'Extreme Cold Watch':['freeze','freeze','watch'], 'Hard Freeze Watch':['freeze','freeze','watch'],
  'Hurricane Warning':['hurricane','tropical','warning'], 'Hurricane Watch':['hurricane','tropical','watch'], 'Typhoon Warning':['hurricane','tropical','warning'],
  'Tropical Storm Warning':['hurricane','tropical','warning'], 'Tropical Storm Watch':['hurricane','tropical','watch'],
  'Storm Surge Warning':['surge','tropical','warning'], 'Storm Surge Watch':['surge','tropical','watch'], 'Extreme Wind Warning':['hurricane','tropical','warning'],
  'High Wind Warning':['wind','highwind','warning'], 'Excessive Heat Warning':['heat','heat','warning'], 'Extreme Heat Warning':['heat','heat','warning'],
  'Fire Warning':['wildfire','wildfire','warning']
};
const PCLASS = [['crit','Critical','◆'], ['high','High','▲'], ['elev','Elevated','●'], ['mon','Monitor','○']];
const classOf = s => s == null ? null : s >= C.thresholds.crit ? 'crit' : s >= C.thresholds.high ? 'high' : s >= C.thresholds.elev ? 'elev' : 'mon';
const classInfo = k => PCLASS.find(p => p[0] === k) || ['na', 'Unscored', '◌'];
const PCOLOR = {crit:'#c1121f', high:'#f3722c', elev:'#f9c74f', mon:'#7d8fa9', na:'#5f7184'};
const STAGES = [null, ['Forecast threat','◌'], ['Active watch / warning','⚠'], ['Observed','◉'], ['Public damage reported','✱'], ['Official survey available','✔'], ['Historical','⌛']];
const DAMAGE_RE = /damag|destroy|roof|collaps|blown (off|out|down|over)|uproot|snapped|trees? (were |was )?(down|blown|uprooted)|limbs? down|power ?lines? (down|damaged)|poles? (down|snapped)|flooded (home|house|basement|business|road|street|structure|vehicle)|homes? flooded|water rescue|swept away|broken window|windows? (broken|shattered)|dented|siding|shingles|overturned|debris|barn|outbuilding|mobile home|totaled|evacuat|washed out/i;
const NODMG_RE = /\bno (known |reported |visible )?damage\b/i;

// ---------------------------------------------------------------- geometry helpers
const pip = (pt, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++){
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi)*(pt[1] - yi)/(yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const polysOf = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const inGeom = (pt, g) => polysOf(g).some(p => pip(pt, p[0]) && !p.slice(1).some(h => pip(pt, h)));
function bboxOf(g){
  const b = [180, 90, -180, -90];
  const walk = c => { if (typeof c[0] === 'number'){ if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; } else c.forEach(walk); };
  if (g && g.coordinates) walk(g.coordinates);
  return b;
}
const bboxUnion = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const bboxGap = (a, b) => {          // degrees between boxes (longitude scaled by latitude)
  const k = Math.cos(((a[1] + a[3] + b[1] + b[3])/4)*Math.PI/180);
  const dx = Math.max(0, a[0] - b[2], b[0] - a[2])*k, dy = Math.max(0, a[1] - b[3], b[1] - a[3]);
  return Math.hypot(dx, dy);
};
const cellArea = (lat, step) => (step*Math.cos(lat*Math.PI/180)*69.17)*(step*69.0);  // square miles
function ringArea(ring){             // square miles, equirectangular about the ring's mean latitude
  let lat0 = 0; for (const p of ring) lat0 += p[1]; lat0 /= ring.length;
  const kx = Math.cos(lat0*Math.PI/180)*69.17, ky = 69.0;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0]*kx)*(ring[i][1]*ky) - (ring[i][0]*kx)*(ring[j][1]*ky);
  return Math.abs(a/2);
}
const geomArea = g => polysOf(g).reduce((s, p) => s + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);
// sample points inside a polygon geometry: [[lon,lat,areaMi2],...]
function sampleGeom(g, step){
  const b = bboxOf(g), out = [];
  if (!step){ const span = Math.max(b[2] - b[0], b[3] - b[1]); step = span > 8 ? 0.2 : span > 3 ? 0.08 : span > 1 ? 0.04 : 0.02; }
  for (let y = b[1] + step/2; y < b[3]; y += step) for (let x = b[0] + step/2; x < b[2]; x += step)
    if (inGeom([x, y], g)) out.push([x, y, cellArea(y, step)]);
  if (!out.length && b[0] <= b[2]) out.push([(b[0] + b[2])/2, (b[1] + b[3])/2, 0]);
  return out;
}
// points along a line (for surveyed tracks)
function sampleLine(g, step = 0.02){
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  const out = [];
  for (const l of lines) for (let i = 1; i < l.length; i++){
    const [a, b] = [l[i-1], l[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])/step));
    for (let k = 0; k <= n; k++) out.push([a[0] + (b[0] - a[0])*k/n, a[1] + (b[1] - a[1])*k/n]);
  }
  return out;
}
function lineLengthMi(g){
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  let d = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++){
    const k = Math.cos(l[i][1]*Math.PI/180);
    d += Math.hypot((l[i][0] - l[i-1][0])*k*69.17, (l[i][1] - l[i-1][1])*69.0);
  }
  return d;
}
const roundGeom = g => {
  if (!g) return null;
  const r = c => typeof c[0] === 'number' ? [Math.round(c[0]*1000)/1000, Math.round(c[1]*1000)/1000] : c.map(r);
  return {type:g.type, coordinates:r(g.coordinates)};
};

// ---------------------------------------------------------------- counties (Census boundaries via us-atlas) + population
const CO = {list:[], byFips:new Map(), grid:new Map(), ready:false, failed:false, pop:null};
function loadScript(src){
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
}
async function loadCounties(){
  if (CO.ready || CO.loading) return CO.loading;
  CO.loading = (async () => {
    try {
      if (!window.US_COUNTIES_TOPO) await loadScript(asset('data/counties-10m.js') + VQ);
      const topo = window.US_COUNTIES_TOPO;
      const fc = window.topojson.feature(topo, topo.objects.counties);
      for (const f of fc.features){
        if (!f.geometry) continue;
        const fips = String(f.id).padStart(5, '0'), st = STATE_FIPS[fips.slice(0, 2)] || '';
        const bbox = bboxOf(f.geometry);
        const c = {fips, name:f.properties.name || fips, st, bbox, area:geomArea(f.geometry), geom:f.geometry,
          cx:(bbox[0] + bbox[2])/2, cy:(bbox[1] + bbox[3])/2};
        CO.list.push(c); CO.byFips.set(fips, c);
        for (let x = Math.floor(bbox[0]); x <= Math.floor(bbox[2]); x++) for (let y = Math.floor(bbox[1]); y <= Math.floor(bbox[3]); y++){
          const k = x + ',' + y; (CO.grid.get(k) || CO.grid.set(k, []).get(k)).push(c);
        }
      }
      CO.ready = true;
      W.srcMark('counties', true, null, Date.now());
      const m = W.map; if (m && m.getSource('cat-counties')) m.getSource('cat-counties').setData({type:'FeatureCollection',
        features:CO.list.map(c => ({type:'Feature', geometry:c.geom, properties:{f:c.fips}}))});
    } catch (e) { CO.failed = true; W.srcMark('counties', false, e); }
  })();
  return CO.loading;
}
function countyAt(lon, lat){
  const cand = CO.grid.get(Math.floor(lon) + ',' + Math.floor(lat)); if (!cand) return null;
  for (const c of cand) if (lon >= c.bbox[0] && lon <= c.bbox[2] && lat >= c.bbox[1] && lat <= c.bbox[3] && inGeom([lon, lat], c.geom)) return c;
  return null;
}
// County population is bundled (data/county-pop.js): ACS 2019-2023 5-year, public domain.
// The live api.census.gov request never succeeded from browsers, so there is no network dependency now.
async function loadPopulation(){
  if (CO.pop) return;
  try {
    if (!window.US_COUNTY_POP) await loadScript(asset('data/county-pop.js') + VQ);
    const P = window.US_COUNTY_POP; if (!P || !P.d) throw new Error('Population file missing');
    CO.pop = P.d; CO.hu = P.hu || null; CO.popInfo = P;
    try { localStorage.removeItem('cat.pop'); } catch (e) {}
    W.srcMark('census', true, null, Date.now());
  } catch (e) { W.srcMark('census', false, e); }
}
const popOf = fips => CO.pop && CO.pop[fips] != null ? CO.pop[fips] : null;
const huOf = fips => CO.hu && CO.hu[fips] != null ? CO.hu[fips] : null;

// ---------------------------------------------------------------- Phase 2: additional free public feeds (no keys, no accounts)
//   NHC tropical cyclones (NWS map services) · NIFC/WFIGS wildfire perimeters · NWS river forecasts · USGS ShakeMap contours
const P2 = {nhc:null, fires:null, rivfc:null, shake:new Map(), shakeBusy:new Set(), loading:{}};
const NHC = 'https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather_summary/MapServer';
const WFIGS = 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0';
const RIVFC = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/15';
async function getJSON(u){
  const r = await W.xfetch(u, {cache:'no-store'});
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (j && j.error) throw new Error((j.error.message || 'Service error').slice(0, 120));
  return j;
}
const fcOK = j => j && Array.isArray(j.features);
async function once(key, fn){ if (P2.loading[key]) return P2.loading[key]; P2.loading[key] = fn().finally(() => { P2.loading[key] = null; }); return P2.loading[key]; }
// Tropical cyclones: forecast points (current position = smallest lead time), track, cone and the past cumulative wind swath
function loadTropical(){
  return once('nhc', async () => {
    try {
      const q = id => getJSON(`${NHC}/${id}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson`);
      const [pts, trk, cone, swath] = await Promise.all([q(5), q(6), q(7), q(12)]);
      if (![pts, trk, cone, swath].every(fcOK)) throw new Error('Unexpected response');
      P2.nhc = {pts:pts.features.filter(f => f.geometry), trk:trk.features.filter(f => f.geometry), cone:cone.features.filter(f => f.geometry),
        swath:swath.features.filter(f => f.geometry), time:Date.now()};
      P2.storms = null;
      W.srcMark('nhc', true, null, Date.now());
    } catch (e) { W.srcMark('nhc', false, e); }
  });
}
// Wildfire perimeters (current incidents of 300+ acres; prescribed burns excluded)
function loadFires(){
  return once('fires', async () => {
    try {
      const where = encodeURIComponent("poly_GISAcres >= 300 AND (attr_IncidentTypeCategory IS NULL OR attr_IncidentTypeCategory <> 'RX')");
      const out = ['attr_IncidentName', 'poly_IncidentName', 'poly_GISAcres', 'attr_IncidentSize', 'attr_PercentContained', 'attr_FireDiscoveryDateTime', 'attr_POOState',
        'attr_POOCounty', 'poly_DateCurrent', 'attr_ModifiedOnDateTime_dt', 'attr_UniqueFireIdentifier', 'attr_IncidentTypeCategory'].join(',');
      const j = await getJSON(`${WFIGS}/query?where=${where}&outFields=${out}&returnGeometry=true&outSR=4326&geometryPrecision=4&maxAllowableOffset=0.002` +
        `&orderByFields=poly_GISAcres%20DESC&resultRecordCount=600&f=geojson`);
      if (!fcOK(j)) throw new Error('Unexpected response');
      P2.fires = {list:j.features.filter(f => f.geometry && polysOf(f.geometry).length), time:Date.now()};
      W.srcMark('fires', true, null, Date.now());
    } catch (e) { W.srcMark('fires', false, e); }
  });
}
// River gauges forecast to reach moderate or major flood within the full forecast period
function loadRiverForecast(){
  return once('rivfc', async () => {
    try {
      const j = await getJSON(`${RIVFC}/query?where=${encodeURIComponent("status IN ('moderate','major')")}` +
        '&outFields=status,location,waterbody,state,fcsttime,forecast,flood,moderate,major,units,gaugelid,url&returnGeometry=true&outSR=4326&f=geojson');
      if (!fcOK(j)) throw new Error('Unexpected response');
      P2.rivfc = {list:j.features.filter(f => f.geometry && f.geometry.coordinates), time:Date.now()};
      W.srcMark('rivfc', true, null, Date.now());
    } catch (e) { W.srcMark('rivfc', false, e); }
  });
}
// USGS ShakeMap intensity contours for one earthquake → closed polygons by intensity
const SHAKE_MIN = q => q.mag >= 4.5 || (q.alert && q.alert !== 'green') || q.mmi >= 5;
async function loadShake(q){
  if (!q.detail || P2.shakeBusy.has(q.id)) return;
  const have = P2.shake.get(q.id);
  if (have && Date.now() - have.t < 30*60000) return;
  P2.shakeBusy.add(q.id);
  try {
    const d = await getJSON(q.detail);
    const sm = d && d.properties && d.properties.products && d.properties.products.shakemap;
    const c = sm && sm[0] && sm[0].contents || {};
    const url = (c['download/cont_mmi.json'] || c['download/cont_mi.json'] || {}).url;
    let polys = [];
    if (url){ const cont = await getJSON(url); polys = contourPolys(cont); }
    P2.shake.set(q.id, {t:Date.now(), polys, has:!!url, ver:sm && sm[0] && sm[0].updateTime});
    W.srcMark('shakemap', true, null, Date.now());
    rebuild();
  } catch (e) { W.srcMark('shakemap', false, e); P2.shake.set(q.id, {t:Date.now() - 20*60000, polys:[], has:false, err:true}); }
  finally { P2.shakeBusy.delete(q.id); }
}
function contourPolys(cont){
  const out = [];
  for (const f of (cont && cont.features) || []){
    const v = +((f.properties || {}).value ?? (f.properties || {}).mmi); if (!(v >= 4) || !f.geometry) continue;
    const g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates
      : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
    for (const l of lines){
      if (!l || l.length < 4) continue;
      const ring = l.map(p => [p[0], p[1]]); const a = ring[0], b = ring[ring.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
      out.push({v, geom:{type:'Polygon', coordinates:[ring]}, bbox:bboxOf({coordinates:[ring]})});
    }
  }
  return out;
}

// ---------------------------------------------------------------- footprint geometry (estimated & surveyed footprints)
const MI_LAT = 69.0, miLon = lat => 69.17*Math.cos(lat*Math.PI/180);
function circle(lon, lat, rMi, n = 28){
  const ring = [];
  for (let i = 0; i <= n; i++){ const a = i/n*2*Math.PI; ring.push([lon + rMi*Math.cos(a)/miLon(lat), lat + rMi*Math.sin(a)/MI_LAT]); }
  return ring;
}
function hull(pts){                    // monotone chain convex hull
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0])*(b[1] - o[1]) - (a[1] - o[1])*(b[0] - o[0]);
  const lo = [], up = [];
  for (const x of p){ while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], x) <= 0) lo.pop(); lo.push(x); }
  for (let i = p.length - 1; i >= 0; i--){ const x = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], x) <= 0) up.pop(); up.push(x); }
  const h = lo.slice(0, -1).concat(up.slice(0, -1)); h.push(h[0]); return h;
}
const capsule = (a, b, ra, rb = ra) => hull(circle(a[0], a[1], ra, 16).concat(circle(b[0], b[1], rb, 16)));
function bufferLine(g, rMi){            // line → MultiPolygon of overlapping capsules
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  const polys = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) polys.push([capsule(l[i-1], l[i], rMi)]);
  return polys.length ? {type:'MultiPolygon', coordinates:polys} : null;
}
// Sample a footprint on a regular grid → cells (for union without double counting), counties, population, housing units.
const FP_CACHE = new Map();
function analyzeFootprint(fp){
  const key = fp.key && fp.key + '|' + (CO.ready ? 1 : 0) + '|' + (CO.pop ? 1 : 0);
  if (key && FP_CACHE.has(key)) return Object.assign(fp, FP_CACHE.get(key));
  const step = fp.step, cells = new Map(), counties = new Map();
  for (const [x, y, a] of sampleGeom(fp.geom, step)){
    const ck = step + ':' + Math.round(x/step) + ',' + Math.round(y/step);
    if (cells.has(ck)) continue;
    const c = CO.ready ? countyAt(x, y) : null;
    if (CO.ready && !c) continue;                    // land inside U.S. counties only (no open water)
    cells.set(ck, a);
    if (c){ const r = counties.get(c.fips) || {c, area:0, max:null}; r.area += a; if (fp.valueAt){ const v = fp.valueAt(x, y); if (v != null && (r.max == null || v > r.max)) r.max = v; } counties.set(c.fips, r); }
  }
  let area = [...cells.values()].reduce((s, a) => s + a, 0);
  if (fp.area != null) area = fp.area;              // analytic area (surveyed tornado length × width) is more precise than the grid
  const scale = fp.area != null && cells.size ? fp.area/[...cells.values()].reduce((s, a) => s + a, 0) : 1;
  let pop = 0, hu = 0, known = 0;
  for (const r of counties.values()){
    r.area *= scale;
    const share = clamp(r.area/r.c.area), p = popOf(r.c.fips), h = huOf(r.c.fips);
    if (p != null){ pop += p*share; known++; } if (h != null) hu += h*share;
  }
  const res = {cells, counties, areaMi:area, pop:counties.size && known >= counties.size*0.7 ? pop : null, hu:counties.size && CO.hu ? hu : null};
  if (key){ FP_CACHE.set(key, res); if (FP_CACHE.size > 400) FP_CACHE.delete(FP_CACHE.keys().next().value); }
  return Object.assign(fp, res);
}

// ---------------------------------------------------------------- NWS alert archive (events survive warning expiry)
let ARCH = new Map(store.get('cat.alerts.v1', []).map(a => [a.id, a]));
let lastArchSave = 0;
const pv = (p, k) => { const v = p.parameters && p.parameters[k]; return Array.isArray(v) ? v[0] : v; };
function archiveAlerts(){
  const live = new Set(), now = Date.now();
  for (const f of W.alerts){
    const p = f.properties || {}, map = ALERTS[p.event];
    if (!map || p.status === 'Test') continue;
    const id = p.id || f.id || p['@id']; if (!id) continue;
    live.add(id);
    const same = ((p.geocode && p.geocode.SAME) || []).map(s => String(s).slice(-5));
    const txt = ((p.headline || '') + ' ' + (p.description || '')).toUpperCase();
    ARCH.set(id, {
      id, event:p.event, peril:map[0], family:map[1], kind:map[2], url:p['@id'] || f.id || '',
      sent:Date.parse(p.sent) || now, onset:Date.parse(p.onset || p.effective) || Date.parse(p.sent) || now,
      expires:Date.parse(p.ends || p.expires) || now, headline:String(p.headline || '').slice(0, 220), area:String(p.areaDesc || '').slice(0, 300),
      sender:p.senderName || '', msg:p.messageType || '', same, geom:f.geometry ? roundGeom(f.geometry) : null,
      hail:parseFloat(pv(p, 'maxHailSize')) || null, gust:parseInt(pv(p, 'maxWindGust')) || null,
      torDet:pv(p, 'tornadoDetection') || '', torThreat:pv(p, 'tornadoDamageThreat') || '',
      tstmThreat:pv(p, 'thunderstormDamageThreat') || '', ffThreat:pv(p, 'flashFloodDamageThreat') || '',
      emergency: /TORNADO EMERGENCY/.test(txt) ? 'tornado' : /FLASH FLOOD EMERGENCY/.test(txt) ? 'flood' : '',
      cancelled: p.messageType === 'Cancel', seen:now, live:true
    });
  }
  for (const a of ARCH.values()) a.live = live.has(a.id);
  const keepAfter = now - 32*86400000;
  for (const [k, a] of ARCH) if (a.expires < keepAfter) ARCH.delete(k);
  if (now - lastArchSave > 60000){
    lastArchSave = now;
    let arr = [...ARCH.values()].sort((a, b) => b.sent - a.sent).slice(0, 1500);
    try { localStorage.setItem('cat.alerts.v1', JSON.stringify(arr)); }
    catch (e) { arr = arr.slice(0, 500).map(a => Object.assign({}, a, {geom:null})); store.set('cat.alerts.v1', arr); }
  }
}

// ---------------------------------------------------------------- observations
const SURVEY_EF = s => { const m = String(s || '').match(/EF(\d|U)/i); return m ? (m[1] === 'U' ? 'EFU' : 'EF' + m[1]) : null; };
function lsrPeril(t){
  t = String(t || '').toUpperCase();
  if (/FUNNEL|WATERSPOUT|MARINE/.test(t)) return null;
  if (/TORNADO/.test(t)) return ['tornado', 'severe'];
  if (/HAIL/.test(t)) return ['hail', 'severe'];
  if (/NON-TSTM|NON TSTM|HIGH WIND/.test(t)) return ['wind', 'highwind'];
  if (/TSTM|THUNDERSTORM/.test(t)) return ['wind', 'severe'];
  if (/FLASH FLOOD|FLOOD|HEAVY RAIN|DEBRIS FLOW/.test(t)) return ['flood', 'flood'];
  if (/STORM SURGE|TROPICAL|HURRICANE/.test(t)) return ['hurricane', 'tropical'];
  if (/ICE STORM|FREEZING RAIN|SLEET/.test(t)) return ['ice', 'winter'];
  if (/SNOW|BLIZZARD/.test(t)) return ['snow', 'winter'];
  if (/EXTR|COLD|WIND CHILL/.test(t)) return ['freeze', 'freeze'];
  if (/WILDFIRE/.test(t)) return ['wildfire', 'wildfire'];
  if (/LIGHTNING/.test(t)) return ['lightning', 'severe'];
  if (/HEAT/.test(t)) return ['heat', 'heat'];
  if (/DMG|DAMAGE/.test(t)) return ['wind', 'severe'];
  return null;
}
const evidenceOf = r => r.qualifier === 'M' ? 'Measured' : r.qualifier === 'E' ? 'Estimated' : 'Reported';

function buildObservations(demo){
  if (demo) return CO.ready ? demoObservations() : [];
  const O = [], now = Date.now(), since = now - C.period*3600000;
  // NWS warnings and watches (live + archived)
  for (const a of ARCH.values()){
    if (a.cancelled || a.expires < since) continue;
    let counties = a.same.filter(f => CO.byFips.has(f));
    let bbox = a.geom ? bboxOf(a.geom) : null;
    if (!bbox && counties.length) bbox = counties.map(f => CO.byFips.get(f).bbox).reduce(bboxUnion);
    if (!bbox) continue;
    O.push({uid:'A:' + a.id, src:'alert', a, family:a.family, peril:a.peril, kind:a.kind, t0:a.onset, t1:Math.min(a.expires, now), upd:a.sent,
      bbox, geom:a.geom, counties, active:a.live && a.expires > now});
  }
  // Storm reports
  const D = W.dmg;
  (D.lsr || []).forEach((r, i) => {
    const per = lsrPeril(r.type); if (!per) return;
    const t = Date.parse(r.time); if (!t || t < since) return;
    const dmg = (/DMG|DAMAGE/i.test(r.type) || DAMAGE_RE.test(r.remark)) && !NODMG_RE.test(r.remark);
    // screening: small hail, light snow and modest rain only count when they describe damage
    if (!dmg){
      if (per[0] === 'hail' && !(r.mag >= 1)) return;
      if (per[0] === 'snow' && !(r.mag >= 6)) return;
      if (per[0] === 'wind' && per[1] === 'severe' && /GST/i.test(r.type) && !(r.mag >= 58)) return;
      if (/HEAVY RAIN/i.test(r.type) && !(r.mag >= 3)) return;
    }
    O.push({uid:'L:' + r.time + ':' + r.lon.toFixed(3) + ':' + r.lat.toFixed(3) + ':' + r.type, src:'lsr', r, family:per[1], peril:per[0], kind:'report',
      t0:t, t1:t, upd:t, bbox:[r.lon, r.lat, r.lon, r.lat], lon:r.lon, lat:r.lat, damage:dmg, counties:null});
  });
  // NWS damage surveys (tracks and polygons)
  for (const [list, kind] of [[D.tracks || [], 'track'], [D.polys || [], 'poly']]) for (const f of list){
    const p = f.properties || {}, t = +p.stormdate || Date.parse(p.stormdate) || now;
    const ef = SURVEY_EF(p.efscale), peril = ef ? 'tornado' : 'wind';
    O.push({uid:'S:' + kind + ':' + (p.event_id || '') + ':' + t + ':' + hash(JSON.stringify(f.geometry.coordinates).slice(0, 200)), src:'survey', f, kind:'survey', skind:kind,
      family:'severe', peril, t0:t, t1:t, upd:t, bbox:bboxOf(f.geometry), geom:f.geometry, ef, counties:null});
  }
  // River gauges at moderate or major flood
  for (const f of D.rivers || []){
    const p = f.properties || {}, st = String(p.status || '').toLowerCase();
    if (st !== 'moderate' && st !== 'major') continue;
    const [lon, lat] = f.geometry.coordinates;
    O.push({uid:'R:' + (p.location || '') + ':' + lon.toFixed(3), src:'river', f, family:'flood', peril:'flood', kind:'measured', river:st,
      t0:now - 3600000, t1:now, upd:Date.parse(p.obstime) || now, bbox:[lon, lat, lon, lat], lon, lat, counties:null});
  }
  // Earthquakes (U.S. area; potentially damaging or widely felt)
  for (const q of W.quakes || []){
    if (!W.inUSArea([q.lon, q.lat]) || q.time < since) continue;
    if (!(q.mag >= 4 || (q.alert && q.alert !== 'green') || q.mmi >= 5 || q.felt >= 500)) continue;
    O.push({uid:'Q:' + q.id, src:'quake', q, family:'quake', peril:'quake', kind:'measured', t0:q.time, t1:q.time, upd:q.time,
      bbox:[q.lon, q.lat, q.lon, q.lat], lon:q.lon, lat:q.lat, counties:null});
  }
  // SPC convective outlooks (forecast threats) — Slight risk or higher
  for (const day of [1, 2]){
    const j = W.spc[day]; if (!j || !j.features) continue;
    const cats = {SLGT:1, ENH:2, MDT:3, HIGH:4};
    const parts = [];
    for (const f of j.features){
      const L = f.properties && f.properties.LABEL; if (!cats[L] || !f.geometry) continue;
      for (const poly of polysOf(f.geometry)) parts.push({L, lvl:cats[L], geom:{type:'Polygon', coordinates:poly}, props:f.properties});
    }
    for (const pt of parts.filter(p => p.L === 'SLGT')){
      let top = pt; const inner = [];
      for (const q of parts) if (q.lvl > 1){ const b = bboxOf(q.geom); if (inGeom([(b[0] + b[2])/2, (b[1] + b[3])/2], pt.geom)){ inner.push(q); if (q.lvl > top.lvl) top = q; } }
      const vd = s => { const m = String(s || '').match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : now; };
      O.push({uid:'O:' + day + ':' + hash(JSON.stringify(pt.geom.coordinates[0].slice(0, 6))), src:'spc', day, cat:top.L, inner, family:'outlook', peril:'wind', kind:'forecast',
        t0:vd(pt.props.VALID), t1:vd(pt.props.EXPIRE), upd:vd(pt.props.ISSUE) || now, bbox:bboxOf(pt.geom), geom:pt.geom, counties:null});
    }
  }
  // ---- Phase 2 observations
  addPhase2Obs(O, since, now);
  return O;
}
// Tropical cyclones: one record per storm, joining points, track, cone and past wind swath
const TC_TYPE = {HU:'Hurricane', MH:'Major hurricane', TS:'Tropical storm', TD:'Tropical depression', STS:'Subtropical storm', SD:'Subtropical depression',
  PTC:'Potential tropical cyclone', PT:'Post-tropical cyclone', DB:'Disturbance', LO:'Low'};
function stormsFrom(N){
  if (!N) return [];
  if (P2.storms && P2.storms.t === N.time) return P2.storms.list;
  const keyOf = p => String(p.basin || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 2) + String(p.stormnum ?? '').replace(/\D/g, '');
  const S = new Map();
  for (const f of N.pts){ const p = f.properties || {}, k = keyOf(p); (S.get(k) || S.set(k, {key:k, pts:[], trk:[], cone:[], swath:[]}).get(k)).pts.push(f); }
  const list = [...S.values()];
  for (const s of list){
    s.pts.sort((a, b) => (+a.properties.tau || 0) - (+b.properties.tau || 0));
    const p = s.cur = s.pts[0].properties || {};
    [s.lon, s.lat] = s.pts[0].geometry.coordinates;
    s.nameU = String(p.stormname || '').toUpperCase();
    const t = String(p.stormtype || p.tcdvlp || '').toUpperCase();
    s.kind = +p.ssnum >= 3 ? 'Major hurricane' : TC_TYPE[t] || (/HURRICANE/.test(t) ? 'Hurricane' : /STORM/.test(t) ? 'Tropical storm' : 'Tropical cyclone');
    s.name = String(p.stormname || 'Unnamed').replace(/^(HURRICANE|TROPICAL STORM|TROPICAL DEPRESSION|POTENTIAL TROPICAL CYCLONE)\s+/i, '');
    s.name = s.name.charAt(0).toUpperCase() + s.name.slice(1).toLowerCase();
    s.kt = +p.maxwind || null; s.cat = +p.ssnum || 0; s.mslp = +p.mslp || null; s.adv = p.advisnum || ''; s.advDate = p.advdate || p.fldatelbl || '';
  }
  const near = (s, f) => { const b = bboxOf(f.geometry); return s.lon >= b[0] - 3 && s.lon <= b[2] + 3 && s.lat >= b[1] - 3 && s.lat <= b[3] + 3; };
  const attach = (arr, prop) => { for (const f of arr){
    const p = f.properties || {}; let s = S.get(keyOf(p));
    if (!s){ const nm = String(p.stormname || '').toUpperCase(); s = list.find(x => nm && x.nameU === nm) || list.find(x => near(x, f)); }
    if (s) s[prop].push(f);
  } };
  attach(N.trk, 'trk'); attach(N.cone, 'cone'); attach(N.swath, 'swath');
  for (const s of list){
    const probe = [[s.lon, s.lat]];
    for (const f of s.cone.concat(s.swath, s.trk)){ const walk = c => { if (typeof c[0] === 'number') probe.push(c); else c.forEach(walk); }; walk(f.geometry.coordinates); }
    s.us = probe.filter((_, i) => i % 3 === 0).some(c => W.inUSArea(c));
    s.bbox = [s.cone, s.swath, s.trk].flat().map(f => bboxOf(f.geometry)).concat([[s.lon, s.lat, s.lon, s.lat]]).reduce(bboxUnion);
    const rad = r => s.swath.filter(f => +(f.properties || {}).radii === r).map(f => f.geometry);
    const mp = gs => { const c = gs.flatMap(polysOf); return c.length ? {type:'MultiPolygon', coordinates:c} : null; };
    s.sw64 = mp(rad(64)); s.sw50 = mp(rad(50)); s.sw34 = mp(rad(34));
    s.coneGeom = mp(s.cone.map(f => f.geometry));
  }
  P2.storms = {t:N.time, list};
  return list;
}
// First time this device saw a named system (keeps storm event references stable from advisory to advisory)
const FIRST = store.get('cat.first', {});
function firstSeen(key, now){
  if (!FIRST[key]){ FIRST[key] = now; for (const k of Object.keys(FIRST)) if (now - FIRST[k] > 60*86400000) delete FIRST[k]; store.set('cat.first', FIRST); }
  return FIRST[key];
}
function addPhase2Obs(O, since, now, demo){
  const src = demo || {};
  // tropical cyclones that threaten or affect U.S. areas
  for (const s of demo ? (src.storms || []) : stormsFrom(P2.nhc)){
    if (!s.us) continue;
    O.push({uid:'H:' + s.key + ':' + s.adv, key:'storm:' + s.key, src:'nhc', storm:s, family:'tropical', peril:'hurricane', kind:'measured',
      t0:demo ? now - 6*3600000 : firstSeen('storm:' + s.key + ':' + new Date(now).getUTCFullYear(), now), t1:now, upd:(P2.nhc && P2.nhc.time) || now, bbox:s.bbox, geom:null, counties:null, demo:!!demo});
  }
  // wildfire perimeters (events for 1,000+ acres; smaller fires are drawn on the map only)
  for (const f of demo ? (src.fires || []) : (P2.fires ? P2.fires.list : [])){
    const p = f.properties || {}, acres = +p.poly_GISAcres || +p.attr_IncidentSize || 0;
    if (acres < 1000) continue;
    const b = bboxOf(f.geometry), c = [(b[0] + b[2])/2, (b[1] + b[3])/2];
    const st = String(p.attr_POOState || '').replace(/^US-/, '');
    if (!W.inUSArea(c) && !st) continue;
    const id = p.attr_UniqueFireIdentifier || p.attr_IncidentName || hash(JSON.stringify(b));
    const upd = +p.attr_ModifiedOnDateTime_dt || +p.poly_DateCurrent || now;
    O.push({uid:'W:' + id, key:'fire:' + id, src:'fire', f, family:'wildfire', peril:'wildfire', kind:'measured',
      t0:+p.attr_FireDiscoveryDateTime || (demo ? upd : firstSeen('fire:' + id, now)), t1:now, upd, bbox:b, geom:f.geometry, counties:null, demo:!!demo,
      fire:{name:String(p.attr_IncidentName || p.poly_IncidentName || 'Unnamed').trim(), acres, contained:p.attr_PercentContained == null ? null : +p.attr_PercentContained,
        state:st, county:p.attr_POOCounty || '', discovered:+p.attr_FireDiscoveryDateTime || null, updated:upd}});
  }
  // river gauges forecast to reach moderate or major flood (context like a watch; attaches to an observed flood event when nearby)
  const observed = new Set(O.filter(o => o.src === 'river').map(o => String(o.f.properties.location || '').toLowerCase()));
  for (const f of demo ? (src.rivfc || []) : (P2.rivfc ? P2.rivfc.list : [])){
    const p = f.properties || {}, [lon, lat] = f.geometry.coordinates;
    if (observed.has(String(p.location || '').toLowerCase())) continue;
    O.push({uid:'RF:' + (p.gaugelid || p.location) , src:'rivfc', f, family:'flood', peril:'flood', kind:'forecast', river:String(p.status).toLowerCase(),
      t0:now, t1:now, upd:now, bbox:[lon, lat, lon, lat], lon, lat, counties:null, demo:!!demo});
  }
}

// ---------------------------------------------------------------- grouping
// Phase 2 rules: (1) different named systems (a storm, a fire incident) never merge; (2) a chain of storms stops growing
// once it would exceed the family's maximum span or duration, so a long squall line becomes several regional events;
// (3) watches, forecast river crests and outlooks add context to the overlapping event instead of enlarging it.
const watchLike = o => o.kind === 'watch' || o.src === 'rivfc';
function groupObservations(O){
  const parent = O.map((_, i) => i);
  const comp = O.map(o => ({keys:o.key ? [o.key] : [], bbox:o.bbox, t0:o.t0, t1:o.t1}));
  const find = i => { while (parent[i] !== i){ parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const unite = (a, b, rule) => {
    a = find(a); b = find(b); if (a === b) return;
    const A = comp[a], B = comp[b];
    if (A.keys.length && B.keys.length && !A.keys.some(k => B.keys.includes(k))) return;        // two different named systems
    const bb = bboxUnion(A.bbox, B.bbox), k = Math.cos(((bb[1] + bb[3])/2)*Math.PI/180);
    if (rule.span && !A.keys.length && !B.keys.length && Math.max((bb[2] - bb[0])*k, bb[3] - bb[1]) > rule.span) return;
    if (rule.hrs && Math.max(A.t1, B.t1) - Math.min(A.t0, B.t0) > rule.hrs*3600000) return;
    parent[b] = a; A.keys = [...new Set(A.keys.concat(B.keys))]; A.bbox = bb; A.t0 = Math.min(A.t0, B.t0); A.t1 = Math.max(A.t1, B.t1);
  };
  const strong = o => !watchLike(o) && o.family !== 'outlook';
  const byFam = {};
  O.forEach((o, i) => { if (strong(o)) (byFam[o.family] || (byFam[o.family] = [])).push(i); });
  for (const [fam, idx] of Object.entries(byFam)){
    const rule = FAMILY[fam]; if (!rule) continue;
    // named systems first, so warnings and reports join the storm or fire they belong to
    idx.sort((a, b) => (O[b].key ? 1 : 0) - (O[a].key ? 1 : 0) || O[a].t0 - O[b].t0);
    const keyed = idx.filter(i => O[i].key), rest = idx.filter(i => !O[i].key).sort((a, b) => O[a].t0 - O[b].t0);
    for (const i of rest) for (const j of keyed){
      const a = O[i], b = O[j];
      if (a.t0 > b.t1 + rule.t*3600000 || b.t0 > a.t1 + rule.t*3600000) continue;
      if (bboxGap(a.bbox, b.bbox) <= rule.d) unite(j, i, {});
    }
    for (let x = 0; x < rest.length; x++){
      const a = O[rest[x]];
      for (let y = x + 1; y < rest.length; y++){
        const b = O[rest[y]];
        if (b.t0 > a.t1 + rule.t*3600000) break;
        if (fam === 'quake' && !(Math.abs(a.q.mag - b.q.mag) >= 1)) continue;   // only aftershocks join a mainshock
        if (bboxGap(a.bbox, b.bbox) <= rule.d) unite(rest[x], rest[y], rule);
      }
    }
  }
  const groups = new Map();
  O.forEach((o, i) => { if (!strong(o)) return; const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(o); });
  const evs = [...groups.values()].map(members => ({members}));
  // watches and forecast river crests attach to the strongest overlapping event of the same family; otherwise they stand alone
  for (const o of O.filter(watchLike)){
    const set = new Set(o.counties || []);
    let best = null, bestN = 0;
    for (const e of evs){
      if (e.members[0].family !== o.family) continue;
      let n = 0;
      for (const m of e.members){
        if (m.counties) for (const f of m.counties) if (set.has(f)) n++;
        if (o.src === 'rivfc' ? bboxGap(m.bbox, o.bbox) <= 0.5 : (!m.counties && m.lon != null && bboxGap(m.bbox, o.bbox) === 0)) n++;
      }
      if (n > bestN){ bestN = n; best = e; }
    }
    if (best) (best.related || (best.related = [])).push(o); else evs.push({members:[o]});
  }
  // standalone forecast river crests on the same river system become one forecast event
  for (let i = evs.length - 1; i >= 0; i--){
    const e = evs[i]; if (e.members.length !== 1 || e.members[0].src !== 'rivfc') continue;
    const host = evs.find((x, j) => j < i && x.members.every(m => m.src === 'rivfc') && x.members.some(m => bboxGap(m.bbox, e.members[0].bbox) <= 1.2));
    if (host){ host.members.push(e.members[0]); evs.splice(i, 1); }
  }
  for (const o of O.filter(o => o.family === 'outlook')) evs.push({members:[o]});
  return evs;
}

// ---------------------------------------------------------------- Phase 2: footprints per event
const hailColor = s => s >= 2.5 ? '#e64980' : s >= 1.75 ? '#be4bdb' : '#4dabf7';
const mmiColor = v => (W.MMI[Math.max(0, Math.min(W.MMI.length - 1, W.mmiK(v) - 1))] || [0, '#ffd43b'])[1];
function buildFootprints(ev, M){
  const fps = [];
  // Estimated hail swath: corridors joining public hail reports of 1"+ (within 30 mi and 90 min), widened with hail size.
  // An estimate from reports, not radar: shown as "Estimated", never as surveyed damage.
  const hr = M.filter(m => m.src === 'lsr' && m.peril === 'hail' && m.r.mag >= 1).sort((a, b) => a.t0 - b.t0);
  if (hr.length){
    const rOf = s => interp(s, [[1, 1.5], [2, 2.5], [3, 3.5], [4, 4]]);
    const polys = [];
    hr.forEach((m, i) => {
      polys.push([circle(m.lon, m.lat, rOf(m.r.mag))]);
      let best = null, bd = 1e9;
      for (let j = 0; j < i; j++){
        const n = hr[j]; if (m.t0 - n.t0 > 90*60000) continue;
        const d = Math.hypot((m.lon - n.lon)*miLon(m.lat), (m.lat - n.lat)*MI_LAT);
        if (d <= 30 && d < bd){ bd = d; best = n; }
      }
      if (best) polys.push([capsule([best.lon, best.lat], [m.lon, m.lat], rOf(best.r.mag), rOf(m.r.mag))]);
    });
    const max = Math.max(...hr.map(m => m.r.mag));
    fps.push({kind:'hail', label:'Estimated hail swath', basis:'Estimated from public hail reports', basisShort:'hail swath (estimated)', est:true,
      geom:{type:'MultiPolygon', coordinates:polys}, step:0.02, key:'hail:' + hash(hr.map(m => m.uid).join('|')), max, color:hailColor(max), n:hr.length});
  }
  // Officially surveyed tornado paths (buffered by surveyed width) and damage areas
  for (const m of M.filter(m => m.src === 'survey')){
    const p = m.f.properties || {};
    if (m.skind === 'track'){
      const wid = (+p.width || 0)/1760, len = +p.length || lineLengthMi(m.geom);
      const g = bufferLine(m.geom, Math.max(wid/2, 0.04)); if (!g) continue;
      fps.push({kind:'tornado', label:(m.ef || p.efscale || 'Tornado') + ' tornado path', basis:'Officially surveyed (NWS)', basisShort:'surveyed path', geom:g, line:m.geom,
        step:0.004, area:wid > 0 ? len*wid : null, key:'trk:' + m.uid, color:W.efColor(m.ef || p.efscale), ef:m.ef, len, wid:+p.width || null});
    } else fps.push({kind:'damage', label:'Surveyed damage area', basis:'Officially surveyed (NWS)', basisShort:'surveyed path', geom:m.geom, step:0.005,
      key:'dpoly:' + m.uid, color:m.ef ? W.efColor(m.ef) : '#8C6E4E'});
  }
  // Mapped wildfire perimeters
  for (const m of M.filter(m => m.src === 'fire')){
    fps.push({kind:'fire', label:m.fire.name + ' perimeter', basis:'Mapped perimeter (NIFC)', basisShort:'fire perimeter', geom:m.geom,
      step:m.fire.acres > 150000 ? 0.02 : 0.01, key:'fire:' + m.uid + ':' + m.upd, color:'#ff6b35'});
  }
  // Tropical cyclone wind swaths (NHC past cumulative swath: where 50-kt and 64-kt winds have occurred)
  for (const m of M.filter(m => m.src === 'nhc')){
    const s = m.storm;
    if (s.sw50) fps.push({kind:'hwind50', label:'Damaging wind swath (50 kt / 58 mph+)', basis:'Estimated (NHC wind swath)', basisShort:'wind swath (estimated)', est:true,
      geom:s.sw50, step:0.1, key:'sw50:' + s.key + ':' + s.adv, color:'#f59f00'});
    if (s.sw64) fps.push({kind:'hwind64', label:'Hurricane-force wind swath (64 kt / 74 mph+)', basis:'Estimated (NHC wind swath)', basisShort:'wind swath (estimated)', est:true,
      geom:s.sw64, step:0.1, key:'sw64:' + s.key + ':' + s.adv, color:'#e03131'});
  }
  // Earthquake strong-shaking area (USGS ShakeMap intensity VI and above)
  const qm = M.filter(m => m.src === 'quake').sort((a, b) => b.q.mag - a.q.mag)[0];
  const sh = qm && P2.shake.get(qm.q.id);
  if (sh && sh.polys.length){
    const strong = sh.polys.filter(p => p.v >= 6);
    if (strong.length) fps.push({kind:'shake', label:'Strong shaking area (intensity VI+)', basis:'Estimated (USGS ShakeMap)', basisShort:'ShakeMap VI+ (estimated)', est:true,
      geom:{type:'MultiPolygon', coordinates:strong.map(p => p.geom.coordinates)}, step:qm.q.mag >= 6.8 ? 0.04 : 0.02, key:'shake:' + qm.q.id + ':' + sh.t, color:mmiColor(6),
      valueAt:(x, y) => { let v = null; for (const p of sh.polys) if (x >= p.bbox[0] && x <= p.bbox[2] && y >= p.bbox[1] && y <= p.bbox[3] && (v == null || p.v > v) && inGeom([x, y], p.geom)) v = p.v; return v; }});
  }
  return fps;
}

// ---------------------------------------------------------------- event assessment
function assess(ev, outlooks){
  const M = ev.members, now = Date.now();
  ev.related = ev.related || [];
  const first = M.reduce((a, b) => (a.t0 <= b.t0 ? a : b));
  ev.family = M.find(m => m.kind !== 'watch')?.family || M[0].family;
  ev.demo = M.some(m => m.demo);
  ev.t0 = Math.min(...M.map(m => m.t0)); ev.t1 = Math.max(...M.map(m => m.t1)); ev.upd = Math.max(...M.map(m => m.upd || m.t1));
  ev.bbox = M.map(m => m.bbox).reduce(bboxUnion);
  ev.alerts = M.filter(m => m.src === 'alert'); ev.reports = M.filter(m => m.src === 'lsr');
  ev.surveys = M.filter(m => m.src === 'survey'); ev.rivers = M.filter(m => m.src === 'river');
  ev.quakes = M.filter(m => m.src === 'quake'); ev.fcst = M.filter(m => m.src === 'spc');
  ev.perils = new Set(M.map(m => m.peril));
  if (ev.alerts.some(m => m.a.event === 'Severe Thunderstorm Warning' && m.a.hail >= 1)) ev.perils.add('hail');
  ev.active = ev.alerts.some(m => m.active) || ev.fcst.some(m => m.t1 > now) || M.some(m => m.src === 'nhc' || m.src === 'fire');
  ev.relatedActive = ev.related.some(m => m.active);
  ev.damageReports = ev.reports.filter(m => m.damage);
  const dayKey = new Date(ev.t0).toISOString().slice(0, 10).replace(/-/g, '');
  const code = {severe:'SVR', flood:'FLD', winter:'WIN', freeze:'FRZ', tropical:'TRP', highwind:'WND', heat:'HET', wildfire:'FIR', quake:'EQK', outlook:'OTL'}[ev.family] || 'EVT';
  const named = M.find(m => m.key);
  ev.id = (ev.demo ? 'DEMO-' : 'WW-') + dayKey + '-' + code + '-' + hash(named ? named.key : first.uid);

  // ---- counties of concern (geographic intersection only — never verified damage)
  const counties = new Map();   // fips -> {area (mi2 or null), basis}
  const add = (c, area, basis) => { if (!c) return; const x = counties.get(c.fips); if (!x) counties.set(c.fips, {c, area, basis}); else if (area != null) x.area = (x.area || 0) + area; };
  let warnedCells = new Map(), footprintCells = new Map(), forecastCells = new Map();
  const cellKey = (x, y) => Math.round(x/0.04) + ',' + Math.round(y/0.04);
  for (const m of M){
    if (m.src === 'alert'){
      if (m.geom){
        for (const [x, y, a] of sampleGeom(m.geom)){
          warnedCells.set(cellKey(x, y), a);
          if (CO.ready) add(countyAt(x, y), a, 'warning polygon');
        }
      } else for (const f of m.counties){ const c = CO.byFips.get(f); if (c){ add(c, c.area, 'county-based alert'); } }
      for (const f of m.counties) if (!counties.has(f) && CO.byFips.has(f)) add(CO.byFips.get(f), null, 'alert county list');
    } else if (m.src === 'spc'){
      for (const [x, y, a] of sampleGeom(m.geom, 0.15)){ forecastCells.set(cellKey(x, y), a); if (CO.ready) add(countyAt(x, y), a, 'forecast area'); }
    } else if (m.src === 'survey'){
      if (CO.ready) for (const [x, y] of (m.skind === 'poly' ? sampleGeom(m.geom, 0.01) : sampleLine(m.geom))) add(countyAt(x, y), null, 'surveyed path');
    } else if (m.src === 'nhc' || m.src === 'fire'){
      // counties come from the mapped footprint below (fire perimeter, wind swath); the forecast cone is context only
    } else if (m.lon != null && CO.ready) add(countyAt(m.lon, m.lat), null, m.src === 'quake' ? 'epicenter' : m.src === 'river' ? 'river gauge' : 'storm report');
  }
  // ---- Phase 2: estimated and surveyed footprints → impact area, counties, population, housing units
  ev.reports = ev.reports || []; ev.surveys = ev.surveys || [];
  const fps = ev.footprints = buildFootprints(ev, M);
  const fpCounty = new Map();
  for (const fp of fps){
    analyzeFootprint(fp);
    if (fp.area != null) footprintCells.set('fp:' + fp.key, fp.areaMi); else for (const [k2, v] of fp.cells) footprintCells.set(k2, v);
    for (const r of fp.counties.values()){
      const x = counties.get(r.c.fips);
      if (!x) counties.set(r.c.fips, {c:r.c, area:r.area, basis:fp.basisShort});
      else { x.area = x.area == null ? r.area : Math.max(x.area, r.area); if (/report|epicenter|gauge|list/.test(x.basis)) x.basis = fp.basisShort; }
      const y = fpCounty.get(r.c.fips) || {c:r.c, area:0, max:null};
      y.area = Math.max(y.area, r.area); if (r.max != null && (y.max == null || r.max > y.max)) y.max = r.max;
      fpCounty.set(r.c.fips, y);
    }
  }
  ev.fpCounties = fpCounty;
  if (fpCounty.size){
    let p = 0, h = 0, known = 0;
    for (const y of fpCounty.values()){ const sh = clamp(y.area/y.c.area), pp = popOf(y.c.fips), hh = huOf(y.c.fips); if (pp != null){ p += pp*sh; known++; } if (hh != null) h += hh*sh; }
    ev.fpPop = known >= fpCounty.size*0.7 ? p : null; ev.fpHu = CO.hu ? h : null;
  } else { ev.fpPop = null; ev.fpHu = null; }
  ev.counties = counties;
  ev.states = [...new Set([...counties.values()].map(x => x.c.st).concat(ev.reports.map(m => m.r.state), M.filter(m => m.src === 'fire').map(m => m.fire.state)).filter(Boolean))];
  const countyAreaSum = [...counties.values()].reduce((s, x) => s + (x.area != null ? Math.min(x.area, x.c.area) : 0), 0);
  ev.warnedArea = warnedCells.size ? [...warnedCells.values()].reduce((a, b) => a + b, 0) : null;
  ev.countyAlertArea = ev.alerts.some(m => !m.geom) ? countyAreaSum : null;
  ev.impactArea = footprintCells.size ? [...footprintCells.values()].reduce((a, b) => a + b, 0) : null;   // estimated/surveyed footprint only
  ev.forecastArea = forecastCells.size ? [...forecastCells.values()].reduce((a, b) => a + b, 0) : null;
  ev._cells = {warned:warnedCells, impact:footprintCells};

  // ---- population (Census ACS county totals, scaled by intersected share when known)
  let pop = 0, popKnown = 0, popArea = 0;
  for (const x of counties.values()){
    const p = popOf(x.c.fips); if (p == null) continue;
    popKnown++;
    const share = x.area != null ? clamp(x.area/x.c.area) : (x.basis === 'storm report' || x.basis === 'epicenter' || x.basis === 'river gauge' ? 0.25 : 1);
    pop += p*share; popArea += x.c.area*share;
  }
  ev.population = counties.size && popKnown >= counties.size*0.7 ? pop : null;
  ev.density = ev.population != null && popArea > 0 ? ev.population/popArea : null;
  let hu = 0; for (const x of counties.values()){ const h = huOf(x.c.fips); if (h == null) continue; const share = x.area != null ? clamp(x.area/x.c.area) : (x.basis === 'storm report' || x.basis === 'epicenter' || x.basis === 'river gauge' ? 0.25 : 1); hu += h*share; }
  ev.housing = ev.population != null && CO.hu ? hu : null;

  // ---- severity measurements with evidence type
  const S = ev.sev = {};
  const maxBy = (arr, fn) => arr.reduce((b, m) => { const v = fn(m); return v != null && (b == null || v > b.v) ? {v, m} : b; }, null);
  const hailR = maxBy(ev.reports.filter(m => m.peril === 'hail'), m => m.r.mag);
  const hailW = maxBy(ev.alerts, m => m.a.hail);
  const gustR = maxBy(ev.reports.filter(m => m.peril === 'wind' && /MPH/i.test(m.r.unit)), m => m.r.mag);
  const gustW = maxBy(ev.alerts, m => m.a.gust);
  if (hailR) S.hail = {v:hailR.v, unit:'in', ev:evidenceOf(hailR.m.r), label:'Maximum hail size'};
  else if (hailW) S.hail = {v:hailW.v, unit:'in', ev:'Warned (forecast)', label:'Maximum hail size'};
  if (gustR) S.gust = {v:gustR.v, unit:'mph', ev:evidenceOf(gustR.m.r), label:'Maximum wind gust'};
  else if (gustW) S.gust = {v:gustW.v, unit:'mph', ev:'Warned (forecast)', label:'Maximum wind gust'};
  const efs = ev.surveys.map(m => m.ef).filter(Boolean);
  const efN = s => s === 'EFU' ? -0.5 : +s.slice(2);
  if (efs.length){ const top = efs.sort((a, b) => efN(b) - efN(a))[0]; S.ef = {v:top, ev:'Officially surveyed', label:'Tornado rating'}; }
  const torRep = ev.reports.filter(m => m.peril === 'tornado').length;
  if (torRep) S.torReports = {v:torRep, ev:'Reported', label:'Tornado reports'};
  const torW = ev.alerts.filter(m => m.a.event === 'Tornado Warning');
  if (torW.length) S.torWarn = {v:torW.length, ev:'Warned', label:'Tornado warnings'};
  const threat = (k, vals) => ev.alerts.map(m => m.a[k]).filter(Boolean).sort((a, b) => vals.indexOf(b) - vals.indexOf(a))[0];
  S.torThreat = threat('torThreat', ['', 'CONSIDERABLE', 'CATASTROPHIC']);
  S.tstmThreat = threat('tstmThreat', ['', 'CONSIDERABLE', 'DESTRUCTIVE']);
  S.ffThreat = threat('ffThreat', ['', 'CONSIDERABLE', 'CATASTROPHIC']);
  S.torObserved = ev.alerts.some(m => /OBSERVED/i.test(m.a.torDet));
  S.emergency = ev.alerts.find(m => m.a.emergency)?.a.emergency || (S.torThreat === 'CATASTROPHIC' ? 'tornado' : S.ffThreat === 'CATASTROPHIC' ? 'flood' : '');
  const riv = ev.rivers.some(m => m.river === 'major') ? 'major' : ev.rivers.length ? 'moderate' : null;
  if (riv) S.river = {v:riv, ev:'Measured', label:'River flooding'};
  const fr = ev.reports.filter(m => m.peril === 'flood').length;
  if (fr) S.floodReports = {v:fr, ev:'Reported', label:'Flood reports'};
  const rain = maxBy(ev.reports.filter(m => /RAIN/i.test(m.r.type)), m => m.r.mag);
  if (rain) S.rain = {v:rain.v, unit:'in', ev:evidenceOf(rain.m.r), label:'Rainfall accumulation'};
  const snow = maxBy(ev.reports.filter(m => m.peril === 'snow'), m => m.r.mag);
  if (snow) S.snow = {v:snow.v, unit:'in', ev:evidenceOf(snow.m.r), label:'Snow accumulation'};
  const ice = maxBy(ev.reports.filter(m => m.peril === 'ice'), m => m.r.mag);
  if (ice) S.ice = {v:ice.v, unit:'in', ev:evidenceOf(ice.m.r), label:'Ice accumulation'};
  if (ev.family === 'freeze' && W.obs && W.obs.length && CO.ready){
    let lo = null;
    for (const o of W.obs) if (o.temp != null && o.lon >= ev.bbox[0] && o.lon <= ev.bbox[2] && o.lat >= ev.bbox[1] && o.lat <= ev.bbox[3]){
      const c = countyAt(o.lon, o.lat); if (c && counties.has(c.fips) && (lo == null || o.temp < lo)) lo = o.temp;
    }
    if (lo != null) S.minTemp = {v:Math.round(lo), unit:'°F', ev:'Measured (current)', label:'Minimum temperature'};
    S.freezeDur = {v:null, ev:'Not yet available', label:'Freeze duration'};
  }
  if (ev.quakes.length){
    const q = ev.quakes.reduce((a, b) => (a.q.mag >= b.q.mag ? a : b)).q;
    S.mag = {v:q.mag.toFixed(1), ev:'Measured', label:'Earthquake magnitude'};
    if (q.mmi) S.mmi = {v:W.ROMAN[W.mmiK(q.mmi) - 1], raw:q.mmi, ev:'Estimated (ShakeMap)', label:'Shaking intensity'};
    else if (q.cdi) S.mmi = {v:W.ROMAN[W.mmiK(q.cdi) - 1], raw:q.cdi, ev:'Reported (Did You Feel It?)', label:'Shaking intensity'};
    if (q.alert) S.pager = {v:q.alert.toUpperCase(), raw:q.alert, ev:'Estimated (USGS PAGER)', label:'Impact alert'};
    if (q.felt) S.felt = {v:q.felt, ev:'Reported', label:'Felt reports'};
    ev.quake = q;
  }
  // ---- Phase 2 measurements
  const fpOf = k => ev.footprints.find(f => f.kind === k);
  const hailFp = fpOf('hail'); if (hailFp) S.hailSwath = {v:fmtMi(hailFp.areaMi), unit:'mi²', ev:'Estimated from ' + hailFp.n + ' report' + (hailFp.n > 1 ? 's' : ''), label:'Estimated hail swath'};
  const shFp = fpOf('shake');
  if (shFp){
    S.shakeArea = {v:fmtMi(shFp.areaMi), unit:'mi²', ev:'Estimated (ShakeMap)', label:'Area with strong shaking (VI+)'};
    const mx = Math.max(...[...shFp.counties.values()].map(r => r.max || 0));
    if (mx && (!S.mmi || mx > S.mmi.raw)) S.mmi = {v:W.ROMAN[W.mmiK(mx) - 1], raw:mx, ev:'Estimated (ShakeMap, U.S. land)', label:'Shaking intensity'};
  } else if (ev.quakes.length && ev.quake && SHAKE_MIN(ev.quake)){
    const sh = P2.shake.get(ev.quake.id);
    S.shakeArea = {v:sh ? (sh.has ? 'Below VI' : 'No ShakeMap') : null, ev:sh ? 'USGS ShakeMap' : 'Loading', label:'Area with strong shaking (VI+)'};
  }
  const storm = ev.storm = (M.find(m => m.src === 'nhc') || {}).storm || null;
  if (storm){
    S.tcType = {v:storm.kind + (storm.cat ? ' (Category ' + storm.cat + ')' : ''), ev:'NHC advisory ' + storm.adv, label:'Classification'};
    if (storm.kt) S.tcWind = {v:Math.round(storm.kt*1.15078/5)*5, kt:storm.kt, unit:'mph', ev:'Analyzed (NHC)', label:'Maximum sustained wind'};
    if (storm.mslp && storm.mslp < 1100) S.tcPres = {v:storm.mslp, unit:'mb', ev:'Analyzed (NHC)', label:'Minimum pressure'};
    const f64 = fpOf('hwind64'), f50 = fpOf('hwind50');
    if (f64 && f64.areaMi > 0) S.sw64 = {v:fmtMi(f64.areaMi), unit:'mi² of U.S. land', ev:'Estimated (NHC wind swath)', label:'Hurricane-force wind swath'};
    if (f50 && f50.areaMi > 0) S.sw50 = {v:fmtMi(f50.areaMi), unit:'mi² of U.S. land', ev:'Estimated (NHC wind swath)', label:'Damaging (50 kt+) wind swath'};
  }
  const fires = ev.fires = M.filter(m => m.src === 'fire');
  if (fires.length){
    const acres = fires.reduce((a, m) => a + m.fire.acres, 0);
    S.fireAcres = {v:fmtN(acres), raw:acres, unit:'acres', ev:'Mapped (NIFC)', label:'Fire size'};
    const ct = fires.map(m => m.fire.contained).filter(v => v != null && !isNaN(v));
    if (ct.length) S.contained = {v:Math.min(...ct), unit:'%', ev:'Reported (incident)', label:'Containment'};
  }
  ev.rivfc = M.filter(m => m.src === 'rivfc').concat(ev.related.filter(m => m.src === 'rivfc'));
  if (ev.rivfc.length) S.rivFcst = {v:(ev.rivfc.some(m => m.river === 'major') ? 'major' : 'moderate') + ` (${ev.rivfc.length} gauge${ev.rivfc.length > 1 ? 's' : ''})`,
    raw:ev.rivfc.some(m => m.river === 'major') ? 'major' : 'moderate', ev:'Forecast (NWS)', label:'River flood forecast'};
  if (ev.fcst.length){ const f = ev.fcst[0]; S.outlook = {v:{SLGT:'Slight', ENH:'Enhanced', MDT:'Moderate', HIGH:'High'}[f.cat] + ' risk (Day ' + f.day + ')', raw:f.cat, ev:'Forecast', label:'SPC outlook'}; }
  ev.alertTypes = [...new Set(ev.alerts.map(m => m.a.event))];

  // ---- perils present → potential damage characteristics
  const P = ev.perils;
  if (ev.family === 'severe' && !P.size) P.add('wind');
  if (ev.family === 'outlook'){ P.clear(); P.add('hail'); P.add('wind'); if (/ENH|MDT|HIGH/.test(ev.fcst[0].cat)) P.add('tornado'); }
  ev.damageChars = [...P].filter(p => DAMAGE[p]);
  ev.primary = P.has('tornado') && (torRep || torW.length || efs.length || ev.family === 'outlook') ? 'tornado'
    : P.has('hail') && S.hail && S.hail.v >= 1.5 ? 'hail'
    : ev.family === 'severe' ? (S.hail && (!S.gust || S.hail.v >= 1.25) ? 'hail' : 'wind')
    : ev.family === 'winter' ? (P.has('ice') ? 'ice' : 'snow') : ev.family === 'tropical' ? (P.has('surge') && !P.has('hurricane') ? 'surge' : 'hurricane')
    : ev.family === 'highwind' ? 'wind' : ev.family === 'quake' ? 'quake' : [...P][0];
  ev.damageChars.sort((a, b) => (b === ev.primary) - (a === ev.primary));

  // ---- lifecycle
  const landSwath = ev.footprints.some(f => (f.kind === 'hwind50' || f.kind === 'hwind64') && f.areaMi > 0);
  const stage = ev.surveys.length ? 5 : ev.damageReports.length ? 4 : (ev.reports.length || ev.rivers.length || ev.quakes.length || ev.fires.length || landSwath) ? 3 : ev.alerts.length ? 2 : 1;
  ev.stage = stage;
  ev.historical = !ev.active && now - ev.upd > 48*3600000;
  ev.status = ev.family === 'outlook' || M.every(watchLike) && M.some(m => m.src === 'rivfc') ? 'Forecast' : ev.active ? 'Active' : now - ev.upd < 6*3600000 ? 'Recent' : ev.historical ? 'Historical' : 'Ended';

  // ---- name
  const stw = {};
  for (const x of counties.values()) stw[x.c.st] = (stw[x.c.st] || 0) + 1;
  for (const m of ev.reports) if (m.r.state) stw[m.r.state] = (stw[m.r.state] || 0) + 1;
  const rw = {};
  for (const [st, n] of Object.entries(stw)) if (REGION_OF[st]) rw[REGION_OF[st]] = (rw[REGION_OF[st]] || 0) + n;
  ev.region = Object.entries(rw).sort((a, b) => b[1] - a[1])[0]?.[0] || 'United States';
  ev.regions = Object.keys(rw);
  const pname = {
    tornado:'Tornadoes & severe storms', hail:'Severe hail', wind:ev.family === 'highwind' ? 'High winds' : 'Damaging winds',
    flood:S.ffThreat || ev.alertTypes.includes('Flash Flood Warning') || ev.reports.some(m => /FLASH/i.test(m.r.type)) ? 'Flash flooding' : 'Flooding',
    snow:ev.alertTypes.includes('Blizzard Warning') ? 'Blizzard' : 'Winter storm', ice:'Ice storm',
    freeze:ev.alertTypes.some(t => /Extreme Cold|Wind Chill/.test(t)) ? 'Extreme cold' : 'Hard freeze',
    hurricane:ev.alertTypes.includes('Hurricane Warning') ? 'Hurricane' : 'Tropical storm', surge:'Storm surge',
    heat:'Extreme heat', wildfire:'Wildfire', quake:ev.quake ? 'M' + ev.quake.mag.toFixed(1) + ' earthquake' : 'Earthquake'
  }[ev.primary] || FAMILY[ev.family].label;
  const topFire = ev.fires.slice().sort((a, b) => b.fire.acres - a.fire.acres)[0];
  const fireName = topFire && (/\b(fire|complex)$/i.test(topFire.fire.name) ? topFire.fire.name : topFire.fire.name + ' Fire');
  ev.name = storm ? `${storm.kind.replace('Major hurricane', 'Hurricane')} ${storm.name} — ${ev.region}`
    : topFire ? `${fireName}${ev.fires.length > 1 ? ' + ' + (ev.fires.length - 1) + ' more' : ''} — ${topFire.fire.state || ev.region}`
    : M.every(watchLike) && M.some(m => m.src === 'rivfc') ? `${ev.region} — River flooding forecast`
    : ev.family === 'outlook' ? `${ev.region} — Severe storm risk` : ev.family === 'quake' && ev.quake
    ? `${ev.quake.place.replace(/^\d+ km [NSEW]+ of /, '')} — ${pname}` : `${ev.region} — ${pname}`;
  ev.type = ev.family === 'outlook' ? 'Forecast threat · ' + S.outlook.v : DAMAGE[ev.primary] ? DAMAGE[ev.primary].label : FAMILY[ev.family].label;
  if (ev.family === 'outlook') ev.forecastEscalation = ev.fcst[0].day === 1 ? 0.75 : 0.5;
  ev.inOutlook = outlooks.find(o => o.cat !== 'SLGT' && o.day === 1 && inGeom([(ev.bbox[0] + ev.bbox[2])/2, (ev.bbox[1] + ev.bbox[3])/2], o.geom));
  score(ev);
  return ev;
}

// ---------------------------------------------------------------- CAT Event Priority Index
// Each factor is 0..1, or null when unknown. Score = weighted mean of the known factors × 100,
// published only when severity is known and the known factors carry ≥ 60% of the weight.
function score(ev){
  const S = ev.sev, f = {}, why = {}, missing = [];
  const max = (...v) => { const k = v.filter(x => x != null); return k.length ? Math.max(...k) : null; };
  // 1. Physical severity — peril-specific normalization
  let sev = null;
  switch (ev.family){
    case 'severe': {
      const hail = S.hail ? interp(S.hail.v, [[0.75, .15], [1, .3], [1.75, .55], [2.5, .8], [3, .92], [4, 1]]) : null;
      const gust = S.gust ? interp(S.gust.v, [[50, .15], [58, .3], [70, .5], [80, .68], [90, .82], [100, .95], [110, 1]]) : null;
      const efv = S.ef ? ({EFU:.6, EF0:.6, EF1:.7, EF2:.82, EF3:.92, EF4:1, EF5:1})[S.ef.v] : null;
      const tor = S.torThreat === 'CATASTROPHIC' ? 1 : S.torThreat === 'CONSIDERABLE' ? .85 : (S.torReports || S.torObserved) ? .72 : S.torWarn ? .55 : null;
      const dmgT = S.tstmThreat === 'DESTRUCTIVE' ? .75 : S.tstmThreat === 'CONSIDERABLE' ? .55 : null;
      sev = max(hail, gust, efv, tor, dmgT, ev.alerts.length ? .3 : null, ev.reports.length ? .25 : null);
      why.sev = 'Hail size, wind gusts, tornado reports/warnings/threat tags and surveyed EF rating (highest applies)'; break;
    }
    case 'flood': sev = max(S.ffThreat === 'CATASTROPHIC' ? 1 : S.ffThreat === 'CONSIDERABLE' ? .7 : null,
      ev.alertTypes.includes('Flash Flood Warning') ? .45 : ev.alertTypes.length ? .35 : null,
      S.river ? (S.river.v === 'major' ? .75 : .5) : null, S.floodReports ? interp(S.floodReports.v, [[1, .5], [5, .65], [15, .8]]) : null,
      S.rain ? interp(S.rain.v, [[3, .4], [5, .6], [8, .85], [12, 1]]) : null);
      why.sev = 'Flash-flood damage threat tags, river flood category, flood reports and rainfall totals'; break;
    case 'winter': sev = max(ev.alertTypes.includes('Ice Storm Warning') ? .7 : null, ev.alertTypes.includes('Blizzard Warning') ? .65 : null,
      ev.alertTypes.some(t => /Winter Storm Warning|Lake Effect|Heavy Snow/.test(t)) ? .45 : ev.alertTypes.length ? .3 : null,
      S.snow ? interp(S.snow.v, [[6, .3], [12, .5], [18, .65], [24, .8], [36, .95]]) : null, S.ice ? interp(S.ice.v, [[.25, .45], [.5, .7], [1, .95]]) : null);
      why.sev = 'Snow and ice accumulation reports and warning type (ice storm, blizzard, winter storm)'; break;
    case 'freeze': {
      let v = max(ev.alertTypes.some(t => /Hard Freeze Warning|Extreme Cold Warning/.test(t)) ? .45 : null,
        ev.alertTypes.some(t => /Wind Chill|Freeze Warning/.test(t)) ? .3 : null, ev.alertTypes.length ? .25 : null,
        S.minTemp ? interp(-S.minTemp.v, [[-32, .2], [-20, .45], [-10, .6], [0, .75], [15, .9]]) : null);
      if (v != null && ev.states.some(s => SOUTH.has(s))) v = Math.min(1, v + .12);   // less freeze-protected construction
      sev = v; why.sev = 'Freeze/cold warning type and measured minimum temperature; southern states weighted higher (pipes and sprinklers less protected)'; break;
    }
    case 'tropical': sev = max(ev.alertTypes.includes('Extreme Wind Warning') ? 1 : null, ev.alertTypes.includes('Hurricane Warning') ? .8 : null,
      ev.alertTypes.includes('Storm Surge Warning') ? .8 : null, ev.alertTypes.includes('Tropical Storm Warning') ? .5 : null, ev.alertTypes.length ? .4 : null,
      S.tcWind ? interp(S.tcWind.kt, [[34, .35], [50, .45], [64, .62], [83, .74], [96, .84], [113, .94], [137, 1]]) : null);
      why.sev = 'NHC analyzed intensity and tropical warning type (extreme wind, hurricane, storm surge, tropical storm)'; break;
    case 'highwind': sev = max(S.gust ? interp(S.gust.v, [[50, .15], [58, .3], [70, .5], [80, .68], [90, .82], [100, .95]]) : null, ev.alertTypes.length ? .35 : null);
      why.sev = 'Measured or reported wind gusts and High Wind Warnings'; break;
    case 'heat': sev = ev.alertTypes.length ? .3 : null; why.sev = 'Extreme heat warnings'; break;
    case 'wildfire': {
      let v = S.fireAcres ? logInterp(S.fireAcres.raw, [[1000, .3], [5000, .42], [20000, .58], [100000, .78], [300000, .92], [1000000, 1]]) : null;
      if (v != null && S.contained) v *= S.contained.v >= 90 ? .6 : S.contained.v >= 50 ? .85 : 1;
      sev = max(v, ev.alertTypes.length ? .6 : null, ev.reports.length ? .5 : null);
      why.sev = 'Mapped fire size (reduced as containment rises), Fire Warnings (evacuations) and wildfire reports'; break;
    }
    case 'quake': sev = max(S.mmi ? interp(S.mmi.raw, [[4, .2], [5, .35], [6, .55], [7, .72], [8, .88], [9, 1]]) : null,
      S.mag ? interp(+S.mag.v, [[4, .25], [5, .45], [6, .7], [7, .9], [7.5, 1]]) : null,
      S.pager ? ({green:.2, yellow:.6, orange:.9, red:1})[S.pager.raw] : null);
      why.sev = 'ShakeMap intensity, magnitude and USGS PAGER alert (highest applies)'; break;
    case 'outlook': sev = ({SLGT:.35, ENH:.55, MDT:.8, HIGH:1})[ev.fcst[0].cat]; why.sev = 'SPC categorical risk level'; break;
  }
  if (ev.members.every(watchLike)){
    if (ev.members.some(m => m.src === 'rivfc')) sev = S.rivFcst ? (S.rivFcst.raw === 'major' ? .6 : .4) : sev;
    sev = sev == null ? null : Math.min(sev, .45);
  }
  f.sev = sev;
  // 2. Population & development density
  f.pop = ev.population == null ? null : clamp(.65*(logInterp(Math.max(ev.population, 1), [[1e4, .1], [1e5, .35], [1e6, .7], [5e6, 1]]) || 0)
    + .35*(interp(ev.density, [[10, .05], [50, .25], [200, .5], [1000, .8], [3000, 1]]) || 0));
  why.pop = 'Census county population within the footprint (scaled by intersected share) and population density';
  // 3. Geographic extent
  const big = ['winter', 'freeze', 'heat', 'tropical', 'outlook'].includes(ev.family);
  const area = ev.impactArea || ev.warnedArea || ev.countyAlertArea || ev.forecastArea;
  if (area) f.ext = logInterp(area, big ? [[500, .1], [5000, .35], [40000, .7], [150000, 1]] : [[20, .05], [200, .3], [2000, .65], [15000, 1]]);
  else if (ev.counties.size) f.ext = interp(ev.counties.size, [[1, .1], [3, .3], [8, .6], [20, .9]]);
  else f.ext = null;
  why.ext = area ? 'Footprint area (surveyed, warned, county-based or forecast)' : 'Number of counties with reports (no footprint available)';
  // 4. Supporting damage evidence
  if (ev.family === 'outlook') f.dmg = null;
  else if (!(W.dmg.ok && W.dmg.ok.lsr) && !ev.demo) f.dmg = ev.surveys.length ? .85 : null;
  else {
    let d = interp(ev.damageReports.length, [[0, 0], [1, .3], [3, .45], [8, .65], [20, .85], [40, 1]]);
    if (ev.surveys.length) d = Math.max(d, .85);
    if (ev.quake){ if (ev.quake.cdi >= 6) d = Math.max(d, .6); if (ev.quake.alert === 'yellow') d = Math.max(d, .5); if (/orange|red/.test(ev.quake.alert || '')) d = Math.max(d, .8); }
    f.dmg = d;
  }
  why.dmg = 'Public reports describing actual damage, official damage surveys, felt-report intensity';
  // 5. Potential for escalation
  const now = Date.now();
  let x = ev.family === 'outlook' ? ev.forecastEscalation : ev.active ? .6 : now - ev.upd < 6*3600000 ? .35 : .1;
  if (S.emergency) x = 1;
  if (ev.inOutlook) x = Math.min(1, x + .2);
  if (ev.relatedActive) x = Math.min(1, x + .1);
  if (ev.reports.some(m => now - m.t1 < 2*3600000)) x = Math.min(1, x + .2);
  if (S.contained && S.contained.v < 25) x = Math.min(1, x + .2);
  if (ev.storm) x = Math.max(x, ev.storm.coneGeom ? .85 : .7);
  if (ev.rivfc && ev.rivfc.length) x = Math.min(1, x + .1);
  f.esc = x; why.esc = 'Active warnings, recent reports, emergencies, active watches nearby and higher SPC risk over the area';

  const w = C.weights, keys = ['sev', 'pop', 'ext', 'dmg', 'esc'], total = keys.reduce((s, k) => s + (+w[k] || 0), 0) || 1;
  let num = 0, den = 0;
  for (const k of keys){ if (f[k] == null){ missing.push(k); continue; } num += (+w[k] || 0)*f[k]; den += (+w[k] || 0); }
  const avail = den/total;
  let sc = f.sev != null && avail >= 0.6 ? Math.round(100*num/den) : null;
  // ---- documented overrides for exceptional official signals
  const ov = [];
  const floor = (v, why2) => { if (sc == null || sc < v){ sc = v; } ov.push(why2); };
  if (S.emergency === 'tornado') floor(90, 'Tornado emergency or catastrophic tornado damage threat: minimum 90');
  if (S.emergency === 'flood') floor(88, 'Flash flood emergency or catastrophic damage threat: minimum 88');
  if (ev.alertTypes.includes('Extreme Wind Warning')) floor(90, 'Extreme Wind Warning (destructive hurricane winds): minimum 90');
  if (ev.alertTypes.includes('Hurricane Warning') && ev.active) floor(70, 'Active Hurricane Warning: minimum 70');
  if (S.tstmThreat === 'DESTRUCTIVE') floor(70, 'Destructive severe thunderstorm damage threat: minimum 70');
  if (S.ef && /EF[3-5]/.test(S.ef.v)) floor(85, 'Surveyed EF3 or stronger tornado: minimum 85');
  if (S.pager && S.pager.raw === 'orange') floor(85, 'USGS PAGER orange alert: minimum 85');
  if (S.pager && S.pager.raw === 'red') floor(95, 'USGS PAGER red alert: minimum 95');
  if (ev.storm && ev.storm.cat >= 4 && ev.alertTypes.includes('Hurricane Warning') && ev.active) floor(85, 'Category 4–5 hurricane with an active Hurricane Warning: minimum 85');
  if (ev.family === 'wildfire' && ev.alertTypes.includes('Fire Warning') && ev.alerts.some(m => m.active)) floor(70, 'Active Fire Warning (evacuations): minimum 70');
  // forecast-only threats and watch-only events cannot outrank observed events of similar size
  const cap = (v, why2) => { if (sc != null && sc > v){ sc = v; ov.push(why2); } };
  if (ev.family === 'outlook') cap(({SLGT:55, ENH:64, MDT:79, HIGH:90})[ev.fcst[0].cat], `Forecast-only threat capped by SPC risk level (${ev.fcst[0].cat})`);
  else if (ev.members.every(watchLike)) cap(64, ev.members.some(m => m.src === 'rivfc') ? 'Forecast river flooding capped at 64 until flooding is observed' : 'Watch-only event capped at 64 until warnings or reports');
  ev.factors = f; ev.why = why; ev.missing = missing; ev.overrides = ov; ev.score = sc; ev.pclass = classOf(sc);
  const observed = ev.reports.length || ev.surveys.length || ev.rivers.length || ev.quakes.length || ev.fires.length || (ev.storm && ev.footprints.length);
  ev.confidence = sc == null ? 'Insufficient data' : avail >= 0.9 && observed ? 'High' : avail >= 0.75 ? 'Medium' : 'Low';
  ev.preliminary = sc != null && ev.confidence === 'Low';
  ev.sevSort = f.sev == null ? -1 : f.sev;
}

// ---------------------------------------------------------------- recommended action (neutral; no coverage/loss determinations)
function recommend(ev){
  const r = [], now = Date.now();
  if (ev.family === 'outlook' || ev.members.every(watchLike)) r.push(ev.pclass === 'high' || ev.pclass === 'crit' ? 'Review developing threat.' : 'Continue monitoring.');
  else if (ev.pclass === 'crit') r.push(ev.damageReports.length || ev.surveys.length ? 'Prioritize internal exposure analysis.' : 'Conduct internal geographic exposure analysis.');
  else if (ev.pclass === 'high') r.push('Conduct internal geographic exposure analysis.');
  else if (ev.pclass === 'elev') r.push('Continue monitoring; review the updated event footprint as reports arrive.');
  else r.push('Continue monitoring.');
  if (ev.reports.some(m => m.damage && now - m.t1 < 3*3600000)) r.push('Review new public damage reports.');
  if (ev.surveys.length) r.push('Review the officially surveyed damage path.');
  if (ev.footprints && ev.footprints.some(f => f.kind === 'hail')) r.push('Review the estimated hail swath; confirm against later radar and survey data.');
  if (ev.fires && ev.fires.length) r.push('Review the mapped fire perimeter and containment updates.');
  if (ev.storm) r.push('Review the forecast cone and wind swath as each NHC advisory updates.');
  if (ev.footprints && ev.footprints.some(f => f.kind === 'shake')) r.push('Review the ShakeMap strong-shaking footprint.');
  if (ev.rivfc && ev.rivfc.length) r.push('Monitor forecast river crests.');
  if (ev.active && ev.family !== 'outlook') r.push('Review updated event footprint as warnings change.');
  return [...new Set(r)];
}

// ---------------------------------------------------------------- engine run
let EVENTS = [], lastBuild = 0, buildTimer = null;
const PREV = store.get('cat.prev', {});     // event id → {cls, first}
function rebuild(){
  clearTimeout(buildTimer);
  buildTimer = setTimeout(() => {
    try {
      if (!C.demo) archiveAlerts();
      const O = buildObservations(C.demo);
      const outlooks = O.filter(o => o.src === 'spc');
      if (!C.demo) for (const o of O) if (o.src === 'quake' && SHAKE_MIN(o.q)) loadShake(o.q);
      if (CO.ready) for (const o of O) if (o.counties == null && o.lon != null){ const c = countyAt(o.lon, o.lat); o.counties = c ? [c.fips] : []; }
      const evs = groupObservations(O).map(e => assess(e, outlooks));
      const now = Date.now(), seen = new Set(EVENTS.map(e => e.id));
      for (const e of evs){
        const p = PREV[e.id];
        e.isNew = !p ? EVENTS.length > 0 || !lastBuild ? !!lastBuild : false : now - p.first < 30*60000;
        const rank = k => ['mon', 'elev', 'high', 'crit'].indexOf(k);
        e.escalated = p && e.pclass && rank(e.pclass) > rank(p.cls);
        if (!p) PREV[e.id] = {cls:e.pclass, first:now}; else if (e.pclass) p.cls = e.pclass;
        if (lastBuild && !seen.has(e.id) && e.pclass === 'crit' && !e.demo) notifyCritical(e);
      }
      for (const k of Object.keys(PREV)) if (now - PREV[k].first > 35*86400000) delete PREV[k];
      store.set('cat.prev', PREV);
      EVENTS = evs; lastBuild = now;
      render();
    } catch (e) { console.error('CAT build', e); }
  }, 350);
}

// ---------------------------------------------------------------- demonstration data (never mixed with live data)
function demoObservations(){
  const now = Date.now(), h = 3600000, O = [];
  const ell = (cx, cy, rx, ry, rot = 0) => ({type:'Polygon', coordinates:[Array.from({length:41}, (_, i) => {
    const a = i/40*2*Math.PI, x = rx*Math.cos(a), y = ry*Math.sin(a);
    return [cx + x*Math.cos(rot) - y*Math.sin(rot), cy + x*Math.sin(rot) + y*Math.cos(rot)];
  })]});
  const A = (id, event, geom, extra) => {
    const map = ALERTS[event];
    const a = Object.assign({id, event, peril:map[0], family:map[1], kind:map[2], url:'', sent:now - 2*h, onset:now - 2*h, expires:now + 2*h,
      headline:'DEMONSTRATION ' + event, area:'Demonstration area', sender:'Demonstration', same:[], geom, live:true}, extra);
    const b = geom ? bboxOf(geom) : a.same.map(f => CO.byFips.get(f)?.bbox).filter(Boolean).reduce(bboxUnion, [180, 90, -180, -90]);
    O.push({uid:'A:' + id, src:'alert', a, family:a.family, peril:a.peril, kind:a.kind, t0:a.onset, t1:now, upd:a.sent, bbox:b, geom, counties:a.same, active:true, demo:true});
  };
  const R = (lon, lat, type, mag, unit, remark, city, state, hrs) => {
    const per = lsrPeril(type), r = {lon, lat, type, mag, unit, remark, city, state, time:new Date(now - hrs*h).toISOString(), source:'Demonstration', qualifier:''};
    O.push({uid:'L:demo:' + lon + lat + type, src:'lsr', r, family:per[1], peril:per[0], kind:'report', t0:now - hrs*h, t1:now - hrs*h, upd:now - hrs*h,
      bbox:[lon, lat, lon, lat], lon, lat, damage:DAMAGE_RE.test(remark), counties:null, demo:true});
  };
  // Central Plains — severe hail (Wichita area)
  A('demo-svr-1', 'Severe Thunderstorm Warning', ell(-97.35, 37.7, .55, .3, .4), {hail:2.75, gust:70, tstmThreat:'CONSIDERABLE'});
  [[-97.6, 37.6, 2.75, 'Hail through windshields, roof damage to several homes.'], [-97.4, 37.72, 2.0, 'Dented vehicles and broken windows.'],
   [-97.2, 37.8, 1.75, ''], [-97.05, 37.9, 1.5, 'Siding damage reported.']].forEach(([x, y, m, t], i) =>
    R(x, y, 'HAIL', m, 'INCH', 'DEMONSTRATION — ' + t, 'Demo ' + (i + 1), 'KS', 1 + i*.3));
  // Southeast — flash flooding (Birmingham area)
  A('demo-ffw-1', 'Flash Flood Warning', ell(-86.8, 33.5, .45, .3), {ffThreat:'CONSIDERABLE'});
  [[-86.9, 33.45, 'Water rescue; homes flooded along creek.'], [-86.7, 33.55, 'Road washed out.'], [-86.85, 33.6, 'Several basements flooded.']]
    .forEach(([x, y, t], i) => R(x, y, 'FLASH FLOOD', null, '', 'DEMONSTRATION — ' + t, 'Demo ' + (i + 5), 'AL', 2 + i*.5));
  // West — wildfire (Butte County, CA)
  A('demo-fire-1', 'Fire Warning', null, {same:['06007']});
  R(-121.6, 39.75, 'WILDFIRE', null, '', 'DEMONSTRATION — Structures threatened; evacuation ordered.', 'Demo 8', 'CA', 3);
  // Midwest — prolonged freeze (watch, developing)
  A('demo-frz-1', 'Hard Freeze Watch', null, {same:['17031', '17043', '17197', '18089'], expires:now + 30*h});
  // tropical warnings for the demonstration hurricane
  A('demo-hu-1', 'Hurricane Warning', null, {same:['22051', '22057', '22075', '22087', '22071']});
  demoPhase2(O, now, ell);
  return O;
}
// Phase 2 demonstration data: a hurricane, a wildfire perimeter, a ShakeMap and river forecasts (never mixed with live data)
const DEMO_P2 = {storms:[], fires:[], rivfc:[]};
function demoPhase2(O, now, ell){
  const h = 3600000;
  const ring = (cx, cy, r) => ({type:'Polygon', coordinates:[circle(cx, cy, r, 40)]});
  // Hurricane approaching the Louisiana coast
  const pts = [[-89.7, 28.2, 0, 105, 3], [-90.1, 29.6, 12, 95, 2], [-90.4, 31.2, 24, 55, 0], [-90.4, 33.0, 36, 35, 0]].map(([x, y, tau, kt, ss]) =>
    ({type:'Feature', geometry:{type:'Point', coordinates:[x, y]}, properties:{stormname:'DEMONSTRATION', stormtype:'HU', basin:'al', stormnum:99, tau, maxwind:kt, ssnum:ss, mslp:958, advisnum:'12'}}));
  const trk = [{type:'Feature', geometry:{type:'LineString', coordinates:pts.map(f => f.geometry.coordinates)}, properties:{}}];
  const cone = {type:'Polygon', coordinates:[[[-89.5, 28.1], [-89.0, 29.7], [-88.9, 31.4], [-89.1, 33.6], [-91.7, 33.6], [-92.0, 31.2], [-91.2, 29.4], [-89.9, 28.0], [-89.5, 28.1]]]};
  const sw50 = ell(-89.75, 28.85, .9, .75), sw64 = ell(-89.75, 28.75, .45, .38);
  const storm = {key:'al99', adv:'12', name:'Demonstration', kind:'Major hurricane', kt:105, cat:3, mslp:958, lon:-89.7, lat:28.2, us:true, demo:true,
    pts, trk, cone:[{geometry:cone}], swath:[], coneGeom:{type:'MultiPolygon', coordinates:[cone.coordinates]},
    sw50:{type:'MultiPolygon', coordinates:[sw50.coordinates]}, sw64:{type:'MultiPolygon', coordinates:[sw64.coordinates]}};
  storm.bbox = [bboxOf(cone), bboxOf(sw50)].reduce(bboxUnion);
  // Wildfire perimeter next to the demonstration Fire Warning (Butte County, CA)
  const fire = {type:'Feature', geometry:ell(-121.45, 39.8, .1, .07, .3), properties:{attr_IncidentName:'Demonstration', poly_GISAcres:51200, attr_PercentContained:15,
    attr_FireDiscoveryDateTime:now - 40*h, attr_POOState:'US-CA', attr_POOCounty:'Butte', attr_ModifiedOnDateTime_dt:now - 2*h, attr_UniqueFireIdentifier:'DEMO-CA-0001'}};
  // River forecasts: one beside the Birmingham flash flood, one standalone in Iowa
  const rf = (x, y, st, loc) => ({type:'Feature', geometry:{type:'Point', coordinates:[x, y]}, properties:{status:st, location:'DEMO ' + loc, waterbody:'Demonstration River', state:'',
    forecast:st === 'major' ? 31 : 24, flood:18, moderate:22, major:28, units:'ft', gaugelid:'DEMO' + loc.length}});
  DEMO_P2.storms = [storm]; DEMO_P2.fires = [fire];
  DEMO_P2.rivfc = [rf(-86.95, 33.4, 'major', 'Valley Creek'), rf(-91.5, 41.65, 'moderate', 'Iowa River')];
  addPhase2Obs(O, now - C.period*h, now, DEMO_P2);
  // Earthquake with a ShakeMap (southern California)
  const q = {id:'demo-q1', mag:6.1, place:'DEMONSTRATION — 12 km N of Ridgecrest, CA', time:now - 5*h, felt:5200, mmi:7.4, cdi:6.2, alert:'yellow', depth:8, lon:-117.65, lat:35.72, url:''};
  P2.shake.set('demo-q1', {t:1, has:true, polys:[[4, 70], [5, 42], [6, 24], [7, 11]].map(([v, r]) => { const g = ring(q.lon, q.lat, r); return {v, geom:g, bbox:bboxOf(g)}; })});
  O.push({uid:'Q:demo-q1', src:'quake', q, family:'quake', peril:'quake', kind:'measured', t0:q.time, t1:q.time, upd:q.time,
    bbox:[q.lon, q.lat, q.lon, q.lat], lon:q.lon, lat:q.lat, counties:null, demo:true});
}


// ---------------------------------------------------------------- filtering, metrics
const F = {priority:'all', peril:'all', region:'all', state:'all', status:'all', sort:'priority', limit:60};
function filtered(){
  return EVENTS.filter(e => {
    if (F.priority === 'ch' && !(e.pclass === 'crit' || e.pclass === 'high')) return false;
    if (F.priority !== 'all' && F.priority !== 'ch' && e.pclass !== F.priority) return false;
    if (F.peril !== 'all' && e.family !== F.peril && !(F.peril === 'forecast' && e.family === 'outlook')) return false;
    if (F.region !== 'all' && !e.regions.includes(F.region)) return false;
    if (F.state !== 'all' && !e.states.includes(F.state)) return false;
    if (F.status !== 'all' && e.status !== F.status) return false;
    return true;
  });
}
const sorters = {
  priority:(a, b) => (b.score ?? -1) - (a.score ?? -1) || b.upd - a.upd,
  recent:(a, b) => b.upd - a.upd,
  severity:(a, b) => b.sevSort - a.sevSort || (b.score ?? -1) - (a.score ?? -1),
  extent:(a, b) => (b.impactArea || b.warnedArea || b.countyAlertArea || b.forecastArea || 0) - (a.impactArea || a.warnedArea || a.countyAlertArea || a.forecastArea || 0) || b.counties.size - a.counties.size,
  reports:(a, b) => b.reports.length - a.reports.length,
  type:(a, b) => a.type.localeCompare(b.type) || (b.score ?? -1) - (a.score ?? -1)
};
function metrics(list){
  const live = list.filter(e => e.family !== 'outlook');
  const M = {};
  M.priority = list.filter(e => e.pclass === 'crit' || e.pclass === 'high').length;
  const cset = new Map();
  for (const e of live) if (e.stage >= 2) for (const x of e.counties.values()) (cset.get(x.c.fips) || cset.set(x.c.fips, {c:x.c, evs:[]}).get(x.c.fips)).evs.push(e);
  M.counties = CO.ready ? cset.size : null; M.countyMap = cset;
  const impact = new Map(), warned = new Map();
  for (const e of live){ for (const [k, v] of e._cells.impact) impact.set(k, v); for (const [k, v] of e._cells.warned) warned.set(k, v); }
  M.impact = impact.size ? [...impact.values()].reduce((a, b) => a + b, 0) : null;
  const by = {};
  for (const e of live) for (const f of e.footprints || []){ if (!(f.areaMi > 0)) continue; const k = f.label.replace(/^.* perimeter$/, 'Mapped fire perimeter').replace(/^EF\S* /, ''); (by[k] || (by[k] = {a:0, n:0})).a += f.areaMi || 0; by[k].n++; }
  M.impactBy = Object.keys(by).length ? by : null;
  M.warned = warned.size ? [...warned.values()].reduce((a, b) => a + b, 0) : null;
  const reps = new Map();
  for (const e of live) for (const m of e.damageReports) reps.set(m.uid, {m, e});
  M.damage = (W.dmg.ok && W.dmg.ok.lsr) || C.demo ? reps.size : null; M.damageList = [...reps.values()];
  return M;
}

// ---------------------------------------------------------------- DOM
let built = false, selId = null, detailOpen = false, layersOpen = false;
function build(){
  if (built) return; built = true;
  const root = document.createElement('div');
  root.id = 'cat';
  root.setAttribute('aria-label', 'CAT Assessment Wall');
  root.innerHTML = `
  <header class="k-head">
    <div class="k-title"><span class="shield">${ICON.shield}</span><div><h1>CAT Assessment Wall</h1><p>National Catastrophe Intelligence</p></div></div>
    <nav class="k-nav" aria-label="Choose view">
      <button data-view="weather" aria-pressed="false">${ICON.cloud}<span>Weather<span class="lg"> Wall</span></span></button>
      <button data-view="cat" class="on" aria-pressed="true">${ICON.shield}<span>CAT<span class="lg"> Assessment Wall</span></span></button>
    </nav>
    <div class="k-meta">
      <span class="k-pill hide-sm" id="kRefreshed">Loading data…</span>
      <button class="k-iconbtn hide-sm" id="kStatus" aria-label="Data source status"><span class="k-dot" id="kStatusDot"></span><span id="kStatusTxt">Sources</span></button>
      <button class="k-iconbtn hide-sm" id="kRefresh" aria-label="Refresh data now">${ICON.refresh}<span>Refresh</span></button>
      <button class="k-iconbtn hide-sm" id="kPresent" aria-label="Presentation mode">${ICON.screen}<span>Present</span></button>
      <button class="k-iconbtn hide-sm" id="kSettings" aria-label="Settings">${ICON.gear}</button>
      <button class="k-iconbtn" id="kMore" aria-label="More controls">${ICON.dots}</button>
      <span class="k-clock" id="kClock" aria-live="off"></span>
    </div>
  </header>
  <section class="k-cards" aria-label="Summary">
    <button class="k-card red" id="mPri"><span class="v">—</span><span class="l">Priority events</span><span class="s">Critical and High</span></button>
    <button class="k-card amber" id="mCo"><span class="v">—</span><span class="l">Counties of concern</span><span class="s"></span></button>
    <button class="k-card blue" id="mArea"><span class="v">—</span><span class="l">Estimated impact area (mi²)</span><span class="s"></span></button>
    <button class="k-card teal" id="mDmg"><span class="v">—</span><span class="l">Damage reports</span><span class="s"></span></button>
  </section>
  <section class="k-main">
    <div class="k-mapwrap" aria-label="National catastrophe map">
      <div id="catMapSlot"></div>
      <div class="k-maptools">
        <div class="k-viewbtns" role="group" aria-label="Map area">
          <button data-area="us" class="on">Lower 48</button><button data-area="ak">Alaska</button><button data-area="hi">Hawaii</button><button data-area="pr">Puerto Rico</button>
        </div>
        <span class="sp"></span>
        <button id="kZoomEv" hidden>${ICON.zoom}<span>Zoom to event</span></button>
        <button id="kLayersBtn" aria-expanded="false">${ICON.layers}<span>Layers</span></button>
      </div>
      <div class="k-layers" id="kLayers" hidden></div>
      <div class="k-caption" id="kCaption" hidden></div>
      <button class="k-fpill" id="kFPill" hidden></button>
      <div class="k-legend" id="kLegend"></div>
    </div>
    <aside class="k-side" aria-label="National event monitoring">
      <div class="k-reghead">
        <div class="row1"><h2>National event monitoring</h2><button id="kClear" hidden>Reset filters ✕</button><button id="kExport" title="Export the listed events">Export</button><select id="kSort" aria-label="Sort events">
          <option value="priority">Priority</option><option value="recent">Most recent</option><option value="severity">Severity</option>
          <option value="extent">Geographic extent</option><option value="reports">Public reports</option><option value="type">Event type</option></select></div>
        <div class="k-fbar" id="kFBar" role="status" hidden><span class="t"></span><button id="kReset">Reset to default</button></div>
        <div class="k-chips" id="kPeriod" role="group" aria-label="Monitoring period">${PERIODS.map(([h, l]) => `<button data-h="${h}">${l}</button>`).join('')}</div>
        <div class="row2">
          <select id="fPri" aria-label="Priority filter"><option value="all">All priorities</option><option value="ch">Critical + High</option>
            <option value="crit">Critical</option><option value="high">High</option><option value="elev">Elevated</option><option value="mon">Monitor</option></select>
          <select id="fPer" aria-label="Peril filter"><option value="all">All perils</option>${Object.entries(FAMILY).filter(([k]) => k !== 'outlook').map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}<option value="forecast">Forecast threats</option></select>
          <select id="fReg" aria-label="Region filter"><option value="all">All regions</option>${REGIONS.map(r => `<option>${r}</option>`).join('')}</select>
          <select id="fSt" aria-label="State filter"><option value="all">All states</option></select>
          <select id="fStat" aria-label="Status filter"><option value="all">Any status</option><option>Active</option><option>Recent</option><option>Ended</option><option>Historical</option><option>Forecast</option></select>
        </div>
      </div>
      <div class="k-list" id="kList" role="list"></div>
      <section class="k-detail" id="kDetail" hidden aria-label="Event detail">
        <div class="k-dhead"><button id="kBack">${ICON.back}<span>Events</span></button><span class="sp"></span>
          <button id="kZoom2">${ICON.zoom}<span>Zoom to event</span></button></div>
        <div class="k-dbody" id="kDBody"></div>
      </section>
    </aside>
  </section>
  <div class="k-modal" id="kModal" hidden role="dialog" aria-modal="true"><div class="k-sheet">
    <div class="k-dhead"><h2 id="kMTitle"></h2><span class="sp"></span><button id="kMClose" aria-label="Close">Close</button></div>
    <div class="k-dbody" id="kMBody"></div></div></div>
  <div class="k-night" id="kNight" hidden></div>`;
  document.body.appendChild(root);
  if (matchMedia('(max-width:599px)').matches) $('#kLegend').classList.add('min');   // phones: legend starts folded
  wire();
  applyTheme();
}

function wire(){
  $$('#cat [data-view]').forEach(b => b.addEventListener('click', () => b.dataset.view === 'weather' ? hide() : show()));
  $('#mPri').addEventListener('click', () => {
    F.priority = F.priority === 'ch' ? 'all' : 'ch'; $('#fPri').value = F.priority; F.limit = 60;
    infoToast(F.priority === 'ch' ? 'Filter on: showing Critical and High events only. Tap the card again or Reset to undo.' : 'Filter off: showing all events.');
    closeDetail();
  });
  $('#mCo').addEventListener('click', openCounties);
  $('#mArea').addEventListener('click', openArea);
  $('#mDmg').addEventListener('click', () => { C.layers.dmgrep = true; saveC(); applyLayers(); openReports(); });
  $('#kSort').addEventListener('change', e => { F.sort = e.target.value; render(); });
  $('#kClear').addEventListener('click', resetFilters);
  $('#kExport').addEventListener('click', openExport);
  $('#kReset').addEventListener('click', resetFilters);
  $('#kFPill').addEventListener('click', resetFilters);
  for (const [id, k] of [['#fPri', 'priority'], ['#fPer', 'peril'], ['#fReg', 'region'], ['#fSt', 'state'], ['#fStat', 'status']])
    $(id).addEventListener('change', e => { F[k] = e.target.value; F.limit = 60; render(); });
  $('#kPeriod').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (!b) return; setPeriod(+b.dataset.h); });
  $('#kList').addEventListener('click', e => { const b = e.target.closest('[data-ev]'); if (b) select(b.dataset.ev, true); const m = e.target.closest('.k-more'); if (m){ F.limit += 60; render(); } });
  $('#kBack').addEventListener('click', closeDetail);
  $('#kZoom2').addEventListener('click', () => zoomToEvent(selId));
  $('#kZoomEv').addEventListener('click', () => zoomToEvent(selId));
  $('#kLayersBtn').addEventListener('click', () => { layersOpen = !layersOpen; renderLayers(); });
  $$('#cat [data-area]').forEach(b => b.addEventListener('click', () => { $$('#cat [data-area]').forEach(x => x.classList.toggle('on', x === b)); fitArea(b.dataset.area); }));
  $('#kRefresh').addEventListener('click', () => refreshAll(false));
  $('#kStatus').addEventListener('click', openSources);
  $('#kSettings').addEventListener('click', openSettings);
  $('#kPresent').addEventListener('click', togglePresent);
  $('#kMore').addEventListener('click', openMore);
  $('#kMClose').addEventListener('click', closeModal);
  $('#kModal').addEventListener('click', e => { if (e.target.id === 'kModal') closeModal(); });
  $('#kLegend').addEventListener('click', e => { if (e.target.closest('.hd')) $('#kLegend').classList.toggle('min'); });
  document.addEventListener('keydown', e => {
    if (!CAT.active) return;
    if (e.key === 'Escape'){ if (!$('#kModal').hidden) closeModal(); else if (detailOpen) closeDetail(); else if (layersOpen){ layersOpen = false; renderLayers(); } }
  });
  // user interaction pauses presentation cycling
  for (const t of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(t, () => { if (CAT.active) lastInteract = Date.now(); }, {passive:true});
}

// ---------------------------------------------------------------- rendering
const tagEv = s => s ? `<span class="k-ev-tag">${esc(s)}</span>` : '';
function sevLine(e){
  const S = e.sev, out = [];
  if (S.emergency) out.push(S.emergency === 'tornado' ? 'TORNADO EMERGENCY' : 'FLASH FLOOD EMERGENCY');
  if (S.ef) out.push(`Tornado ${S.ef.v} (surveyed)`);
  if (S.hail) out.push(`Hail ${S.hail.v}″ (${S.hail.ev.split(' ')[0].toLowerCase()})`);
  if (S.gust) out.push(`Gust ${S.gust.v} mph (${S.gust.ev.split(' ')[0].toLowerCase()})`);
  if (S.torReports && !S.ef) out.push(`${S.torReports.v} tornado report${S.torReports.v > 1 ? 's' : ''}`);
  if (S.river) out.push(`River: ${S.river.v} flooding`);
  if (S.ffThreat) out.push(`Flash flood threat: ${S.ffThreat.toLowerCase()}`);
  if (S.floodReports && !S.river) out.push(`${S.floodReports.v} flood report${S.floodReports.v > 1 ? 's' : ''}`);
  if (S.snow) out.push(`Snow ${S.snow.v}″`);
  if (S.ice) out.push(`Ice ${S.ice.v}″`);
  if (S.minTemp) out.push(`Low ${S.minTemp.v}°F (measured)`);
  if (S.mag) out.push(`M${S.mag.v}${S.mmi ? ' · shaking ' + S.mmi.v : ''}`);
  if (S.pager && S.pager.raw !== 'green') out.push(`PAGER ${S.pager.v}`);
  if (S.outlook) out.push(S.outlook.v + ' (forecast)');
  if (!out.length && e.alertTypes.length) out.push(e.alertTypes.slice(0, 2).join(', '));
  return out.slice(0, 3).join(' · ');
}
function dmgShort(e){ const d = DAMAGE[e.primary] || DAMAGE[e.damageChars[0]]; return d ? d.dmg.slice(0, 4).join(', ') : ''; }

const FILTER_LABEL = {
  priority:{ch:'Critical + High', crit:'Critical', high:'High', elev:'Elevated', mon:'Monitor'},
};
function activeFilters(){
  const out = [];
  if (F.priority !== 'all') out.push((FILTER_LABEL.priority[F.priority] || F.priority) + ' only');
  if (F.peril !== 'all') out.push(F.peril === 'forecast' ? 'Forecast threats' : (FAMILY[F.peril] ? FAMILY[F.peril].label : F.peril));
  if (F.region !== 'all') out.push(F.region);
  if (F.state !== 'all') out.push(F.state);
  if (F.status !== 'all') out.push(F.status);
  return out;
}
// Back to the default view: all filters off, priority sort, default period, nothing selected.
function resetFilters(){
  for (const [id, k] of [['#fPri', 'priority'], ['#fPer', 'peril'], ['#fReg', 'region'], ['#fSt', 'state'], ['#fStat', 'status']]){ F[k] = 'all'; $(id).value = 'all'; }
  F.sort = 'priority'; $('#kSort').value = 'priority'; F.limit = 60;
  // The monitoring period is a remembered setting and is deliberately left alone here.
  infoToast(`Filters reset · still showing ${periodLabel(C.period).toLowerCase()}`);
  if (detailOpen || selId) closeDetail(); else render();
}
let infoTimer = null;
function infoToast(msg){
  let t = $('#kInfoToast');
  if (!t){ t = document.createElement('div'); t.id = 'kInfoToast'; t.className = 'k-toast info'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(infoTimer); infoTimer = setTimeout(() => { t.hidden = true; }, 5000);
}

function render(){
  if (!built || !CAT.active) return;
  renderHeader();
  const list = filtered();
  // state filter options follow the data
  const sts = [...new Set(EVENTS.flatMap(e => e.states))].sort();
  const fs = $('#fSt'), cur = fs.value;
  fs.innerHTML = '<option value="all">All states</option>' + sts.map(s => `<option>${s}</option>`).join('');
  fs.value = sts.includes(cur) ? cur : 'all';
  $$('#kPeriod [data-h]').forEach(b => b.classList.toggle('on', +b.dataset.h === C.period));
  const active = activeFilters();
  $('#kClear').hidden = true;   // superseded by the amber filter bar below the heading
  const fb = $('#kFBar'), pill = $('#kFPill');
  fb.hidden = pill.hidden = !active.length;
  if (active.length){
    $('.t', fb).textContent = `Filtered: ${active.join(' · ')} — showing ${list.length} of ${EVENTS.length} events`;
    pill.textContent = `Filtered view · ${list.length} of ${EVENTS.length} events · Reset ✕`;
  }
  // demo banner
  let banner = $('#kDemoBanner');
  if (C.demo && !banner){ banner = document.createElement('div'); banner.id = 'kDemoBanner'; banner.className = 'k-demo';
    banner.textContent = 'DEMONSTRATION DATA — simulated events for testing the display. Not live. Turn off in Settings.'; $('#cat .k-cards').before(banner); }
  if (!C.demo && banner) banner.remove();
  renderCards(list);
  renderList(list);
  renderMap(list);
  if (detailOpen) renderDetail();
}

function setCard(id, value, sub, cls){
  const el = $(id), v = $('.v', el);
  v.textContent = value; v.classList.toggle('na', /^(N\/A|—|Unavailable|Loading)/.test(String(value)));
  $('.s', el).textContent = sub;
  if (cls != null) el.classList.toggle('quiet', !cls);
}
function renderCards(list){
  const M = metrics(list), per = periodLabel(C.period).toLowerCase();
  const loaded = C.demo || (W.SRC.alerts && W.SRC.alerts.everOk);
  setCard('#mPri', loaded ? M.priority : (W.SRC.alerts && W.SRC.alerts.ok === false ? 'Unavailable' : 'Loading…'), `Critical and High · ${per}`, M.priority > 0);
  $('#mPri').classList.toggle('sel', F.priority === 'ch');
  if (F.priority === 'ch') $('#mPri .s').textContent = 'FILTER ON · tap to show all';
  const selEv = selId && EVENTS.find(e => e.id === selId);
  if (selEv && CO.ready) setCard('#mCo', selEv.counties.size, `Selected event · ${M.counties} nationally`);
  else setCard('#mCo', M.counties == null ? (CO.failed ? 'Unavailable' : 'Loading…') : M.counties,
    CO.ready ? `Unique counties in event footprints · ${CO.list.length.toLocaleString()} counties loaded` : 'Loading county boundaries…');
  $('#mCo').classList.toggle('sel', !!selEv);
  setCard('#mArea', M.impact == null ? 'N/A' : fmtN(M.impact),
    M.impact == null ? (M.warned ? `No estimated footprint yet · warned area ≈ ${fmtN(M.warned)} mi²` : 'No estimated footprints available') : 'Surveyed/estimated footprints only');
  setCard('#mDmg', M.damage == null ? (W.SRC.lsr && W.SRC.lsr.ok === false ? 'Unavailable' : 'Loading…') : M.damage, `Public reports describing damage · ${per}`);
  CAT._metrics = M;
}

function rowHtml(e){
  const [k, label, glyph] = e.pclass ? classInfo(e.pclass) : ['na', 'Unscored', '◌'];
  const st = STAGES[e.historical ? 6 : e.stage];
  const tags = [`<span class="k-tag">${st[1]} ${esc(st[0])}</span>`, `<span class="k-tag">${esc(e.status)}</span>`];
  if (e.demo) tags.unshift('<span class="k-tag demo">DEMO</span>');
  if (e.isNew) tags.push('<span class="k-tag new">NEW</span>');
  if (e.escalated) tags.push('<span class="k-tag up">▲ Escalated</span>');
  const cc = e.counties.size;
  return `<button class="k-ev pc-${k} ${e.id === selId ? 'sel' : ''}" data-ev="${esc(e.id)}" role="listitem"
    aria-label="${esc(e.name)}, ${label}${e.score != null ? ' ' + e.score : ''}">
    <span class="bar"></span>
    <span class="nm">${esc(e.name)}</span>
    <span class="sc">${e.score != null ? `<b>${e.score}</b>` : '<b>—</b>'}<span>${glyph} ${label}${e.preliminary ? '*' : ''}</span></span>
    <span class="sub">${esc(e.type)}${dmgShort(e) ? ' · ' + esc(dmgShort(e)) : ''}</span>
    <span class="sub">${esc(sevLine(e))}${sevLine(e) ? ' · ' : ''}${cc ? cc + ' count' + (cc === 1 ? 'y' : 'ies') + ' of concern · ' : ''}updated ${esc(ago(e.upd))}</span>
    <span class="k-tags" style="grid-column:2/4">${tags.join('')}</span>
  </button>`;
}
function renderList(list){
  const L = $('#kList');
  const sorted = list.slice().sort(sorters[F.sort] || sorters.priority);
  if (!sorted.length){
    const src = W.SRC.alerts;
    L.innerHTML = `<div class="k-empty">${!C.demo && (!src || !src.everOk) ? 'Waiting for data sources…' :
      EVENTS.length ? `No events match these filters (${EVENTS.length} events hidden). Tap “Clear filters” to show everything.` : `No qualifying events in the ${periodLabel(C.period).toLowerCase()}. Data sources are being monitored.`}</div>`;
    return;
  }
  L.innerHTML = sorted.slice(0, F.limit).map(rowHtml).join('') +
    (sorted.length > F.limit ? `<button class="k-more">Show more (${sorted.length - F.limit} more)</button>` : '') +
    (sorted.some(e => e.preliminary) ? '<div class="k-empty" style="font-size:.8em">* Preliminary score: some factors unavailable (low confidence).</div>' : '');
}

// ---------------------------------------------------------------- header, clock, source health
const SOURCES = [
  ['alerts', 'NWS watches & warnings', 'api.weather.gov', 2], ['lsr', 'NWS storm reports (via Iowa Environmental Mesonet)', 'mesonet.agron.iastate.edu', 6],
  ['dat', 'NWS Damage Assessment Toolkit surveys', 'services.dat.noaa.gov', 15], ['rivers', 'NWS river gauges', 'mapservices.weather.noaa.gov', 15],
  ['quakes', 'USGS earthquakes', 'earthquake.usgs.gov', 10], ['spc1', 'SPC Day 1 outlook', 'spc.noaa.gov', 60], ['spc2', 'SPC Day 2 outlook', 'spc.noaa.gov', 120],
  ['radar', 'NEXRAD radar mosaic (IEM)', 'mesonet.agron.iastate.edu', 15], ['obs', 'NWS surface observations', 'mapservices.weather.noaa.gov', 30],
  ['nhc', 'NHC tropical cyclones (cone, track, wind swath)', 'mapservices.weather.noaa.gov', 30], ['fires', 'Wildfire perimeters (NIFC WFIGS)', 'services3.arcgis.com', 60],
  ['rivfc', 'NWS river flood forecasts', 'mapservices.weather.noaa.gov', 60], ['shakemap', 'USGS ShakeMap intensity', 'earthquake.usgs.gov', 0],
  ['rain', 'MRMS rainfall tiles (when the layer is on)', 'mesonet.agron.iastate.edu', 0],
  ['counties', 'Census county boundaries (bundled)', 'us-atlas · Census cartographic boundaries', 0], ['census', 'Census county population & housing (bundled)', 'ACS 2019–2023 5-year · public domain', 0]
];
function srcStatus(key, mins){
  const s = W.SRC[key];
  if (!s) return 'Pending';
  if (!s.everOk) return s.ok === false ? 'Unavailable' : 'Pending';
  if (s.ok === false) return 'Cached';
  if (mins && Date.now() - s.lastSuccess > mins*2*60000) return 'Delayed';
  return 'Current';
}
function renderHeader(){
  let ok = 0, bad = 0, n = 0, last = 0;
  for (const [k, , , m] of SOURCES){
    const st = srcStatus(k, m); if (st === 'Pending') continue;
    n++; if (st === 'Current') ok++; if (st === 'Unavailable') bad++;
    const s = W.SRC[k]; if (s && s.lastSuccess > last && k !== 'counties' && k !== 'census' && k !== 'rain') last = s.lastSuccess;
  }
  $('#kStatusTxt').textContent = n ? `${ok}/${n} sources current` : 'Checking sources';
  $('#kStatusDot').className = 'k-dot ' + (!n ? '' : bad ? 'bad' : ok < n ? 'warn' : 'ok');
  $('#kRefreshed').textContent = last ? 'Updated ' + new Date(last).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}) : 'Loading data…';
  const ck = $('#kClock'); ck.hidden = !C.clock;
  ck.textContent = new Date().toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
}

// ---------------------------------------------------------------- map layers
let layersAdded = false;
const DARK = [
  ['bg', 'background-color', '#0d1620'], ['ne', 'raster-brightness-max', .3], ['ne', 'raster-saturation', -.85],
  ['hill', 'hillshade-shadow-color', '#000000'], ['hill', 'hillshade-highlight-color', '#2b3946'], ['hill', 'hillshade-accent-color', '#000000'],
  ['water', 'fill-color', '#0a1219'], ['mask', 'fill-opacity', 0], ['state-casing', 'line-opacity', 0],
  ['state-line', 'line-color', '#5f7488'], ['state-line', 'line-width', 0.9*W.S], ['country', 'line-color', '#8ca0b3'],
  ['trunk', 'line-color', '#34414d'], ['minor-roads', 'line-color', '#28333e'], ['motorway-casing', 'line-opacity', 0], ['motorway', 'line-color', '#46566a'],
  ['shield', 'text-color', '#9fb2c4'], ['shield', 'text-halo-color', '#0d1620'],
  ['city-dot', 'circle-color', '#c9d4de'], ['city-dot', 'circle-stroke-color', '#0d1620'],
  ['city-label', 'text-color', '#c9d4de'], ['city-label', 'text-halo-color', 'rgba(10,16,24,.92)'],
  ['town-label', 'text-color', '#9fb2c4'], ['town-label', 'text-halo-color', '#0d1620'],
  ['minor-road-names', 'text-color', '#8a9aaa'], ['minor-road-names', 'text-halo-color', '#0d1620']
];
const ORIG = new Map();
function darkMap(on){
  const m = W.map; if (!m) return;
  for (const [id, prop, val] of DARK){
    if (!m.getLayer(id)) continue;
    const key = id + '|' + prop;
    if (on){ if (!ORIG.has(key)) ORIG.set(key, m.getPaintProperty(id, prop)); m.setPaintProperty(id, prop, val); }
    else if (ORIG.has(key)) m.setPaintProperty(id, prop, ORIG.get(key));
  }
  for (const id of ['alerts-line']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  for (const id of ['pin-dot', 'pin-label']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on && !C.layers.pins ? 'none' : 'visible');
}
function addLayers(){
  const m = W.map; if (layersAdded || !m) return; layersAdded = true;
  const S = W.S, empty = {type:'FeatureCollection', features:[]};
  for (const id of ['cat-counties', 'cat-evcounty', 'cat-warn', 'cat-fcst', 'cat-obsfp', 'cat-sel', 'cat-rep', 'cat-eq', 'cat-label', 'cat-fp', 'cat-fires', 'cat-trop', 'cat-shake'])
    m.addSource(id, {type:'geojson', data:empty});
  const below = 'mask', lines = 'city-dot';
  const op = () => C.opacity;
  // Phase 2 context layers (drawn first so event layers sit on top)
  m.addLayer({id:'cat-density', type:'fill', source:'cat-counties', layout:{visibility:'none'}, filter:['has', 'd'],
    paint:{'fill-color':['interpolate', ['linear'], ['get','d'], 1, '#14232f', 10, '#1f4560', 50, '#2a6a93', 200, '#3b8bc2', 1000, '#6db3e6', 5000, '#cde9ff'], 'fill-opacity':.6}}, below);
  m.addLayer({id:'cat-trop-cone', type:'fill', source:'cat-trop', filter:['==', ['get','k'], 'cone'], layout:{visibility:'none'}, paint:{'fill-color':'#ffffff', 'fill-opacity':.09}}, below);
  m.addLayer({id:'cat-fp-wind', type:'fill', source:'cat-fp', filter:['in', ['get','kind'], ['literal', ['hwind50', 'hwind64']]], layout:{visibility:'none'},
    paint:{'fill-color':['get','color'], 'fill-opacity':.28}}, below);
  m.addLayer({id:'cat-shake-fill', type:'fill', source:'cat-shake', layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.16}}, below);
  m.addLayer({id:'cat-fire-fill', type:'fill', source:'cat-fires', layout:{visibility:'none'}, paint:{'fill-color':'#ff6b35', 'fill-opacity':['case', ['==', ['get','ev'], 1], .6, .35]}}, below);
  m.addLayer({id:'cat-fp-hail', type:'fill', source:'cat-fp', filter:['==', ['get','kind'], 'hail'], layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.42}}, below);
  m.addLayer({id:'cat-fp-tor', type:'fill', source:'cat-fp', filter:['in', ['get','kind'], ['literal', ['tornado', 'damage']]], minzoom:7, layout:{visibility:'none'},
    paint:{'fill-color':['get','color'], 'fill-opacity':.55}}, below);
  m.addSource('cat-states-lbl', {type:'geojson', data:stateLabels()});
  m.addLayer({id:'cat-state-names', type:'symbol', source:'cat-states-lbl', layout:{visibility:'none',
    'text-field':['step', ['zoom'], ['case', ['==', ['get','small'], 1], ['get','ab'], ['get','name']], 6, ['get','name']],
    'text-font':['Noto Sans Bold'], 'text-size':['interpolate', ['linear'], ['zoom'], 3, 5.5*S, 5, 7.5*S, 7, 11*S],
    'text-letter-spacing':.22, 'text-max-width':8, 'text-allow-overlap':true, 'text-ignore-placement':true},
    paint:{'text-color':'#b8c7d6', 'text-opacity':.28}}, below);
  m.addLayer({id:'cat-county-line', type:'line', source:'cat-counties', layout:{visibility:'none'}, paint:{'line-color':'#2c3b49', 'line-width':.5*S}}, lines);
  m.addLayer({id:'cat-fcst-fill', type:'fill', source:'cat-fcst', layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.1*op()/.55}}, below);
  m.addLayer({id:'cat-evcounty-fill', type:'fill', source:'cat-evcounty', layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.3*op()/.55}}, below);
  m.addLayer({id:'cat-warn-fill', type:'fill', source:'cat-warn', layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.28*op()/.55}}, below);
  m.addLayer({id:'cat-obsfp-fill', type:'fill', source:'cat-obsfp', filter:['==', ['geometry-type'], 'Polygon'], layout:{visibility:'none'},
    paint:{'fill-color':['get','color'], 'fill-opacity':.55*op()/.55}}, below);
  m.addLayer({id:'cat-fcst-line', type:'line', source:'cat-fcst', layout:{visibility:'none'}, paint:{'line-color':['get','color'], 'line-width':1.8*S, 'line-dasharray':[4, 2.5]}}, lines);
  m.addLayer({id:'cat-evcounty-line', type:'line', source:'cat-evcounty', filter:['!=', ['get','kind'], 'watch'], layout:{visibility:'none'},
    paint:{'line-color':['get','color'], 'line-width':.8*S, 'line-opacity':.8, 'line-dasharray':[1, 1.8]}}, lines);
  m.addLayer({id:'cat-evcounty-wline', type:'line', source:'cat-evcounty', filter:['==', ['get','kind'], 'watch'], layout:{visibility:'none'},
    paint:{'line-color':['get','color'], 'line-width':.9*S, 'line-opacity':.85, 'line-dasharray':[4, 2.5]}}, lines);
  m.addLayer({id:'cat-warn-line', type:'line', source:'cat-warn', layout:{visibility:'none', 'line-cap':'round'},
    paint:{'line-color':['get','color'], 'line-width':1.8*S, 'line-dasharray':[1, 1.8]}}, lines);
  m.addLayer({id:'cat-obsfp-line', type:'line', source:'cat-obsfp', layout:{visibility:'none', 'line-cap':'round', 'line-join':'round'},
    paint:{'line-color':['get','color'], 'line-width':3.2*S}}, lines);
  m.addLayer({id:'cat-fp-line', type:'line', source:'cat-fp', filter:['!', ['in', ['get','kind'], ['literal', ['tornado', 'damage']]]], layout:{visibility:'none', 'line-join':'round'},
    paint:{'line-color':['get','color'], 'line-width':1.3*S, 'line-opacity':.9}}, lines);
  m.addLayer({id:'cat-fire-line', type:'line', source:'cat-fires', layout:{visibility:'none'}, paint:{'line-color':'#ff9f68', 'line-width':1.1*S}}, lines);
  m.addLayer({id:'cat-shake-line', type:'line', source:'cat-shake', layout:{visibility:'none'}, paint:{'line-color':['get','color'], 'line-width':1.2*S, 'line-opacity':.9}}, lines);
  m.addLayer({id:'cat-trop-coneline', type:'line', source:'cat-trop', filter:['==', ['get','k'], 'cone'], layout:{visibility:'none'},
    paint:{'line-color':'#e9eef3', 'line-width':1.3*S, 'line-dasharray':[3, 2], 'line-opacity':.8}}, lines);
  m.addLayer({id:'cat-trop-track', type:'line', source:'cat-trop', filter:['==', ['get','k'], 'track'], layout:{visibility:'none', 'line-cap':'round'},
    paint:{'line-color':'#e9eef3', 'line-width':1.8*S}}, lines);
  m.addLayer({id:'cat-sel-line', type:'line', source:'cat-sel', paint:{'line-color':'#ffffff', 'line-width':3*S, 'line-blur':.5*S, 'line-opacity':.95}}, lines);
  m.addLayer({id:'cat-eq-dot', type:'circle', source:'cat-eq', layout:{visibility:'none'},
    paint:{'circle-radius':['interpolate', ['linear'], ['get','mag'], 4, 7*S, 5, 11*S, 6, 16*S, 7, 23*S], 'circle-color':['get','color'],
      'circle-opacity':.8, 'circle-stroke-color':'#fff', 'circle-stroke-width':1.5*S}});
  m.addLayer({id:'cat-rep-dot', type:'circle', source:'cat-rep', layout:{visibility:'none', 'circle-sort-key':['get','hl']},
    paint:{'circle-radius':['case', ['==', ['get','hl'], 1], 7.5*S, ['==', ['get','dmg'], 1], 5.6*S, 4.2*S],
      'circle-color':['case', ['==', ['get','hl'], 1], '#9fd8ff', '#4fb3ff'],
      'circle-stroke-color':['case', ['==', ['get','dmg'], 1], '#ffffff', '#0d1620'], 'circle-stroke-width':['case', ['==', ['get','dmg'], 1], 2*S, 1*S]}});
  m.addLayer({id:'cat-rep-glyph', type:'symbol', source:'cat-rep', minzoom:6, layout:{visibility:'none', 'text-field':['get','g'], 'text-font':['Noto Sans Bold'],
    'text-size':8.5*S, 'text-allow-overlap':true, 'text-ignore-placement':true}, paint:{'text-color':'#04121f'}});
  m.addLayer({id:'cat-trop-pt', type:'circle', source:'cat-trop', filter:['==', ['get','k'], 'pt'], layout:{visibility:'none'},
    paint:{'circle-radius':['case', ['==', ['get','cur'], 1], 8*S, 4.5*S], 'circle-color':['get','color'], 'circle-stroke-color':'#0d1620', 'circle-stroke-width':1.2*S}});
  m.addLayer({id:'cat-trop-lbl', type:'symbol', source:'cat-trop', filter:['all', ['==', ['get','k'], 'pt'], ['==', ['get','cur'], 1]], layout:{visibility:'none',
    'text-field':['get','t'], 'text-font':['Noto Sans Bold'], 'text-size':11.5*S, 'text-offset':[0, 1.4], 'text-anchor':'top', 'text-max-width':12},
    paint:{'text-color':'#eef3f8', 'text-halo-color':'rgba(8,13,20,.95)', 'text-halo-width':2*S}});
  m.addLayer({id:'cat-label', type:'symbol', source:'cat-label', layout:{visibility:'none', 'text-field':['get','t'], 'text-font':['Noto Sans Bold'],
    'text-size':['case', ['==', ['get','k'], 'crit'], 14*S, 12.5*S], 'text-letter-spacing':.06, 'symbol-sort-key':['get','r'], 'text-padding':6*S,
    'text-max-width':14, 'text-line-height':1.15},
    paint:{'text-color':'#eef3f8', 'text-halo-color':'rgba(8,13,20,.95)', 'text-halo-width':2.2*S}});
  setCountySource();
  setRainSource();
}
function setCountySource(){
  const m = W.map; if (!m || !layersAdded || !CO.ready || !m.getSource('cat-counties')) return;
  m.getSource('cat-counties').setData({type:'FeatureCollection', features:CO.list.map(c => {
    const p = popOf(c.fips); const props = {f:c.fips}; if (p != null && c.area > 0) props.d = Math.round(p/c.area*10)/10;
    return {type:'Feature', geometry:c.geom, properties:props};
  })});
}
// Radar-estimated rainfall (NOAA MRMS, served as map tiles by the Iowa Environmental Mesonet)
let rainOn = null;
function setRainSource(){
  const m = W.map; if (!m || !layersAdded) return;
  const want = C.layers.rain && CAT.active ? C.rainH : null;
  if (want === rainOn) return;
  if (m.getLayer('cat-rain')) m.removeLayer('cat-rain');
  if (m.getSource('cat-rain')) m.removeSource('cat-rain');
  rainOn = want; if (!want) return;
  const path = `/cache/tile.py/1.0.0/q2-p${want}h/{z}/{x}/{y}.png`;
  m.addSource('cat-rain', {type:'raster', tiles:W.iemTiles(path), tileSize:256, attribution:'MRMS rainfall: NOAA via IEM'});
  m.addLayer({id:'cat-rain', type:'raster', source:'cat-rain', paint:{'raster-opacity':.62}}, m.getLayer('cat-density') ? 'cat-density' : 'mask');
  const probe = W.iemTiles(`/cache/tile.py/1.0.0/q2-p${want}h/4/4/6.png`)[0];
  fetch(probe, {mode:'cors', cache:'no-store'}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); W.srcMark('rain', true, null, Date.now()); })
    .catch(e => W.srcMark('rain', false, e)).finally(() => { if (CAT.active) renderHeader(); });
}
// faint state names, drawn under all event data so anything can cover them
const STATE_ABBR = {Alabama:'AL',Alaska:'AK',Arizona:'AZ',Arkansas:'AR',California:'CA',Colorado:'CO',Connecticut:'CT',Delaware:'DE','District of Columbia':'DC',
  Florida:'FL',Georgia:'GA',Hawaii:'HI',Idaho:'ID',Illinois:'IL',Indiana:'IN',Iowa:'IA',Kansas:'KS',Kentucky:'KY',Louisiana:'LA',Maine:'ME',Maryland:'MD',
  Massachusetts:'MA',Michigan:'MI',Minnesota:'MN',Mississippi:'MS',Missouri:'MO',Montana:'MT',Nebraska:'NE',Nevada:'NV','New Hampshire':'NH','New Jersey':'NJ',
  'New Mexico':'NM','New York':'NY','North Carolina':'NC','North Dakota':'ND',Ohio:'OH',Oklahoma:'OK',Oregon:'OR',Pennsylvania:'PA','Rhode Island':'RI',
  'South Carolina':'SC','South Dakota':'SD',Tennessee:'TN',Texas:'TX',Utah:'UT',Vermont:'VT',Virginia:'VA',Washington:'WA','West Virginia':'WV',
  Wisconsin:'WI',Wyoming:'WY','Puerto Rico':'PR'};
const SMALL_STATES = new Set(['CT','DE','DC','MD','MA','NH','NJ','RI','VT','HI','PR']);
const LABEL_AT = {FL:[-81.6,28.4], MI:[-84.7,43.4], LA:[-92.2,31.0], ID:[-114.7,44.1], MD:[-76.8,39.1], KY:[-85.3,37.5], VA:[-78.6,37.5], MA:[-71.9,42.3],
  NY:[-75.3,42.9], CA:[-119.6,37.0], TX:[-99.3,31.3], AK:[-152,64], HI:[-157.3,20.6], WV:[-80.6,38.6], NC:[-79.3,35.5], TN:[-86.3,35.85], OK:[-97.4,35.5],
  MN:[-94.4,46.0], NJ:[-74.5,40.15], DE:[-75.5,38.95], RI:[-71.5,41.65], CT:[-72.7,41.6], NH:[-71.6,43.7], VT:[-72.7,44.0], DC:[-77.0,38.9], PR:[-66.5,18.2]};
function stateLabels(){
  const feats = [];
  for (const f of (window.US_STATES && window.US_STATES.features) || []){
    const name = f.properties.name, ab = STATE_ABBR[name]; if (!ab) continue;
    let at = LABEL_AT[ab];
    if (!at){       // centroid of the largest ring
      let best = null, ba = 0;
      for (const p of polysOf(f.geometry)){ const a = ringArea(p[0]); if (a > ba){ ba = a; best = p[0]; } }
      let x = 0, y = 0; for (const c of best) { x += c[0]; y += c[1]; } at = [x/best.length, y/best.length];
    }
    feats.push({type:'Feature', geometry:{type:'Point', coordinates:at}, properties:{name:name.toUpperCase(), ab, small:SMALL_STATES.has(ab) ? 1 : 0}});
  }
  return {type:'FeatureCollection', features:feats};
}
const CAT_LAYERS = {
  statenames:['cat-state-names'],
  labels:['cat-label'], warnings:['cat-warn-fill', 'cat-warn-line', 'cat-evcounty-fill', 'cat-evcounty-line', 'cat-evcounty-wline'], forecast:['cat-fcst-fill', 'cat-fcst-line'],
  surveys:['cat-obsfp-fill', 'cat-obsfp-line', 'cat-fp-tor'], quakes:['cat-eq-dot'], counties:['cat-county-line'], states:['state-line'],
  hailswath:['cat-fp-hail'], fires:['cat-fire-fill', 'cat-fire-line'], tropical:['cat-trop-cone', 'cat-trop-coneline', 'cat-trop-track', 'cat-trop-pt', 'cat-trop-lbl', 'cat-fp-wind'],
  shake:['cat-shake-fill', 'cat-shake-line'], density:['cat-density']
};
function applyLayers(){
  const m = W.map; if (!m || !layersAdded) return;
  const vis = (id, on) => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  for (const [k, ids] of Object.entries(CAT_LAYERS)) for (const id of ids) vis(id, CAT.active && C.layers[k]);
  const repOn = CAT.active && (C.layers.dmgrep || C.layers.hail || C.layers.tornado || C.layers.wind || C.layers.flood || C.layers.winter);
  vis('cat-rep-dot', repOn); vis('cat-rep-glyph', repOn);
  const cats = ['hail', 'tornado', 'wind', 'flood', 'winter'].filter(k => C.layers[k]);
  const f = ['any', ['in', ['get','c'], ['literal', cats]]];
  if (C.layers.dmgrep) f.push(['==', ['get','dmg'], 1]);
  for (const id of ['cat-rep-dot', 'cat-rep-glyph']) if (m.getLayer(id)) m.setFilter(id, f);
  for (const id of ['pin-dot', 'pin-label']) vis(id, !CAT.active || C.layers.pins);
  vis('cat-fp-line', CAT.active && (C.layers.hailswath || C.layers.tropical));
  if (m.getLayer('cat-fp-line')) m.setFilter('cat-fp-line', ['in', ['get','kind'], ['literal', [C.layers.hailswath && 'hail', C.layers.tropical && 'hwind50', C.layers.tropical && 'hwind64'].filter(Boolean)]]);
  setRainSource();
  const o = C.opacity/.55;
  if (m.getLayer('cat-warn-fill')){ m.setPaintProperty('cat-warn-fill', 'fill-opacity', Math.min(.9, .28*o)); m.setPaintProperty('cat-evcounty-fill', 'fill-opacity', Math.min(.9, .3*o));
    m.setPaintProperty('cat-fcst-fill', 'fill-opacity', Math.min(.6, .1*o)); m.setPaintProperty('cat-obsfp-fill', 'fill-opacity', Math.min(.95, .55*o)); }
  showRadar();
}
function showRadar(){
  const m = W.map, L = W.radar; if (!m || !L) return;
  for (const f of L.frames) if (m.getLayer(f.id)) m.setPaintProperty(f.id, 'raster-opacity', 0);
  if (CAT.active && C.layers.radar){ const i = W.nowIndex(L), f = L.frames[i]; if (f && m.getLayer(f.id)) m.setPaintProperty(f.id, 'raster-opacity', .55); }
}
const repGlyph = {tornado:'T', hail:'H', wind:'W', flood:'F', snow:'S', ice:'I', freeze:'C', wildfire:'X', hurricane:'U', lightning:'L', heat:'E'};
const repCat = p => p === 'snow' || p === 'ice' || p === 'freeze' ? 'winter' : p === 'tornado' || p === 'hail' || p === 'flood' ? p : 'wind';
function renderMap(list){
  const m = W.map; if (!m || !layersAdded) return;
  const fc = a => ({type:'FeatureCollection', features:a});
  const warn = [], evc = [], fcst = [], obsfp = [], rep = [], eq = [], lbl = [];
  const sel = EVENTS.find(e => e.id === selId);
  const fcColor = c => ({SLGT:'#f9c74f', ENH:'#f8961e', MDT:'#f3722c', HIGH:'#e5383b'})[c] || '#f9c74f';
  list.forEach((e, rank) => {
    const k = e.pclass || 'na', color = PCOLOR[k];
    for (const mm of e.members){
      if (mm.src === 'alert'){
        if (mm.geom) warn.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, color, kind:mm.kind}});
        else for (const f of mm.counties){ const c = CO.byFips.get(f); if (c) evc.push({type:'Feature', geometry:c.geom, properties:{eid:e.id, color: mm.kind === 'watch' ? '#f9c74f' : color, kind:mm.kind}}); }
      } else if (mm.src === 'spc'){
        fcst.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, color:fcColor('SLGT')}});
        for (const q of mm.inner || []) fcst.push({type:'Feature', geometry:q.geom, properties:{eid:e.id, color:fcColor(q.L)}});
      }
      else if (mm.src === 'survey') obsfp.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, color:mm.ef ? W.efColor(mm.ef) : '#8C6E4E'}});
      else if (mm.src === 'lsr' || mm.src === 'river') rep.push({type:'Feature', geometry:{type:'Point', coordinates:[mm.lon, mm.lat]},
        properties:{eid:e.id, uid:mm.uid, c:mm.src === 'river' ? 'flood' : repCat(mm.peril), g:mm.src === 'river' ? 'R' : repGlyph[mm.peril] || '•', dmg:mm.damage ? 1 : 0, hl:e.id === selId ? 1 : 0}});
      else if (mm.src === 'quake') eq.push({type:'Feature', geometry:{type:'Point', coordinates:[mm.lon, mm.lat]}, properties:{eid:e.id, mag:mm.q.mag, color}});
    }
    if (e.family !== 'outlook' || e.pclass === 'high' || e.pclass === 'crit' || list.length < 25){
      const cx = (e.bbox[0] + e.bbox[2])/2, cy = (e.bbox[1] + e.bbox[3])/2;
      const short = e.family === 'quake' ? e.name.split(' — ')[1] : e.region;
      lbl.push({type:'Feature', geometry:{type:'Point', coordinates:[cx, cy]},
        properties:{eid:e.id, k, r:rank, t:`${short.toUpperCase()}\n${classInfo(k)[1].toUpperCase()}${e.score != null ? ' ' + e.score : ''}${e.demo ? ' · DEMO' : ''}`}});
    }
  });
  // Phase 2: footprints of the listed events, all current fire perimeters, tropical systems and ShakeMap intensity
  const fp = [], fires = [], trop = [], shake = [];
  const evFires = new Set();
  list.forEach(e => {
    for (const f of e.footprints || []){
      if (f.kind === 'fire') continue;
      fp.push({type:'Feature', geometry:f.geom, properties:{eid:e.id, kind:f.kind, color:f.color}});
    }
    for (const mm of e.members) if (mm.src === 'fire') evFires.add(mm.uid);
    const q = e.quake && P2.shake.get(e.quake.id);
    if (q) for (const p of q.polys) shake.push({type:'Feature', geometry:p.geom, properties:{eid:e.id, v:p.v, color:mmiColor(p.v)}});
  });
  const fireSrc = C.demo ? (DEMO_P2.fires || []) : (P2.fires ? P2.fires.list : []);
  for (const f of fireSrc){
    const p = f.properties || {}, id = 'W:' + (p.attr_UniqueFireIdentifier || p.attr_IncidentName || '');
    const ev = list.find(e => e.members.some(mm => mm.uid === id));
    fires.push({type:'Feature', geometry:f.geometry, properties:{eid:ev ? ev.id : '', ev:ev ? 1 : 0}});
  }
  const catColor = s => s.cat >= 3 ? '#e03131' : s.cat >= 1 ? '#f76707' : s.kt >= 34 ? '#fcc419' : '#74c0fc';
  for (const s of C.demo ? (DEMO_P2.storms || []) : stormsFrom(P2.nhc)){
    const ev = list.find(e => e.storm && e.storm.key === s.key), eid = ev ? ev.id : '';
    if (s.coneGeom) trop.push({type:'Feature', geometry:s.coneGeom, properties:{k:'cone', eid}});
    for (const f of s.trk) trop.push({type:'Feature', geometry:f.geometry, properties:{k:'track', eid}});
    s.pts.forEach((f, i) => { const p = f.properties || {}; trop.push({type:'Feature', geometry:f.geometry, properties:{k:'pt', eid, cur:i === 0 ? 1 : 0,
      color:catColor({cat:+p.ssnum || 0, kt:+p.maxwind || 0}), t:i === 0 ? `${s.kind.toUpperCase()} ${s.name.toUpperCase()}${s.kt ? '\n' + Math.round(s.kt*1.15078/5)*5 + ' MPH' : ''}${s.demo ? ' · DEMO' : ''}` : ''}}); });
  }
  m.getSource('cat-fp').setData(fc(fp)); m.getSource('cat-fires').setData(fc(fires)); m.getSource('cat-trop').setData(fc(trop)); m.getSource('cat-shake').setData(fc(shake));
  m.getSource('cat-warn').setData(fc(warn)); m.getSource('cat-evcounty').setData(fc(evc)); m.getSource('cat-fcst').setData(fc(fcst));
  m.getSource('cat-obsfp').setData(fc(obsfp)); m.getSource('cat-rep').setData(fc(rep)); m.getSource('cat-eq').setData(fc(eq)); m.getSource('cat-label').setData(fc(lbl));
  const selF = [];
  if (sel) for (const mm of sel.members){
    if (mm.geom) selF.push({type:'Feature', geometry:mm.geom, properties:{}});
    else if (mm.counties && mm.src === 'alert') for (const f of mm.counties){ const c = CO.byFips.get(f); if (c) selF.push({type:'Feature', geometry:c.geom, properties:{}}); }
  }
  m.getSource('cat-sel').setData(fc(selF));
  renderLegend();
}
function renderLegend(){
  const L = $('#kLegend'); if (!L) return;
  const it = (sw, t) => `<span class="it">${sw}<span>${t}</span></span>`;
  L.innerHTML = `<span class="hd" role="button" tabindex="0">Legend <span>▾</span></span>` +
    it('<span class="lg-dot"></span>', 'Public storm reports') + it('<span class="lg-dot" style="border-color:#0d1620"></span>', 'Report without damage') +
    it(`<span class="lg-sw" style="background:${PCOLOR.crit}"></span>`, '◆ Critical') + it(`<span class="lg-sw" style="background:${PCOLOR.high}"></span>`, '▲ High') +
    it(`<span class="lg-sw" style="background:${PCOLOR.elev}"></span>`, '● Elevated') + it(`<span class="lg-sw" style="background:${PCOLOR.mon}"></span>`, '○ Monitor') +
    it('<span class="lg-ln"></span>', 'Observed / surveyed footprint') + it('<span class="lg-ln dot"></span>', 'Official warning area') +
    it('<span class="lg-ln dash" style="border-color:#f9c74f"></span>', 'Forecast / developing threat') + it('<span class="lg-dot" style="background:#9fd8ff;border-color:#fff"></span>', 'Selected event reports') +
    (C.layers.hailswath ? it(`<span class="lg-sw" style="background:${hailColor(1)}"></span><span class="lg-sw" style="background:${hailColor(2)}"></span><span class="lg-sw" style="background:${hailColor(3)}"></span>`, 'Est. hail swath 1″ · 1.75″ · 2.5″+') : '') +
    (C.layers.tropical ? it('<span class="lg-sw" style="background:#f59f00"></span><span class="lg-sw" style="background:#e03131"></span>', 'Wind swath 50 kt · 64 kt') + it('<span class="lg-ln dash" style="border-color:#e9eef3"></span>', 'Hurricane forecast cone') : '') +
    (C.layers.fires ? it('<span class="lg-sw" style="background:#ff6b35"></span>', 'Wildfire perimeter') : '') +
    (C.layers.shake ? it(`<span class="lg-sw" style="background:${mmiColor(5)}"></span><span class="lg-sw" style="background:${mmiColor(6)}"></span><span class="lg-sw" style="background:${mmiColor(7)}"></span>`, 'Shaking V · VI · VII+') : '') +
    (C.layers.rain ? it('<span class="lg-sw" style="background:linear-gradient(90deg,#7fcdff,#1e6eff,#ffd43b,#ff6b6b)"></span>', `Rainfall, last ${C.rainH} h (radar estimate)`) : '') +
    (C.layers.density ? it('<span class="lg-sw" style="background:linear-gradient(90deg,#14232f,#3b8bc2,#cde9ff)"></span>', 'People per mi² (county)') : '');
}
function renderLayers(){
  const P = $('#kLayers'); P.hidden = !layersOpen; $('#kLayersBtn').setAttribute('aria-expanded', String(layersOpen));
  $('#kLayersBtn').classList.toggle('on', layersOpen);
  if (!layersOpen) return;
  const cb = (k, t) => `<label><input type="checkbox" data-l="${k}" ${C.layers[k] ? 'checked' : ''}> ${t}</label>`;
  const pend = (t, why) => `<div class="pend"><span>${t}</span><em>${why}</em></div>`;
  const rainSel = `<label class="sub">Rainfall period <select id="kRainH">${[24, 48, 72].map(hh => `<option value="${hh}" ${C.rainH === hh ? 'selected' : ''}>${hh} hours</option>`).join('')}</select></label>`;
  P.innerHTML = `<h4>Events</h4>${cb('labels', 'Active catastrophe events (labels)')}${cb('warnings', 'Weather watches & warnings')}${cb('forecast', 'Forecast threats (SPC outlook)')}
    <h4>Footprints</h4>${cb('hailswath', 'Estimated hail swaths (from reports)')}${cb('surveys', 'Surveyed tornado / damage paths')}${cb('tropical', 'Hurricanes: cone, track & wind swath')}
    ${cb('fires', 'Wildfire perimeters')}${cb('shake', 'Earthquake shaking (ShakeMap)')}
    <h4>Public reports</h4>${cb('dmgrep', 'Reported storm damage')}${cb('hail', 'Hail reports')}${cb('tornado', 'Tornado reports')}${cb('wind', 'Wind reports')}${cb('flood', 'Flash flooding & river gauges')}${cb('winter', 'Winter storms / freeze reports')}
    <h4>Other hazards & context</h4>${cb('quakes', 'Earthquakes')}${cb('rain', 'Rainfall (radar estimate)')}${C.layers.rain ? rainSel : ''}${cb('density', 'Population density (Census)')}
    ${cb('statenames', 'State names')}${cb('radar', 'Weather radar (latest)')}${cb('counties', 'County boundaries')}${cb('states', 'State boundaries')}${cb('pins', 'My pins (private to this device)')}
    <h4>Overlay opacity</h4><input type="range" min="0.15" max="1" step="0.05" value="${C.opacity}" id="kOpacity" aria-label="Overlay opacity">
    <h4>Not available yet</h4>${pend('Radar hail swaths (MRMS MESH)', 'Needs approved data pipeline')}${pend('Storm surge inundation', 'Later phase')}
    ${pend('Public building footprints', 'Phase 4')}${pend('Power outages', 'Needs licensed feed')}`;
  $$('[data-l]', P).forEach(x => x.addEventListener('change', () => { C.layers[x.dataset.l] = x.checked; saveC(); applyLayers(); renderLegend(); if (x.dataset.l === 'rain') renderLayers(); }));
  const rh = $('#kRainH'); if (rh) rh.addEventListener('change', () => { C.rainH = +rh.value; saveC(); applyLayers(); renderLegend(); });
  $('#kOpacity').addEventListener('input', e => { C.opacity = +e.target.value; saveC(); applyLayers(); });
}

// ---------------------------------------------------------------- selection & detail
function select(id, fromList){
  selId = id; detailOpen = true;
  $('#kDetail').hidden = false; $('#kZoomEv').hidden = false;
  render();
  if (fromList) zoomToEvent(id);
  $('#kDBody').scrollTop = 0;
}
function closeDetail(){ detailOpen = false; selId = null; $('#kDetail').hidden = true; $('#kZoomEv').hidden = true; render(); }
function zoomToEvent(id){
  const e = EVENTS.find(x => x.id === id), m = W.map; if (!e || !m) return;
  const b = e.bbox, pad = Math.max(0.15, (b[2] - b[0])*.15);
  m.fitBounds([[b[0] - pad, b[1] - pad], [b[2] + pad, b[3] + pad]], {padding:40, maxZoom:9, duration:1200});
}
function renderDetail(){
  const e = EVENTS.find(x => x.id === selId), B = $('#kDBody');
  if (!e){ B.innerHTML = '<p class="k-empty">This event is no longer in the current view or period.</p>'; return; }
  const [k, label, glyph] = e.pclass ? classInfo(e.pclass) : ['na', 'Unscored', '◌'];
  const st = STAGES[e.historical ? 6 : e.stage];
  const row = (a, b) => `<dt>${a}</dt><dd>${b}</dd>`;
  const S = e.sev;
  const sevRows = Object.values(S).filter(v => v && typeof v === 'object' && v.label).map(v =>
    row(esc(v.label), v.v == null ? `<span class="k-note">Unavailable</span>${tagEv(v.ev)}` : `${esc(String(v.v))}${v.unit ? ' ' + esc(v.unit) : ''}${tagEv(v.ev)}`)).join('');
  const flags = [S.emergency && (S.emergency === 'tornado' ? 'Tornado emergency' : 'Flash flood emergency'), S.torThreat && 'Tornado damage threat: ' + S.torThreat.toLowerCase(),
    S.tstmThreat && 'Thunderstorm damage threat: ' + S.tstmThreat.toLowerCase(), S.ffThreat && 'Flash flood damage threat: ' + S.ffThreat.toLowerCase(),
    S.torObserved && 'Tornado observed (per warning)'].filter(Boolean);
  const cos = [...e.counties.values()].sort((a, b) => (b.area || 0) - (a.area || 0));
  const coRows = cos.slice(0, 60).map(x => {
    const p = popOf(x.c.fips), pct = x.area != null ? Math.min(100, x.area/x.c.area*100) : null;
    return `<tr><td>${esc(x.c.name)}</td><td>${esc(x.c.st)}</td><td>${x.c.fips}</td><td class="n">${x.area != null ? fmtN(Math.min(x.area, x.c.area)) : '—'}</td>
      <td class="n">${pct != null ? (pct < 1 ? '<1' : Math.round(pct)) + '%' : '—'}</td><td class="n">${p != null ? fmtN(p) : '—'}</td></tr>`;
  }).join('');
  const cities = citiesIn(e);
  const W0 = C.weights;
  const fac = [['sev', 'Physical severity', W0.sev], ['pop', 'Population & density', W0.pop], ['ext', 'Geographic extent', W0.ext], ['dmg', 'Damage evidence', W0.dmg], ['esc', 'Escalation potential', W0.esc]]
    .map(([kk, n, w]) => `<tr><td>${n}</td><td class="n">${w}%</td><td class="n">${e.factors[kk] == null ? '<span class="k-note">missing</span>' : Math.round(e.factors[kk]*100)}</td><td class="k-note">${esc(e.why[kk] || '')}</td></tr>`).join('');
  const reps = e.reports.slice().sort((a, b) => b.t1 - a.t1).slice(0, 25).map(m => `<div class="k-rep"><b>${esc(m.r.type)}${m.r.mag != null ? ' · ' + esc(m.r.mag) + ' ' + esc(String(m.r.unit).toLowerCase()) : ''}${m.damage ? ' · <span style="color:var(--m-teal)">describes damage</span>' : ''}</b>
    <span class="k-note">${esc(m.r.city)}${m.r.state ? ', ' + esc(m.r.state) : ''} · ${esc(when(m.t1))} · ${esc(m.r.source || '')} · ${evidenceOf(m.r)}</span>${m.r.remark ? `<div>${esc(W.clip(m.r.remark, 300))}</div>` : ''}</div>`).join('');
  const warns = e.alerts.concat(e.related).sort((a, b) => b.a.sent - a.a.sent).slice(0, 20).map(m => `<li>${esc(m.a.event)} — ${esc(m.a.sender)} · issued ${esc(when(m.a.sent))} · ${m.active ? 'in effect until ' + esc(when(m.a.expires)) : 'expired ' + esc(when(m.a.expires))}${m.a.url ? ` · <a href="${esc(m.a.url)}" target="_blank" rel="noopener">source</a>` : ''}</li>`).join('');
  const surv = e.surveys.map(m => { const p = m.f.properties || {}; return `<li>${esc(m.ef || p.efscale || 'Damage')} path · ${p.length ? (+p.length).toFixed(1) + ' mi long' : ''}${p.width ? ' · ' + Math.round(p.width) + ' yd wide' : ''}${+p.injuries ? ' · ' + p.injuries + ' injured' : ''}${+p.fatalities ? ' · ' + p.fatalities + ' killed' : ''} · ${esc(when(m.t0))}${p.comments ? '<br><span class="k-note">' + esc(W.clip(p.comments, 260)) + '</span>' : ''}</li>`; }).join('');
  const limits = [
    'Public information only. Geographic intersection with an event does not mean property was damaged.',
    'Storm reports are preliminary, may contain errors or duplicates, and are not complete.',
    e.alerts.length ? 'Warning areas show where hazards were expected, not where damage occurred.' : null,
    e.impactArea == null && e.family !== 'outlook' ? 'No estimated or surveyed footprint for this event yet, so the impact area is N/A (warning areas are not used as impact).' : null,
    e.footprints.some(f => f.kind === 'hail') ? 'The hail swath is estimated from public hail reports (corridors between nearby reports, widened with hail size). It is not radar-derived and will miss hail where no one reported it.' : null,
    e.storm ? 'Wind swaths are NHC estimates of where tropical-storm and hurricane-force winds occurred, clipped to U.S. land. The forecast cone is not an impact area.' : null,
    e.fires && e.fires.length ? 'Fire perimeters are the latest mapped perimeters from NIFC and may lag behind the actual fire.' : null,
    e.footprints.some(f => f.kind === 'shake') ? 'The strong-shaking area is the USGS ShakeMap estimate of intensity VI or higher (damage possible), clipped to U.S. land.' : null,
    e.population != null ? 'Population is Census ACS county totals, scaled by the share of each county inside polygon footprints (approximate).' : 'Population unavailable for this event.',
    e.family === 'freeze' ? 'Freeze duration requires hourly temperature history (planned); minimum temperature is the current station reading.' : null,
    e.family === 'quake' && !e.footprints.some(f => f.kind === 'shake') ? 'No strong-shaking (VI+) area from ShakeMap, so counties are those around the epicenter only.' : null,
    !(W.dmg.ok && W.dmg.ok.lsr) && !e.demo ? 'Storm report feed currently unavailable; damage evidence could not be assessed.' : null
  ].filter(Boolean);
  const srcLinks = [
    e.alerts.length && '<a href="https://www.weather.gov/" target="_blank" rel="noopener">National Weather Service</a>',
    e.reports.length && '<a href="https://mesonet.agron.iastate.edu/lsr/" target="_blank" rel="noopener">NWS Local Storm Reports (IEM)</a>',
    e.surveys.length && '<a href="https://apps.dat.noaa.gov/StormDamage/DamageViewer/" target="_blank" rel="noopener">NWS Damage Assessment Toolkit</a>',
    e.rivers.length && '<a href="https://water.noaa.gov/" target="_blank" rel="noopener">National Water Prediction Service</a>',
    e.quake && `<a href="${esc(e.quake.url || 'https://earthquake.usgs.gov/')}" target="_blank" rel="noopener">USGS event page</a>`,
    e.fcst.length && '<a href="https://www.spc.noaa.gov/products/outlook/" target="_blank" rel="noopener">SPC convective outlooks</a>',
    e.storm && '<a href="https://www.nhc.noaa.gov/" target="_blank" rel="noopener">National Hurricane Center</a>',
    e.fires && e.fires.length && '<a href="https://data-nifc.opendata.arcgis.com/" target="_blank" rel="noopener">NIFC wildfire perimeters</a>',
    e.rivfc && e.rivfc.length && '<a href="https://water.noaa.gov/" target="_blank" rel="noopener">NWS river forecasts</a>'
  ].filter(Boolean);
  const ts = SOURCES.filter(([kk]) => W.SRC[kk] && W.SRC[kk].lastSuccess).map(([kk, n]) => `${esc(n)}: ${esc(when(W.SRC[kk].lastSuccess))}`).join(' · ');
  const ops = [...new Set(e.damageChars.flatMap(p => DAMAGE[p].ops))];
  B.innerHTML = `
    ${e.demo ? '<div class="k-demo" style="margin-top:.6em">DEMONSTRATION EVENT — simulated, not live data</div>' : ''}
    <h2>${esc(e.name)}</h2>
    <div class="pc-${k}" style="display:flex;gap:.6em;align-items:center;flex-wrap:wrap;margin:.3em 0 .2em">
      <span class="k-badge">${glyph} ${label}${e.score != null ? ' — ' + e.score + '/100' : ''}</span>
      <span class="k-tag">${st[1]} ${esc(st[0])}</span><span class="k-tag">${esc(e.status)}</span><span class="k-tag">Confidence: ${esc(e.confidence)}</span>
    </div>
    <h3>Event identification</h3>
    <dl class="k-kv">${row('Reference', `<b>${esc(e.id)}</b> <span class="k-note">(Weather Wall reference, not an industry catastrophe number)</span>`)}
      ${row('Type', esc(e.type))}${row('Perils', esc([...e.perils].map(p => DAMAGE[p] ? DAMAGE[p].label : p).join(', ')))}
      ${row('Started', esc(when(e.t0)))}${row('Last update', esc(when(e.upd)) + ' (' + esc(ago(e.upd)) + ')')}${row('Status', esc(e.status))}</dl>
    <h3>Severity</h3>
    <dl class="k-kv">${sevRows || row('Measurements', '<span class="k-note">None available yet</span>')}</dl>
    ${flags.length ? `<p>${flags.map(x => `<span class="k-tag up">${esc(x)}</span>`).join(' ')}</p>` : ''}
    <h3>Potential damage characteristics</h3>
    <ul class="k-list2">${e.damageChars.map(p => `<li><b>${esc(DAMAGE[p].label)}:</b> potential ${esc(DAMAGE[p].dmg.join(', ').toLowerCase())}</li>`).join('')}</ul>
    ${ops.length ? `<p class="k-note">Possible operational impact: ${esc(ops.join(', ').toLowerCase())}.</p>` : ''}
    <p class="k-note">Typical damage for these perils — not verified damage unless a public report below describes it.</p>
    <h3>Recommended action</h3>
    <div class="k-reco">${recommend(e).map(esc).join('<br>')}<div class="k-note" style="margin-top:.4em">Public monitoring guidance only. Does not determine coverage, insured losses or claim eligibility.</div></div>
    <h3>Geographic impact</h3>
    <dl class="k-kv">${row('States', esc(e.states.join(', ') || '—'))}${row('Counties of concern', e.counties.size + (CO.ready ? '' : ' (boundaries loading)'))}
      ${row('Estimated impact area', e.impactArea != null ? fmtMi(e.impactArea) + ' mi² ' + tagEv(e.footprints.some(f => f.est) ? (e.footprints.every(f => f.est) ? 'Estimated' : 'Estimated + surveyed') : 'Surveyed / mapped') : 'N/A')}
      ${e.warnedArea != null ? row('Warning polygon area', fmtN(e.warnedArea) + ' mi² <span class="k-ev-tag">Official warning — not impact</span>') : ''}
      ${e.countyAlertArea != null ? row('County-based alert area', fmtN(e.countyAlertArea) + ' mi² <span class="k-ev-tag">Whole counties</span>') : ''}
      ${e.forecastArea != null ? row('Forecast threat area', fmtN(e.forecastArea) + ' mi² <span class="k-ev-tag">Forecast</span>') : ''}
      ${row('Population in impact area', e.fpPop != null ? fmtN(e.fpPop) + tagEv('Census ACS 2023 · approx.') : '<span class="k-note">' + (e.footprints.length ? 'Unavailable' : 'No footprint') + '</span>')}
      ${row('Housing units in impact area', e.fpHu != null ? fmtN(e.fpHu) + tagEv('Census ACS 2023 · approx.') : '<span class="k-note">—</span>')}
      ${row('Population in event area', e.population != null ? fmtN(e.population) + tagEv('All counties of concern, scaled') : '<span class="k-note">Unavailable</span>')}
      ${row('Housing units in event area', e.housing != null ? fmtN(e.housing) + tagEv('Census ACS 2023 · approx.') : '<span class="k-note">—</span>')}
      ${row('Population density', e.density != null ? fmtN(e.density) + ' people / mi²' : '<span class="k-note">—</span>')}
      ${row('Public building counts', '<span class="k-note">Not yet available (Phase 4)</span>')}
      ${row('Cities & communities', cities.length ? esc(cities.slice(0, 18).join(', ')) + (cities.length > 18 ? ` and ${cities.length - 18} more` : '') : '<span class="k-note">None identified in map data</span>')}</dl>
    ${fpTable(e)}
    ${coRows ? `<div style="overflow:auto"><table class="k-tbl"><thead><tr><th>County</th><th>State</th><th>FIPS</th><th class="n">Area mi²</th><th class="n">% of county</th><th class="n">Population</th></tr></thead><tbody>${coRows}</tbody></table></div>
      ${cos.length > 60 ? `<p class="k-note">Showing 60 of ${cos.length} counties.</p>` : ''}` : ''}
    <h3>Priority index</h3>
    <table class="k-tbl"><thead><tr><th>Factor</th><th class="n">Weight</th><th class="n">Score</th><th>Basis</th></tr></thead><tbody>${fac}</tbody></table>
    <p class="k-note">${e.score == null ? 'Score withheld: physical severity unknown or too many factors missing.' : `Score ${e.score}/100 uses the factors available (${e.missing.length ? 'missing: ' + e.missing.join(', ') : 'all factors available'}).`}
      Priority reflects public catastrophe monitoring, not predicted insured losses.</p>
    ${e.overrides.length ? `<p class="k-note"><b>Override applied:</b> ${e.overrides.map(esc).join('; ')}</p>` : ''}
    <h3>Supporting evidence</h3>
    ${warns ? `<p><b>Related warnings & watches (${e.alerts.length + e.related.length})</b></p><ul class="k-list2">${warns}</ul>` : ''}
    ${e.related.length ? '<p class="k-note">Nearby watches are listed for context only; they do not enlarge this event\'s counties or footprint.</p>' : ''}
    ${surv ? `<p><b>Official damage surveys</b></p><ul class="k-list2">${surv}</ul>` : ''}
    ${e.rivers.length ? `<p><b>River gauges in flood</b></p><ul class="k-list2">${e.rivers.map(m => `<li>${esc(m.f.properties.location)} — ${esc(m.river)} flooding (${esc(m.f.properties.observed)} ${esc(m.f.properties.units || '')})</li>`).join('')}</ul>` : ''}
    ${e.storm ? `<p><b>Tropical cyclone (NHC advisory ${esc(e.storm.adv)})</b></p><ul class="k-list2"><li>${esc(e.storm.kind)} ${esc(e.storm.name)}${e.storm.kt ? ' · ' + Math.round(e.storm.kt*1.15078/5)*5 + ' mph sustained' : ''}${e.storm.mslp && e.storm.mslp < 1100 ? ' · ' + e.storm.mslp + ' mb' : ''} · center ${e.storm.lat.toFixed(1)}°N ${Math.abs(e.storm.lon).toFixed(1)}°W${e.storm.advDate ? ' · ' + esc(e.storm.advDate) : ''}</li>
      <li class="k-note">The forecast cone shows where the center may track; impacts extend well beyond it. Wind swaths show where 50-kt and 64-kt winds have already occurred.</li></ul>` : ''}
    ${e.fires && e.fires.length ? `<p><b>Wildfire perimeters (NIFC)</b></p><ul class="k-list2">${e.fires.map(m => `<li>${esc(m.fire.name)} · ${fmtN(m.fire.acres)} acres${m.fire.contained != null ? ' · ' + m.fire.contained + '% contained' : ''}${m.fire.county ? ' · ' + esc(m.fire.county) + ' County' : ''}${m.fire.state ? ', ' + esc(m.fire.state) : ''} · discovered ${esc(when(m.fire.discovered))} · perimeter updated ${esc(when(m.fire.updated))}</li>`).join('')}</ul>` : ''}
    ${e.rivfc && e.rivfc.length ? `<p><b>River gauges forecast to flood</b></p><ul class="k-list2">${e.rivfc.map(m => { const p = m.f.properties; return `<li>${esc(p.location)}${p.waterbody ? ' (' + esc(p.waterbody) + ')' : ''} — forecast ${esc(m.river)} flooding${p.forecast != null ? ', crest ' + esc(p.forecast) + ' ' + esc(p.units || '') : ''}${p.flood != null ? ' · flood stage ' + esc(p.flood) : ''}</li>`; }).join('')}</ul>` : ''}
    ${e.quake ? `<p><b>Earthquake</b></p><ul class="k-list2"><li>M${e.quake.mag.toFixed(1)} ${esc(e.quake.place)} · ${esc(when(e.quake.time))} · ${Math.round(e.quake.depth || 0)} km deep${e.quake.felt ? ' · ' + fmtN(e.quake.felt) + ' felt reports' : ''}</li></ul>` : ''}
    ${reps ? `<p><b>Public storm reports (${e.reports.length}, ${e.damageReports.length} describing damage)</b></p>${reps}` : '<p class="k-note">No public storm reports linked to this event yet.</p>'}
    <h3>Sources & timestamps</h3>
    <p>${srcLinks.join(' · ') || '<span class="k-note">—</span>'}</p><p class="k-note">${ts}</p>
    <h3>Confidence & limitations</h3>
    <p><b>Confidence: ${esc(e.confidence)}.</b> <span class="k-note">Based on how many priority factors are known and whether the event has been observed, reported or surveyed. Separate from the priority score.</span></p>
    <ul class="k-list2 k-note">${limits.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Export for Exposure Analysis</h3>
    <p class="k-note">Public event data only: counties, footprints and measurements. No pins, notes or insured information are ever included.</p>
    <div class="k-exp"><button data-x="ev-co">Counties (CSV)</button><button data-x="ev-geo">Footprints & reports (GeoJSON)</button></div>`;
  $$('[data-x]', B).forEach(b => b.addEventListener('click', () => doExport(b.dataset.x, e)));
}
// ---------------------------------------------------------------- Phase 2: footprint table and exports
function fpTable(e){
  const list = (e.footprints || []).filter(f => f.areaMi > 0 || f.counties.size);
  if (!list.length) return '';
  const rows = list.map(f => `<tr><td><span class="lg-sw" style="background:${esc(f.color)}"></span> ${esc(f.label)}</td><td>${tagEv(f.basis)}</td>
    <td class="n">${fmtMi(f.areaMi)}</td><td class="n">${f.counties.size}</td><td class="n">${f.pop != null ? fmtN(f.pop) : '—'}</td><td class="n">${f.hu != null ? fmtN(f.hu) : '—'}</td></tr>`).join('');
  return `<p><b>Footprint analysis</b> <span class="k-note">— U.S. land only; population and housing units are Census county totals scaled by the share of each county inside the footprint.</span></p>
    <div style="overflow:auto"><table class="k-tbl"><thead><tr><th>Footprint</th><th>Basis</th><th class="n">Area mi²</th><th class="n">Counties</th><th class="n">Population</th><th class="n">Housing units</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
// CSV cells: text that a spreadsheet could run as a formula (= + - @ tab CR) is prefixed with an apostrophe
const csvCell = v => {
  if (v == null) return '';
  if (typeof v === 'number') return isFinite(v) ? String(Math.round(v*1000)/1000) : '';
  let t = String(v).replace(/[\r\n]+/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",;]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
const toCSV = (head, rows) => '﻿' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const iso = t => t ? new Date(t).toISOString() : '';
const sevSummary = e => Object.values(e.sev).filter(v => v && typeof v === 'object' && v.label && v.v != null)
  .map(v => `${v.label}: ${v.v}${v.unit ? ' ' + v.unit : ''} (${v.ev})`).join('; ');
const NOTICE = 'Public information only (NWS, NOAA, USGS, NIFC, U.S. Census). Geographic intersection does not mean property was damaged. ' +
  'Not an insured-loss estimate and not a coverage or claim determination.';
function download(name, text, type){
  if (W.IN_APP){
    openModal('Export', `<p>Files can't be saved from the board app. Open <b>nicolaro.com/weather/cat/</b> on a computer, iPad or iPhone, select the same event and export there.</p>`);
    return;
  }
  const blob = new Blob([text], {type}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  infoToast('Saved ' + name);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const tagName = () => (C.demo ? 'DEMO-' : '') + stamp();
function eventFeatures(e){
  const F2 = [], base = {event_id:e.id, event_name:e.name, demonstration:!!e.demo};
  const cx = (e.bbox[0] + e.bbox[2])/2, cy = (e.bbox[1] + e.bbox[3])/2;
  F2.push({type:'Feature', geometry:{type:'Point', coordinates:[cx, cy]}, properties:Object.assign({feature:'event summary', type:e.type, priority:classInfo(e.pclass || 'na')[1],
    score:e.score, confidence:e.confidence, status:e.status, states:e.states.join(' '), counties:e.counties.size, impact_area_mi2:e.impactArea, population_impact_area:e.fpPop,
    housing_units_impact_area:e.fpHu, measurements:sevSummary(e), started:iso(e.t0), updated:iso(e.upd)}, base)});
  for (const f of e.footprints) F2.push({type:'Feature', geometry:f.geom, properties:Object.assign({feature:'footprint', footprint:f.label, basis:f.basis,
    area_mi2:Math.round(f.areaMi*10)/10, counties:f.counties.size, population_est:f.pop != null ? Math.round(f.pop) : null, housing_units_est:f.hu != null ? Math.round(f.hu) : null}, base)});
  for (const m of e.alerts) if (m.geom) F2.push({type:'Feature', geometry:m.geom, properties:Object.assign({feature:'official warning area (not impact)', product:m.a.event,
    issued:iso(m.a.sent), expires:iso(m.a.expires)}, base)});
  for (const m of e.reports) F2.push({type:'Feature', geometry:{type:'Point', coordinates:[m.lon, m.lat]}, properties:Object.assign({feature:'public storm report',
    report_type:m.r.type, magnitude:m.r.mag, unit:m.r.unit, describes_damage:!!m.damage, city:m.r.city, state:m.r.state, time:iso(m.t1), remark:W.clip(m.r.remark, 400)}, base)});
  for (const m of e.surveys) F2.push({type:'Feature', geometry:m.geom, properties:Object.assign({feature:'NWS damage survey', rating:m.ef || '', date:iso(m.t0)}, base)});
  for (const m of e.fires || []) F2.push({type:'Feature', geometry:{type:'Point', coordinates:[(m.bbox[0] + m.bbox[2])/2, (m.bbox[1] + m.bbox[3])/2]},
    properties:Object.assign({feature:'wildfire incident', fire:m.fire.name, acres:m.fire.acres, contained_pct:m.fire.contained}, base)});
  return F2;
}
function doExport(kind, e){
  const list = filtered();
  if (kind === 'ev-co' && e){
    const rows = [...e.counties.values()].sort((a, b) => a.c.st.localeCompare(b.c.st) || a.c.name.localeCompare(b.c.name)).map(x => {
      const share = x.area != null ? clamp(x.area/x.c.area) : null, p = popOf(x.c.fips), h = huOf(x.c.fips), fpc = e.fpCounties && e.fpCounties.get(x.c.fips);
      return [e.id, e.name, x.c.fips, x.c.name, x.c.st, Math.round(x.c.area*10)/10, x.area != null ? Math.round(Math.min(x.area, x.c.area)*10)/10 : null,
        share != null ? Math.round(share*1000)/10 : null, p, p != null && share != null ? Math.round(p*share) : null, h, h != null && share != null ? Math.round(h*share) : null,
        fpc ? Math.round(Math.min(fpc.area, fpc.c.area)*10)/10 : null, fpc && fpc.max != null ? W.ROMAN[W.mmiK(fpc.max) - 1] : null, x.basis, e.demo ? 'yes' : 'no'];
    });
    download(`cat-event-${e.id}-counties-${stamp()}.csv`, toCSV(['event_id', 'event_name', 'county_fips', 'county', 'state', 'county_area_mi2', 'intersect_area_mi2', 'pct_of_county',
      'county_population', 'population_in_area_est', 'county_housing_units', 'housing_units_in_area_est', 'impact_footprint_area_mi2', 'max_shaking', 'basis', 'demonstration'], rows), 'text/csv');
  } else if (kind === 'ev-geo' && e){
    download(`cat-event-${e.id}-${stamp()}.geojson`, JSON.stringify({type:'FeatureCollection', name:e.name, generated:new Date().toISOString(), notice:NOTICE,
      features:eventFeatures(e)}), 'application/geo+json');
  } else if (kind === 'events-csv'){
    const rows = list.map(e => [e.id, e.name, e.type, FAMILY[e.family] ? FAMILY[e.family].label : e.family, classInfo(e.pclass || 'na')[1], e.score, e.confidence, e.status,
      STAGES[e.historical ? 6 : e.stage][0], iso(e.t0), iso(e.upd), e.region, e.states.join(' '), e.counties.size, [...e.counties.keys()].join(' '),
      e.impactArea != null ? Math.round(e.impactArea*10)/10 : null, e.warnedArea != null ? Math.round(e.warnedArea) : null,
      e.population != null ? Math.round(e.population) : null, e.fpPop != null ? Math.round(e.fpPop) : null, e.fpHu != null ? Math.round(e.fpHu) : null,
      e.reports.length, e.damageReports.length, sevSummary(e), recommend(e).join(' '), e.demo ? 'yes' : 'no']);
    download(`cat-events-${tagName()}.csv`, toCSV(['event_id', 'event_name', 'type', 'family', 'priority', 'score', 'confidence', 'status', 'lifecycle', 'started_utc', 'updated_utc',
      'region', 'states', 'counties', 'county_fips', 'impact_area_mi2', 'warning_area_mi2', 'population_event_area', 'population_impact_area', 'housing_units_impact_area',
      'storm_reports', 'damage_reports', 'measurements', 'recommended_action', 'demonstration'], rows), 'text/csv');
  } else if (kind === 'events-geo'){
    download(`cat-events-${tagName()}.geojson`, JSON.stringify({type:'FeatureCollection', name:'CAT Assessment Wall events', generated:new Date().toISOString(), notice:NOTICE,
      filters:activeFilters().join(', ') || 'none', period_hours:C.period, features:list.flatMap(eventFeatures)}), 'application/geo+json');
  } else if (kind === 'counties-csv'){
    const M = metrics(list);
    const rows = [...M.countyMap.values()].sort((a, b) => a.c.st.localeCompare(b.c.st) || a.c.name.localeCompare(b.c.name)).map(x => {
      const top = x.evs.slice().sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
      return [x.c.fips, x.c.name, x.c.st, popOf(x.c.fips), huOf(x.c.fips), x.evs.length, x.evs.map(e => e.id).join(' '), top.name, classInfo(top.pclass || 'na')[1], top.score];
    });
    download(`cat-counties-of-concern-${tagName()}.csv`, toCSV(['county_fips', 'county', 'state', 'county_population', 'county_housing_units', 'events', 'event_ids',
      'highest_priority_event', 'highest_priority', 'highest_score'], rows), 'text/csv');
  }
}
function openExport(){
  const n = filtered().length;
  openModal('Export', `<p class="k-note">Exports the ${n} event${n === 1 ? '' : 's'} currently listed (${esc(periodLabel(C.period).toLowerCase())}${activeFilters().length ? ', filtered: ' + esc(activeFilters().join(', ')) : ''}).
    Public data only. Text that a spreadsheet could treat as a formula is neutralized. ${C.demo ? '<b>Demonstration mode: files are marked DEMO.</b>' : ''}</p>
    <div class="k-exp"><button data-x="events-csv">Events (CSV)</button><button data-x="counties-csv">Counties of concern (CSV)</button><button data-x="events-geo">Events & footprints (GeoJSON)</button></div>
    <p class="k-note">To export one event's counties for exposure analysis, open the event and use the buttons at the bottom of its detail panel.</p>`);
  $$('#kMBody [data-x]').forEach(b => b.addEventListener('click', () => doExport(b.dataset.x)));
}

function citiesIn(e){
  const out = new Set();
  if (!CO.ready) return [];
  for (const [n, lat, lon] of W.CITIES){ const c = countyAt(lon, lat); if (c && e.counties.has(c.fips)) out.add(n); }
  try {
    const feats = W.map.querySourceFeatures('omt', {sourceLayer:'place', filter:['in', ['get','class'], ['literal', ['city', 'town']]]});
    for (const f of feats){
      const [lon, lat] = f.geometry.coordinates;
      if (lon < e.bbox[0] || lon > e.bbox[2] || lat < e.bbox[1] || lat > e.bbox[3]) continue;
      const c = countyAt(lon, lat); const nm = f.properties['name:en'] || f.properties.name;
      if (c && nm && e.counties.has(c.fips)) out.add(nm);
    }
  } catch (err) {}
  return [...out].sort();
}

// ---------------------------------------------------------------- map clicks
function onMapClick(ev){
  lastInteract = Date.now();
  const m = W.map, p = ev.point, pad = 10*W.S;
  const box = [[p.x - pad, p.y - pad], [p.x + pad, p.y + pad]];
  const layers = ['cat-rep-dot', 'cat-eq-dot', 'cat-trop-pt', 'cat-label', 'cat-obsfp-line', 'cat-obsfp-fill', 'cat-fp-tor', 'cat-fp-hail', 'cat-fire-fill', 'cat-fp-wind', 'cat-shake-fill',
    'cat-warn-fill', 'cat-evcounty-fill', 'cat-trop-cone', 'cat-fcst-fill'].filter(id => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none');
  const hit = m.queryRenderedFeatures(box, {layers}).find(f => f.properties.eid);
  if (hit && hit.properties.eid){ select(hit.properties.eid, false); return; }
  if (CO.ready){
    const c = countyAt(ev.lngLat.lng, ev.lngLat.lat);
    if (c) openCounty(c);
  }
}

// ---------------------------------------------------------------- modals
function openModal(title, html){ $('#kMTitle').textContent = title; $('#kMBody').innerHTML = html; $('#kModal').hidden = false; $('#kMClose').focus(); }
function closeModal(){ $('#kModal').hidden = true; }
function openCounties(){
  const M = CAT._metrics; if (!M || !M.countyMap) return;
  const selEv = selId && EVENTS.find(e => e.id === selId);
  if (selEv){ openEventCounties(selEv, M); return; }
  const rows = [...M.countyMap.values()].sort((a, b) => a.c.st.localeCompare(b.c.st) || a.c.name.localeCompare(b.c.name)).map(x => {
    const top = x.evs.slice().sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    return `<tr><td>${esc(x.c.name)}</td><td>${esc(x.c.st)}</td><td>${x.c.fips}</td><td class="n">${popOf(x.c.fips) != null ? fmtN(popOf(x.c.fips)) : '—'}</td>
      <td><a href="#" data-go="${esc(top.id)}">${esc(top.name)}</a>${x.evs.length > 1 ? ` <span class="k-note">+${x.evs.length - 1}</span>` : ''}</td></tr>`;
  }).join('');
  openModal(`Counties of concern (${M.countyMap.size})`, rows ? `<p class="k-note">Counties intersecting current event footprints (${esc(periodLabel(C.period).toLowerCase())}, current filters). Each county counted once. Intersection is geographic only.</p>
    <div style="overflow:auto"><table class="k-tbl"><thead><tr><th>County</th><th>State</th><th>FIPS</th><th class="n">Population</th><th>Highest-priority event</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="k-empty">No counties of concern for the current filters.</p>');
  $$('#kMBody [data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); closeModal(); select(a.dataset.go, true); }));
}
function openEventCounties(e, M){
  const rows = [...e.counties.values()].sort((a, b) => (b.area || 0) - (a.area || 0) || a.c.name.localeCompare(b.c.name)).map(x => {
    const pct = x.area != null ? Math.min(100, x.area/x.c.area*100) : null, p = popOf(x.c.fips);
    return `<tr><td>${esc(x.c.name)}</td><td>${esc(x.c.st)}</td><td>${x.c.fips}</td><td class="n">${x.area != null ? fmtN(Math.min(x.area, x.c.area)) : '—'}</td>
      <td class="n">${pct != null ? (pct < 1 ? '<1' : Math.round(pct)) + '%' : '—'}</td><td class="n">${p != null ? fmtN(p) : '—'}</td><td class="k-note">${esc(x.basis)}</td></tr>`;
  }).join('');
  openModal(`Counties of concern — ${e.name} (${e.counties.size})`, `<p class="k-note">Counties intersecting this event's footprint. Geographic intersection only, not verified damage.
    National total for the current filters: ${M.counties}. <a href="#" id="kAllCo">Show all ${M.counties} counties</a></p>
    ${rows ? `<div style="overflow:auto"><table class="k-tbl"><thead><tr><th>County</th><th>State</th><th>FIPS</th><th class="n">Area mi²</th><th class="n">% of county</th><th class="n">Population</th><th>Basis</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="k-empty">No counties identified for this event yet.</p>'}`);
  $('#kAllCo').addEventListener('click', ev => { ev.preventDefault(); const keep = selId; selId = null; openCounties(); selId = keep; });
}
function openArea(){
  const M = CAT._metrics || {};
  openModal('Estimated impact area', `<p><b>${M.impact == null ? 'N/A' : fmtN(M.impact) + ' mi²'}</b> — union of estimated or officially surveyed damage footprints, without double-counting overlaps.</p>
    <p class="k-note">This deliberately excludes warning and forecast areas, which show where hazards were expected rather than where damage occurred.
    ${M.warned ? `For reference, active and recent warning polygons cover about ${fmtN(M.warned)} mi².` : ''}</p>
    <p class="k-note">Footprints counted: NWS-surveyed tornado and damage paths, estimated hail swaths built from public hail reports, mapped wildfire perimeters,
    NHC tropical wind swaths (50 kt+) and USGS ShakeMap strong-shaking areas (VI+), each clipped to U.S. land. Radar (MRMS) hail swaths need an approved data pipeline and are not used yet.
    When no footprint exists the card shows N/A rather than an estimate.</p>
    ${M.impactBy ? `<table class="k-tbl"><thead><tr><th>Footprint type</th><th class="n">Area mi²</th><th class="n">Events</th></tr></thead><tbody>${Object.entries(M.impactBy).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${fmtMi(v.a)}</td><td class="n">${v.n}</td></tr>`).join('')}</tbody></table>` : ''}`);
}
function openReports(){
  const M = CAT._metrics || {};
  if (M.damage == null){ openModal('Damage reports', '<p class="k-empty">The storm report feed is unavailable right now, so damage reports cannot be counted.</p>'); return; }
  const rows = M.damageList.slice().sort((a, b) => b.m.t1 - a.m.t1).map(({m, e}) => `<div class="k-rep"><b>${esc(m.r.type)}${m.r.mag != null ? ' · ' + esc(m.r.mag) + ' ' + esc(String(m.r.unit).toLowerCase()) : ''}</b>
    <span class="k-note">${esc(m.r.city)}${m.r.state ? ', ' + esc(m.r.state) : ''} · ${esc(when(m.t1))} · ${esc(m.r.source || '')} · <a href="#" data-go="${esc(e.id)}">${esc(e.name)}</a></span>
    ${m.r.remark ? `<div>${esc(W.clip(m.r.remark, 300))}</div>` : ''}</div>`).join('');
  openModal(`Damage reports (${M.damageList.length})`, `<p class="k-note">Unique public storm reports whose type or description indicates actual damage (${esc(periodLabel(C.period).toLowerCase())}, current filters).
    Warnings and plain hail or wind measurements are not counted. Reports are preliminary.</p>${rows || '<p class="k-empty">No damage reports in this period.</p>'}`);
  $$('#kMBody [data-go]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); closeModal(); select(a.dataset.go, true); }));
}
function openCounty(c){
  const evs = EVENTS.filter(e => e.counties.has(c.fips));
  openModal(`${c.name} County, ${c.st}`, `<dl class="k-kv"><dt>FIPS</dt><dd>${c.fips}</dd><dt>Area</dt><dd>${fmtN(c.area)} mi²</dd>
    <dt>Population</dt><dd>${popOf(c.fips) != null ? fmtN(popOf(c.fips)) + ` <span class="k-ev-tag">${CO.popInfo && (CO.popInfo.fallbackFips||[]).includes(c.fips) ? 'Census 2019 estimate' : 'Census ACS 2023'}</span>` : '<span class="k-note">Unavailable</span>'}</dd></dl>
    <h3>Events affecting this county</h3>${evs.length ? `<ul class="k-list2">${evs.map(e => `<li><a href="#" data-go="${esc(e.id)}">${esc(e.name)}</a> — ${esc(classInfo(e.pclass || 'na')[1])}${e.score != null ? ' ' + e.score : ''}</li>`).join('')}</ul>` : '<p class="k-note">None in the current period.</p>'}`);
  $$('#kMBody [data-go]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); closeModal(); select(a.dataset.go, true); }));
}
function openSources(){
  const rows = SOURCES.map(([k, n, host, mins]) => {
    const s = W.SRC[k] || {}, st = srcStatus(k, mins);
    return `<tr><td>${esc(n)}<div class="k-note">${esc(host)}</div></td><td class="k-stat ${st}">${st}</td><td>${esc(when(s.lastAttempt))}</td><td>${esc(when(s.lastSuccess))}</td>
      <td>${esc(when(s.dataTime))}</td><td>${st === 'Cached' ? 'Yes' : st === 'Current' || st === 'Delayed' ? 'No' : '—'}</td><td class="k-note">${esc(s.error || '')}</td></tr>`;
  }).join('');
  openModal('Data source status', `<div style="overflow:auto"><table class="k-tbl k-src"><thead><tr><th>Source</th><th>Status</th><th>Last attempt</th><th>Last success</th><th>Data time</th><th>Cached</th><th>Error</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="k-note">Current = refreshed on schedule · Delayed = older than expected · Cached = last refresh failed, showing earlier data · Unavailable = no data yet.
    A failed request is never treated as "no events".</p>
    <p class="k-note">Diagnostics: build ${BUILD} · ${W.IN_APP ? 'board app' : 'web browser'} · counties loaded: ${CO.ready ? CO.list.length : CO.failed ? 'failed' : 'loading'}
    · population: ${CO.pop ? Object.keys(CO.pop).length + ' counties' : 'not loaded'} · events: ${EVENTS.length} (${filtered().length} after filters)
    · counties of concern: ${CAT._metrics ? CAT._metrics.counties : '—'} · filters: ${esc(Object.entries(F).filter(([k, v]) => v !== 'all' && k !== 'sort' && k !== 'limit').map(([k, v]) => k + '=' + v).join(', ') || 'none')}
    · period: ${C.period} h · warnings archived: ${ARCH.size}</p>`);
}
function openMore(){
  openModal('Controls', `<div style="display:grid;gap:.6em">
    <p class="k-note">${esc($('#kRefreshed').textContent)} · ${esc($('#kStatusTxt').textContent)}</p>
    <button data-a="status">Data source status</button><button data-a="refresh">Refresh now</button><button data-a="export">Export events</button>
    <button data-a="present">Presentation mode</button><button data-a="settings">Settings</button></div>`);
  $$('#kMBody [data-a]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.a; closeModal();
    if (a === 'export') openExport(); else if (a === 'status') openSources(); else if (a === 'refresh') refreshAll(false); else if (a === 'present') togglePresent(); else openSettings();
  }));
}
function openSettings(){
  const w = C.weights, t = C.thresholds;
  openModal('Settings', `<div class="k-form">
    <label class="full"><b>Start-up view</b></label>
    <span>Open the app in</span><select id="sStart"><option value="last">Last used view</option><option value="weather">Weather Wall</option><option value="cat">CAT Assessment Wall</option></select>
    <span>Appearance (map stays dark)</span><select id="sTheme"><option value="dark">Dark</option><option value="light">Light</option></select>
    <span>Show clock</span><input type="checkbox" id="sClock" ${C.clock ? 'checked' : ''}>
    <label class="full" style="margin-top:.6em"><b>Presentation mode</b></label>
    <span>Cycle through significant events</span><input type="checkbox" id="sCycle" ${C.cycle ? 'checked' : ''}>
    <span>Seconds per event</span><input type="number" id="sCycleSec" min="8" max="120" value="${C.cycleSec}">
    <span>Resume after inactivity (seconds)</span><input type="number" id="sResume" min="15" max="600" value="${C.resumeSec}">
    <span>Sound for new Critical events</span><input type="checkbox" id="sChime" ${C.chime ? 'checked' : ''}>
    <span>Night dimming (10 PM – 6 AM)</span><input type="checkbox" id="sNight" ${C.night ? 'checked' : ''}>
    <label class="full" style="margin-top:.6em"><b>Testing</b></label>
    <span>Show demonstration data (clearly labeled, replaces live events)</span><input type="checkbox" id="sDemo" ${C.demo ? 'checked' : ''}>
    <label class="full" style="margin-top:.6em"><b>Priority index</b> <span class="k-note">(authorized local adjustment)</span></label>
    <span>Unlock scoring settings</span><input type="checkbox" id="sUnlock">
    ${[['sev', 'Physical severity'], ['pop', 'Population & density'], ['ext', 'Geographic extent'], ['dmg', 'Damage evidence'], ['esc', 'Escalation potential']]
      .map(([k, n]) => `<span>${n} weight (%)</span><input type="number" class="sw8" data-w="${k}" min="0" max="100" value="${w[k]}" disabled>`).join('')}
    ${[['crit', 'Critical at or above'], ['high', 'High at or above'], ['elev', 'Elevated at or above']].map(([k, n]) => `<span>${n}</span><input type="number" class="sw8" data-t="${k}" min="1" max="100" value="${t[k]}" disabled>`).join('')}
    <span class="full"><button id="sReset" disabled>Reset scoring to defaults</button></span>
    <p class="full k-note">Location tools are for public geographic monitoring only. Do not enter confidential insured information. Pins stay on this device and are never included in CAT data.</p>
    <span class="full" style="display:flex;gap:.5em;justify-content:flex-end"><button id="sSave" class="on">Save</button></span></div>`);
  $('#sStart').value = C.startView; $('#sTheme').value = C.theme;
  $('#sUnlock').addEventListener('change', e => $$('#kMBody .sw8, #sReset').forEach(x => x.disabled = !e.target.checked));
  $('#sReset').addEventListener('click', () => { $$('#kMBody [data-w]').forEach(x => x.value = DEFAULTS.weights[x.dataset.w]); $$('#kMBody [data-t]').forEach(x => x.value = DEFAULTS.thresholds[x.dataset.t]); });
  $('#sSave').addEventListener('click', () => {
    C.startView = $('#sStart').value; C.theme = $('#sTheme').value; C.clock = $('#sClock').checked;
    C.cycle = $('#sCycle').checked; C.cycleSec = clamp(+$('#sCycleSec').value || 20, 8, 120); C.resumeSec = clamp(+$('#sResume').value || 60, 15, 600);
    C.chime = $('#sChime').checked; C.night = $('#sNight').checked;
    const demoWas = C.demo; C.demo = $('#sDemo').checked;
    if ($('#sUnlock').checked){
      $$('#kMBody [data-w]').forEach(x => C.weights[x.dataset.w] = clamp(+x.value || 0, 0, 100));
      const th = {}; $$('#kMBody [data-t]').forEach(x => th[x.dataset.t] = clamp(+x.value || 0, 1, 100));
      if (th.crit > th.high && th.high > th.elev) C.thresholds = th;
    }
    saveC(); applyTheme(); closeModal();
    if (demoWas !== C.demo){ selId = null; detailOpen = false; $('#kDetail').hidden = true; EVENTS = []; lastBuild = 0; }
    rebuild();
  });
}
function applyTheme(){ document.body.classList.toggle('cat-light', C.theme === 'light'); }

// ---------------------------------------------------------------- presentation mode
let presenting = false, cycleTimer = null, cycleIdx = 0, lastInteract = 0, wakeLock = null;
async function togglePresent(){
  presenting = !presenting;
  document.body.classList.toggle('cat-present', presenting);
  $('#kPresent').classList.toggle('on', presenting);
  try { if (presenting && document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen(); else if (!presenting && document.fullscreenElement) await document.exitFullscreen(); } catch (e) {}
  try { if (presenting && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); else if (wakeLock){ wakeLock.release(); wakeLock = null; } } catch (e) {}
  clearInterval(cycleTimer); cycleTimer = null; $('#kCaption').hidden = true;
  if (presenting){ lastInteract = 0; cycleIdx = 0; cycleTimer = setInterval(cycleStep, 1000); }
  setTimeout(() => W.map && W.map.resize(), 300);
}
let cycleNext = 0;
function cycleStep(){
  if (!presenting || !C.cycle) return;
  const now = Date.now();
  if (now - lastInteract < C.resumeSec*1000){ $('#kCaption').hidden = true; cycleNext = now + 3000; return; }
  if (now < cycleNext) return;
  const top = filtered().filter(e => e.pclass === 'crit' || e.pclass === 'high' || e.pclass === 'elev').sort(sorters.priority).slice(0, 8);
  if (!top.length || cycleIdx >= top.length){ cycleIdx = 0; selId = null; fitArea('us'); $('#kCaption').hidden = false; $('#kCaption').textContent = 'National view';
    cycleNext = now + C.cycleSec*1000; render(); return; }
  const e = top[cycleIdx++];
  selId = e.id; zoomToEvent(e.id);
  $('#kCaption').hidden = false;
  $('#kCaption').textContent = `${classInfo(e.pclass)[2]} ${e.name} — ${classInfo(e.pclass)[1]}${e.score != null ? ' ' + e.score : ''}`;
  cycleNext = now + C.cycleSec*1000;
  render();
}
let toastTimer = null;
function notifyCritical(e){
  const t = document.createElement('div'); t.className = 'k-toast'; t.setAttribute('role', 'alert');
  t.textContent = `New Critical event: ${e.name}`; document.body.appendChild(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 12000);
  if (C.chime) try {
    const ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + .35);
  } catch (err) {}
}

// ---------------------------------------------------------------- view switching
const CAT = window.CAT = {active:false, busy:false, onMapClick, show, hide, rebuild, get events(){ return EVENTS; }};
let weatherView = null, catView = store.get('cat.view', null), prevMode = 'radar', timers = [];
const AREAS = {us:[[-124.9, 24.3], [-66.9, 49.4]], ak:[[-170, 51], [-129.5, 71.5]], hi:[[-160.6, 18.8], [-154.6, 22.4]], pr:[[-67.4, 17.8], [-64.5, 18.6]]};
function fitArea(a){ const m = W.map; if (m) m.fitBounds(AREAS[a] || AREAS.us, {padding:{top:60, bottom:40, left:30, right:30}, duration:900}); }
// the app's folder (/weather/), captured once at start-up: later address changes must not move it
const APP_ROOT = (() => { try { return new URL('.', document.baseURI).pathname; } catch (e) { return null; } })();
const appRoot = () => APP_ROOT;
function setUrl(view){
  if (location.protocol === 'file:') return;
  try {
    const root = appRoot(); if (!root) return;
    const target = view === 'cat' ? root + 'cat/' : root;
    if (location.pathname !== target) history.replaceState(null, '', target + location.hash);
  } catch (e) {}
}
function show(){
  build();
  document.body.classList.add('cat');
  CAT.active = true;
  store.set('ww.lastView', 'cat'); setUrl('cat');
  document.title = 'CAT Assessment Wall';
  const slot = $('#catMapSlot'), mapEl = document.getElementById('map');
  if (mapEl.parentNode !== slot) slot.appendChild(mapEl);
  if (!W.mapReady){ pendingShow = true; return; }   // finished when the map is ready
  const m = W.map;
  weatherView = {c:m.getCenter(), z:m.getZoom()};
  if (W.mode !== 'cat') prevMode = W.mode;
  W.setMode('cat');
  addLayers(); darkMap(true); applyLayers();
  m.resize();
  if (catView) m.jumpTo({center:catView.c, zoom:catView.z}); else fitArea('us');
  loadCounties().then(() => { setCountySource(); rebuild(); }); loadPopulation().then(() => { setCountySource(); rebuild(); });
  startTimers(); refreshAll(true); rebuild(); render();
}
function hide(){
  if (!CAT.active) return;
  const m = W.map;
  if (m) catView = {c:m.getCenter(), z:m.getZoom()}; store.set('cat.view', catView);
  if (presenting) togglePresent();
  CAT.active = false;
  document.body.classList.remove('cat');
  document.body.insertBefore(document.getElementById('map'), document.body.firstChild);
  stopTimers();
  store.set('ww.lastView', 'weather'); setUrl('weather');
  document.title = 'Weather Wall';
  if (m){
    applyLayers(); darkMap(false); showRadar();
    m.resize();
    W.setMode(prevMode || 'radar');
    if (weatherView) m.jumpTo({center:weatherView.c, zoom:weatherView.z});
  }
}
function setPeriod(h){
  C.period = h; saveC();
  W.loadDamage(h);
  W.loadQuakes(h <= 24 ? 'day' : h <= 168 ? 'week' : 'month');
  rebuild();
}
let refreshing = false;
async function refreshAll(quiet){
  const h = C.period, jobs = [];
  if (W.dmgHours !== h || !W.dmg.time || Date.now() - W.dmg.time > 4*60000 || !quiet) jobs.push(W.loadDamage(h));
  const wq = h <= 24 ? 'day' : h <= 168 ? 'week' : 'month';
  if (W.eqWin !== wq || !W.eqTime || Date.now() - W.eqTime > 4*60000 || !quiet) jobs.push(W.loadQuakes(wq));
  for (const d of [1, 2]) if (!W.spcTime[d] || Date.now() - W.spcTime[d] > 20*60000 || !quiet) jobs.push(W.loadSpc(d));
  if (!quiet) jobs.push(W.loadAlerts());
  if (!quiet && !CO.pop) jobs.push(loadPopulation());
  const stale = (t, min) => !t || Date.now() - t > min*60000;
  if (!quiet || stale(P2.nhc && P2.nhc.time, 15)) jobs.push(loadTropical().then(rebuild));
  if (!quiet || stale(P2.fires && P2.fires.time, 30)) jobs.push(loadFires().then(rebuild));
  if (!quiet || stale(P2.rivfc && P2.rivfc.time, 30)) jobs.push(loadRiverForecast().then(rebuild));
  if (quiet || refreshing) return;
  // manual refresh: show progress until every source has answered, then rebuild and confirm
  refreshing = true;
  const b = $('#kRefresh'), lbl = $('span', b);
  b.disabled = true; b.classList.add('busy'); lbl.textContent = 'Refreshing…';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await Promise.race([Promise.all(jobs.map(j => Promise.resolve(j).catch(() => null))), wait(30000)]);
  for (let i = 0; i < 60 && (W.dmgLoading); i++) await wait(250);    // a refresh already in progress
  rebuild(); await wait(450);
  lbl.textContent = 'Refreshed ' + new Date().toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
  b.classList.remove('busy'); b.disabled = false; refreshing = false;
  setTimeout(() => { if (!refreshing) lbl.textContent = 'Refresh'; }, 4000);
}
function startTimers(){
  stopTimers();
  timers.push(setInterval(() => refreshAll(true), 3*60000));     // reports, surveys, quakes, outlooks (alerts refresh every 2 min in the shared app)
  timers.push(setInterval(() => { renderHeader(); nightCheck(); }, 15000));
  timers.push(setInterval(showRadar, 60000));
}
function stopTimers(){ timers.forEach(clearInterval); timers = []; }
function nightCheck(){
  const h = new Date().getHours(), on = C.night && (C.nightFrom > C.nightTo ? (h >= C.nightFrom || h < C.nightTo) : (h >= C.nightFrom && h < C.nightTo));
  const n = $('#kNight'); if (n) n.hidden = !on;
}

// data from the shared app → rebuild (debounced; one listener for the life of the page)
document.addEventListener('ww:data', e => {
  if (e.detail === 'ready'){ if (pendingShow){ pendingShow = false; show(); } return; }
  if (CAT.active) rebuild();
});
let pendingShow = false;

// start-up: /weather/cat/ address, or the saved start-up preference
const wantCat = window.WW_START_VIEW === 'cat' || C.startView === 'cat' || (C.startView === 'last' && store.get('ww.lastView', 'weather') === 'cat');
document.querySelectorAll('#wwNav [data-view]').forEach(b => b.addEventListener('click', () => { if (b.dataset.view === 'cat') show(); }));
if (wantCat) show(); else setUrl('weather');
})();
