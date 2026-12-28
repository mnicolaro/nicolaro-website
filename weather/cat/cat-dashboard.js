/* CAT Assessment Wall — National Catastrophe Intelligence (Phases 1–3)
 * A second view of Weather Wall. Uses the same map and the same data downloads (window.WW).
 * Public data only: no insured locations, policies, claims, exposure values or company notes.
 *
 * Pipeline:  shared feeds → observations → grouped events → damage characteristics + priority index → UI
 *   Observations: NWS warnings/watches (kept locally after they expire), NWS/IEM storm reports,
 *                 NWS damage surveys, NWS river gauges, USGS earthquakes, SPC Day 1–2 outlooks.
 *   Phase 2:      NHC tropical cyclones, NIFC wildfire perimeters, NWS river forecasts, USGS ShakeMap, MRMS rainfall tiles,
 *                 estimated/surveyed footprints with Census population & housing units, CSV/GeoJSON exports.
 *   Phase 3:      MRMS MESH radar hail swaths (published by a GitHub Action on nicolaro.com), per-device event history,
 *                 escalation monitoring, What's Changed, configurable CAT alerts, daily briefing, KML and PDF exports.
 *   Priority index (0–100): severity 35 · population 25 · extent 15 · damage evidence 15 · escalation 10 (configurable).
 *   Missing factors are never treated as zero; they lower confidence and can withhold the score.
 */
(() => {
'use strict';
const W = window.WW;
if (!W) return;
const BUILD = '3.4.6';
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
  delta:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 10v5" stroke="currentColor" stroke-width="2"/></svg>',
  bell:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  doc:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM9 12h6M9 16h6M9 8h3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  clock:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3.5 2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  zoom:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2"/></svg>',
  road:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3L4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
};

// ---------------------------------------------------------------- settings
const DEFAULTS = {
  startView:'last', theme:'dark', clock:true, period:24,
  cycle:true, cycleSec:20, resumeSec:60, chime:false, night:false, nightFrom:22, nightTo:6, demo:false,
  weights:{sev:35, pop:25, ext:15, dmg:15, esc:10},
  thresholds:{crit:80, high:65, elev:40},
  layers:{statenames:true, labels:true, warnings:true, forecast:true, surveys:true, dmgrep:true, hail:true, tornado:true, wind:true, flood:true, winter:true,
    quakes:true, radar:false, counties:false, states:true, pins:false,
    hailswath:true, mesh:true, evac:true, fires:true, tropical:true, shake:true, rain:false, density:false, roads:false, outage:false},
  roadCauses:{weather:true, construction:true, incident:true}, roadFullOnly:false, roadsOnly:false,
  rainH:24,
  chgMin:10,      // 3.4.1: What's Changed reports an event when its priority score rose by at least this many points
  opacity:0.55
};
let C = Object.assign({}, DEFAULTS, store.get('cat.settings', {}));
C.weights = Object.assign({}, DEFAULTS.weights, C.weights);
C.thresholds = Object.assign({}, DEFAULTS.thresholds, C.thresholds);
C.layers = Object.assign({}, DEFAULTS.layers, C.layers);
C.roadCauses = Object.assign({}, DEFAULTS.roadCauses, C.roadCauses);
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
  outlook:{label:'Forecast threat', d:0, t:0}, evac:{label:'Evacuation', d:0.5, t:72}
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
  'Fire Warning':['wildfire','wildfire','warning'],
  // 3.1: protective-action messages from local officials, relayed nationally by the NWS (IPAWS event codes EVI and SPW)
  'Evacuation Immediate':['evac','evac','warning'], 'Shelter In Place Warning':['shelter','evac','warning']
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
// ---------------------------------------------------------------- Phase 3: MRMS MESH radar hail swaths
// NOAA publishes MESH only as GRIB2. A scheduled GitHub Action in the nicolaro.com repository converts the 24-hour maximum
// (MRMS_MESH_Max_1440min) to GeoJSON every 30 minutes and commits it next to this site: weather/mesh/mrms-mesh-1440.geojson.
//   band features: {kind:'band', min_in}  cumulative areas at or above 0.75, 1, 1.5, 2, 2.5 and 3 inches (for the map)
//   cell features: {kind:'cell', id, max_in, area_mi2}  connected areas of 1 inch or more (for events and footprints)
const MESH_URL = /^https?:/.test(location.protocol) ? asset('mesh/mrms-mesh-1440.geojson') : 'https://www.nicolaro.com/weather/mesh/mrms-mesh-1440.geojson';
const MESH_BANDS = [0.75, 1, 1.5, 2, 2.5, 3];
const meshColor = v => hailColor(v);
function loadMesh(){
  return once('mesh', async () => {
    try {
      const r = await W.xfetch(MESH_URL + '?t=' + Math.floor(Date.now()/300000), {cache:'no-store'});
      if (r.status === 404) throw new Error('Not published yet: the MRMS MESH GitHub Action has not produced a file');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (!fcOK(j) || j.product !== 'MRMS_MESH_Max_1440min') throw new Error('Unexpected response');
      const valid = Date.parse(j.valid) || null;
      const feats = j.features.filter(f => f.geometry && f.properties);
      P2.mesh = {valid, generated:Date.parse(j.generated) || null, bands:feats.filter(f => f.properties.kind === 'band'),
        cells:feats.filter(f => f.properties.kind === 'cell' && +f.properties.max_in >= 1).map(f => Object.assign(f, {bbox:bboxOf(f.geometry)})), time:Date.now()};
      W.srcMark('mesh', true, null, valid || Date.now());
    } catch (e) { W.srcMark('mesh', false, e); }
  });
}
// ---------------------------------------------------------------- 3.1: evacuations
// California Active Evacuation Zones (Cal OES): public aggregation of county and Genasys zones, refreshed by Cal OES every 5–10 minutes.
// Nationally, evacuation orders also arrive as NWS-relayed "Evacuation Immediate" and "Shelter In Place Warning" messages (see ALERTS).
const EVAC_URL = 'https://services.arcgis.com/BLN4oKB0N1YSgvY8/arcgis/rest/services/CA_EVACUATIONS_CalOESHosted_view/FeatureServer/0/query' +
  '?where=1%3D1&outFields=COUNTY,CITY,ZONE_NAME,ZONE_ID,STATUS,EVENT_TYPE,CRITICAL_INFO,PUBLIC_INFO,EDIT_DATE&outSR=4326&geometryPrecision=5&resultRecordCount=2000&f=geojson';
const evacStatus = s => { s = String(s || '').toLowerCase();
  return /lift|normal|clear|repopul|reopen|all clear/.test(s) ? null : /shelter/.test(s) ? 'shelter' : /order|mandatory/.test(s) ? 'order'
    : /warning|voluntary/.test(s) ? 'warning' : /advis|closure|closed/.test(s) ? 'advisory' : s ? 'advisory' : null; };
const EVAC_NAME = {order:'Evacuation order', warning:'Evacuation warning', shelter:'Shelter in place', advisory:'Advisory / closure'};
const EVAC_COLOR = {order:'#ff4d6d', warning:'#ffd43b', shelter:'#74c0fc', advisory:'#adb5bd'};
function loadEvac(){
  return once('evac', async () => {
    try {
      const r = await W.xfetch(EVAC_URL, {cache:'no-store'});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'Service error');
      if (!fcOK(j)) throw new Error('Unexpected response');
      const zones = [];
      for (const f of j.features){
        const p = f.properties || {}, st = evacStatus(p.STATUS);
        if (!st || !f.geometry || !/Polygon/.test(f.geometry.type)) continue;
        const g = roundGeom(f.geometry);
        zones.push({id:String(p.ZONE_ID || p.ZONE_NAME || hash(JSON.stringify(g).slice(0, 200))), status:st, raw:String(p.STATUS || ''), name:String(p.ZONE_NAME || p.ZONE_ID || 'Zone'),
          county:String(p.COUNTY || ''), city:String(p.CITY || ''), type:String(p.EVENT_TYPE || ''), info:W.clip(String(p.CRITICAL_INFO || p.PUBLIC_INFO || ''), 300),
          upd:+p.EDIT_DATE || null, geom:g, bbox:bboxOf(g), state:'CA', src:'Cal OES California Active Evacuation Zones'});
      }
      // 3.1.1: a zone's record edit date is not when the evacuation started (some records are years old). Each zone is timed from when
      // this device first saw it with its current status; records unchanged for over 30 days are flagged long-standing.
      const now = Date.now(), seen = store.get('cat.evac.seen', {});
      for (const z of zones){
        const k = z.state + ':' + z.id + ':' + z.status;
        if (!seen[k]) seen[k] = {t:now};
        seen[k].last = now; z.first = seen[k].t;
        z.stale = !!(z.upd && now - z.upd > 30*86400000);
      }
      for (const k of Object.keys(seen)) if (now - (seen[k].last || seen[k].t) > 30*86400000) delete seen[k];
      store.set('cat.evac.seen', seen);
      P2.evac = {zones, time:now};
      W.srcMark('evac', true, null, Math.max(0, ...zones.map(z => z.upd || 0)) || Date.now());
    } catch (e) { W.srcMark('evac', false, e); }
  });
}
// ---------------------------------------------------------------- 3.2: road closures (a separate layer: never grouped into events or scored)
// State DOT traveler-information feeds, collected every 15 minutes by the road-closures GitHub Action in the nicolaro.com repository and
// published to its data-roads branch (replaced each run). Each closure is labeled by cause: weather (storm / weather / natural hazard),
// construction (construction, maintenance, utility work) or incident (crashes, police activity, events, other). Full closures of any cause;
// lane closures only when weather-related (full:0). Keys for states that need one live in GitHub Secrets, never in this page.
const ROADS_URL = 'https://raw.githubusercontent.com/mnicolaro/nicolaro-website/data-roads/road-closures.geojson';
const ROAD_CAUSE = {weather:{label:'Storm / weather', short:'Storm', letter:'S', color:'#a3e635'},
  construction:{label:'Construction / maintenance', short:'Construction', letter:'C', color:'#f1f3f5'},
  incident:{label:'Incident / other', short:'Incident', letter:'!', color:'#adb5bd'}};
const ROAD_STATES = ['CA', 'TX', 'FL', 'NY', 'PA', 'GA', 'NC', 'NJ', 'IL', 'OH'];
function loadRoads(){
  return once('roads', async () => {
    try {
      const r = await W.xfetch(ROADS_URL + '?t=' + Math.floor(Date.now()/120000), {cache:'no-store'});
      if (r.status === 404) throw new Error('Not published yet: the road-closures GitHub Action has not produced a file');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (!fcOK(j) || j.product !== 'road-closures') throw new Error('Unexpected response');
      const feats = j.features.filter(f => f.geometry && f.properties && ROAD_CAUSE[f.properties.cause]);
      P2.roads = {feats, states:j.states || {}, generated:Date.parse(j.generated) || null, time:Date.now()};
      W.srcMark('roads', true, null, P2.roads.generated || Date.now());
    } catch (e) { W.srcMark('roads', false, e); }
  });
}
const roadSrc = () => C.demo ? DEMO_P2.roads : P2.roads;
const roadsShown = () => !!(C.layers.roads || C.roadsOnly);
function roadList(){
  const R = roadSrc(); if (!R || (!C.demo && (!R.generated || Date.now()-R.generated>45*60000))) return [];
  return R.feats.filter(f => C.roadCauses[f.properties.cause] !== false && (!C.roadFullOnly || f.properties.full));
}
function roadsInView(list){
  const m = W.map; if (!m) return list;
  const b = m.getBounds(), W0 = b.getWest(), E0 = b.getEast(), S0 = b.getSouth(), N0 = b.getNorth();
  return list.filter(f => { const [x, y] = f.properties.at || f.geometry.coordinates; return x >= W0 && x <= E0 && y >= S0 && y <= N0; });
}
// ---------------------------------------------------------------- 3.2.1: power outages (ODIN, Oak Ridge National Laboratory; free, public)
// Collected every 15 minutes by the power-outages GitHub Action: customers out by county from the utilities that share data with
// ODIN, and the counties those utilities serve (EIA-861). That second part is what lets a briefing say "none reported" honestly;
// in counties no reporting utility serves, the answer is "no outage data".
const POWER_URL = 'https://raw.githubusercontent.com/mnicolaro/nicolaro-website/data-power/power-outages.json';
const POWER_DIRECT_URL = 'https://poweroutmap.com/api/v1/outages/counties';
const POWER_MAX_AGE = 120*60000;
const POWER_DELAY_AGE = 30*60000;
const powerDelayed = t => Number.isFinite(t) && Date.now()-t > POWER_DELAY_AGE;
const powerFresh = t => Number.isFinite(t) && Date.now()-t >= -5*60000 && Date.now()-t <= POWER_MAX_AGE;
function powerRemember(t){
  if (Number.isFinite(t) && t <= Date.now()+5*60000) P2.powerLast = Math.max(P2.powerLast || 0,t);
}
async function powerJSON(url, timeout=9000){
  const c = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = c && setTimeout(() => c.abort(),timeout);
  try {
    const r=await W.xfetch(url,{cache:'no-store',...(c ? {signal:c.signal} : {})});
    if (!r.ok) throw new Error('HTTP '+r.status);
    return await r.json();
  } finally { if(timer) clearTimeout(timer); }
}
function powerSnapshot(j){
  if (!j || j.product !== 'power-outages' || !j.coverage || !j.counties || Array.isArray(j.counties) || Array.isArray(j.coverage)) throw new Error('Unexpected outage response');
  const generated=Date.parse(j.generated);
  powerRemember(generated);
  if(!powerFresh(generated)) throw new Error('Stale outage data');
  if(!Object.keys(j.coverage).length) throw new Error('No outage coverage');
  return {backup:j.source==='Power Out Map',countySource:j.direct?'direct':'published',counties:j.counties,coverage:j.coverage,
    uname:new Map((j.utilities||[]).map(u=>[String(u.eia),u.name])),generated,time:Date.now(),nUtil:(j.utilities||[]).filter(u=>u.active).length};
}
async function loadPowerDirect(){
  // Positive-only county feed. Never call an omitted county zero; require a complete, same-time snapshot.
  let count=null,stamp=null;
  const counties={},coverage={};
  for(let offset=0;offset<5000;offset+=500){
    const page=await powerJSON(POWER_DIRECT_URL+'?limit=500&offset='+offset);
    if(!page || !Array.isArray(page.data) || !page.meta) throw new Error('Invalid backup response');
    if(offset===0){
      count=Number(page.count ?? page.meta.count); stamp=page.meta.updated;
      const t=Date.parse(stamp); powerRemember(t);
      if(!Number.isInteger(count)||count<1||count>5000||!powerFresh(t)) throw new Error('Empty or stale backup data');
    }
    if(page.meta.updated!==stamp || page.data.length!==Math.min(500,count-offset)) throw new Error('Incomplete or mixed outage snapshot');
    for(const row of page.data){
      const f=String(row.fips).padStart(5,'0'),out=Number(row.customers_out),served=Number(row.customers||0);
      if(!/^\d{5}$/.test(f)||Object.prototype.hasOwnProperty.call(counties,f)||!Number.isInteger(out)||out<=0||!Number.isFinite(served)||served<0) throw new Error('Invalid backup county');
      counties[f]={out,served,utils:[]};coverage[f]=[];
    }
    if(Object.keys(counties).length===count) return powerSnapshot({product:'power-outages',source:'Power Out Map',direct:true,generated:stamp,utilities:[],counties,coverage});
  }
  throw new Error('Incomplete outage county list');
}
function loadPower(){
  return once('power',async()=>{
    let best=P2.power && powerFresh(P2.power.generated) ? P2.power : null;
    let errors=[];
    const consider=p=>{if(!best||p.generated>=best.generated)best=p;};
    try {
      consider(powerSnapshot(await powerJSON(POWER_URL+'?t='+Math.floor(Date.now()/120000),6000)));
    } catch(e){errors.push('Published: '+e.message);}
    // Actions may be delayed for hours; use the credited public API independently if published data is old.
    if ((!best || Date.now()-best.generated>20*60000 || best.countySource==='direct') && (!P2.powerDirectAttempt || Date.now()-P2.powerDirectAttempt>=5*60000)){
      P2.powerDirectAttempt=Date.now();
      try {consider(await loadPowerDirect());} catch(e){errors.push('Direct: '+e.message);}
    }
    if(best && powerFresh(best.generated)){
      P2.power=best; P2.power.time=Date.now(); powerRemember(best.generated);
      W.srcMark('power',true,null,best.generated);
    } else {
      P2.power=null;
      W.srcMark('power',false,new Error(errors.join('; ')||'Outage data unavailable'));
    }
  });
}
// demonstration: every demo county is covered; the hurricane has outages, other events none
function demoPower(e){
  const cos = [...e.counties.values()].map(x => x.c), hit = e.family === 'hurricane' || e.family === 'tropical' || !!e.storm;
  const h = f => [...f].reduce((a, ch) => (a*31 + ch.charCodeAt(0)) % 9973, 7);
  const counties = {}, coverage = {};
  for (const c of cos){ coverage[c.fips] = ['DEMO']; if (hit) counties[c.fips] = {out:200 + h(c.fips)*7, served:20000, utils:['DEMO']}; }
  return {counties, coverage, uname:new Map([['DEMO', 'DEMO Electric Cooperative']]), generated:Date.now() - 9*60000, demo:true};
}
function powerFor(e){
  const P = C.demo || e.demo ? demoPower(e) : (P2.power && powerFresh(P2.power.generated) ? P2.power : null);
  const cos = [...e.counties.values()].map(x => x.c);
  if (!P) return {ok:false, n:cos.length};
  const covered = cos.filter(c => P.coverage[c.fips]), outs = cos.map(c => ({c, o:P.counties[c.fips]})).filter(x => x.o && x.o.out > 0)
    .sort((a, b) => b.o.out - a.o.out);
  const uids = new Set(outs.flatMap(x => x.o.utils || [])), names = [...uids].map(u => P.uname.get(String(u)) || ('EIA ' + u));
  const covNames = [...new Set(covered.flatMap(c => P.coverage[c.fips]))].map(u => P.uname.get(String(u))).filter(Boolean);
  return {ok:true, n:cos.length, covered:covered.length, total:outs.reduce((a, x) => a + x.o.out, 0), outs, names, covNames, backup:P.backup, gen:P.generated, demo:!!P.demo};
}
const titleCase = s => String(s).toLowerCase().replace(/\b([a-z])/g, m => m.toUpperCase()).replace(/\b(Co|Inc|Llc)\b/g, m => m.toUpperCase() === 'LLC' ? 'LLC' : m);
// one plain sentence (or two) for briefings; null when there is nothing worth saying for this priority
function powerText(e, always){
  const p = powerFor(e);
  if (!p.n) return null;
  if (!p.ok) return always ? 'Power outages: outage data unavailable right now (the outage feed did not load).' : null;
  const asOf = p.gen ? ` as of ${when(p.gen)}${powerDelayed(p.gen) ? ' (delayed snapshot, not a live count)' : ''}` : '', rest = p.n - p.covered;
  const gap = rest > 0 && p.covered > 0 ? ` The other ${rest} count${rest === 1 ? 'y has' : 'ies have'} no outage data.` : '';
  if (p.total > 0){
    const top = p.outs.slice(0, 3).map(x => `${x.c.name} ${x.c.st} (${fmtN(x.o.out)})`).join(', ');
    const by = p.names.slice(0, 3).map(titleCase).join(', ') + (p.names.length > 3 ? ` and ${p.names.length - 3} more` : '');
    return `Power outages: about ${fmtN(p.total)} customers without power in ${p.outs.length} of the ${p.n} counties of concern (largest: ${top}), ` +
      `reported${by ? ' by ' + by : ''} through ${p.backup ? 'Power Out Map (https://poweroutmap.com/)' : 'ODIN'}${asOf}.${gap}`;
  }
  if (!always) return null;
  if (p.covered > 0) return `Power outages: none reported${asOf} in the ${p.covered === p.n ? (p.n === 1 ? 'county' : p.n + ' counties') + ' of concern' : p.covered + ' of ' + p.n + ' counties of concern'} served by ` +
    `utilities that share outage data (ODIN).${gap}`;
  return `Power outages: no outage data for this area. Coverage is unknown.`;
}
// 3.3.0: outage map layer colours (percent of customers out) and its status note
const OUT_RAMP = [['<1', '#fde68a'], ['1', '#fbbf24'], ['5', '#f97316'], ['15', '#dc2626'], ['35+', '#7f1d1d']];
function outageNote(){
  if (C.demo) return 'Not shown in demonstration mode.';
  const P = P2.power; if (!P || !powerFresh(P.generated)) return P2.powerLast ? 'Outage feed delayed · last snapshot ' + when(P2.powerLast) + ' · older than the two-hour limit or unavailable.' : W.SRC.power?.ok === false ? 'Outage feed unavailable · no current data.' : 'Outage data not loaded yet.';
  const n = Object.values(P.counties).filter(o => o.out > 0).length;
  return `${powerDelayed(P.generated) ? 'Delayed snapshot · ' : ''}${n} count${n === 1 ? 'y' : 'ies'} with outages${P.generated ? ', as of ' + when(P.generated) : ''}. ${P.backup ? 'Source: Power Out Map' + (P.countySource === 'direct' ? ' (direct)' : '') + '; unshaded counties have unknown status.' : 'Counties not shaded have no reported outages or no utility sharing data.'}`;
}
const backupCredit = '<a href="https://poweroutmap.com/" target="_blank" rel="noopener" style="color:inherit">Power Out Map</a>';
function powerRow(e){
  const p = powerFor(e);
  if (!p.n) return '<span class="k-note">No counties of concern</span>';
  if (!p.ok) return '<span class="k-note">Outage data unavailable</span>';
  const tag = p.backup ? ' · '+backupCredit : tagEv(p.demo ? 'DEMO' : 'ODIN · utility-reported');
  const updated = p.gen ? `<div class="k-note">${powerDelayed(p.gen) ? 'Delayed · ' : ''}As of ${esc(when(p.gen))}</div>` : '';
  if (p.total > 0) return `${fmtN(p.total)} customers out · ${p.outs.length} of ${p.n} counties${tag}${updated}` + (p.covered < p.n ? `<div class="k-note">${p.n - p.covered} count${p.n - p.covered === 1 ? 'y' : 'ies'} without outage data</div>` : '');
  if (p.covered > 0) return `None reported${tag}${updated}<div class="k-note">${p.covered} of ${p.n} counties covered by reporting utilities</div>`;
  return '<span class="k-note">No outage data for this area</span>';
}
// ---------------------------------------------------------------- 3.3.0: before / after imagery (Phase 4)
// A swipe comparison for one event. Before: Esri World Imagery (sharp, usually months to a few years old) or a NASA satellite
// pass from before the event. After: NOAA aerial photos where NOAA flew the disaster (catalog built every 6 hours by the
// noaa-imagery GitHub Action), otherwise NASA Harmonized Landsat Sentinel-2 (HLS, 30 m, a pass every 2–3 days, clouds permitting).
// All free and public; tiles load straight from each provider.
const IMG_CAT_URL = 'https://raw.githubusercontent.com/mnicolaro/nicolaro-website/data-imagery/noaa-imagery.json';
const ESRI_IMG = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
// 3.3.3: NASA pictures come from GIBS's WMS service, which draws any zoom from the 30 m data (map tiles may stop at a coarser level)
const GIBS_HLS = (layer, d) => `https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=${layer}&STYLES=&FORMAT=image%2Fpng&TRANSPARENT=true&SRS=EPSG%3A3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&TIME=${d}`;
const NASA_DAYS = 5;   // one day rarely covers a spot (a pass every 2–3 days); five days stacked, newest on top, nearly always do
const DAY = 86400000, isoDay = t => new Date(t).toISOString().slice(0, 10);
function loadNoaaImagery(){
  if (P2.noaaImg && Date.now() - P2.noaaImg.time < 3*3600000) return Promise.resolve();
  return once('noaaimg', async () => {
    try {
      const r = await W.xfetch(IMG_CAT_URL + '?t=' + Math.floor(Date.now()/3600000), {cache:'no-store'});
      if (!r.ok) throw new Error(r.status === 404 ? 'Not published yet' : 'HTTP ' + r.status);
      const j = await r.json();
      if (!j || j.product !== 'noaa-imagery' || !Array.isArray(j.layers)) throw new Error('Unexpected response');
      P2.noaaImg = {layers:j.layers, disasters:j.disasters || [], generated:Date.parse(j.generated) || null, time:Date.now()};
      W.srcMark('noaaimg', true, null, P2.noaaImg.generated || Date.now());
    } catch (e) { W.srcMark('noaaimg', false, e); }
  });
}
// NOAA flights that overlap the event and were flown from a day before it started to 60 days after; one entry per flight day
function noaaFor(e){
  const L = (P2.noaaImg && P2.noaaImg.layers) || [], b = e.bbox, t0 = e.t0 - DAY, t1 = e.t0 + 60*DAY;
  const hit = L.filter(x => x.b[0] <= b[2] && x.b[2] >= b[0] && x.b[1] <= b[3] && x.b[3] >= b[1])
    .filter(x => { const t = Date.parse(x.d + 'T12:00:00Z'); return t >= t0 && t <= t1; });
  const byDay = new Map();
  for (const x of hit) (byDay.get(x.d) || byDay.set(x.d, []).get(x.d)).push(x);
  return [...byDay.entries()].sort((a, b2) => a[0].localeCompare(b2[0])).map(([d, ls]) => ({d, layers:ls, ev:ls.find(x => x.ev)?.ev || null}));
}
// 3.3.3: an "after" exists when NOAA flew the area, or the event is old enough for NASA to have posted passes since it began
const hasAfterImagery = e => !!e.noaaBrowse || noaaFor(e).length > 0 || Date.now() - e.t0 >= 4*DAY;
let IMG = null;      // the open comparison: {e, maps:[before, after], x, before, after, nasaDay, beforeDay}
function closeImagery(){
  if (!IMG) return;
  for (const v of IMG.views) v.destroy();
  if (IMG.onResize) window.removeEventListener('resize', IMG.onResize);
  IMG = null;
  const sh = $('#kModal .k-sheet'); if (sh) sh.classList.remove('k-wide');
}
// 3.3.5: the before / after view is drawn with plain <img> tiles and SVG, not two extra WebGL maps. Two more WebGL maps could make
// the browser drop the main map's graphics context (most likely on the SMART Board), leaving it white after the window closed.
// One shared view state (normalized Web Mercator centre + zoom) drives both sides; pan with drag, zoom with wheel, pinch or +/−.
const MERC = {x:lon => (lon + 180)/360, y:lat => { const r = clamp(lat, -85.05, 85.05)*Math.PI/180; return (1 - Math.log(Math.tan(r) + 1/Math.cos(r))/Math.PI)/2; }};
const WEB_E = 20037508.342789244;
function tileUrl(L, z, x, y){
  if (L.wms){
    const n = 2 ** z, s = 2*WEB_E/n;
    return L.wms.replace('{bbox-epsg-3857}', [x*s - WEB_E, WEB_E - (y + 1)*s, (x + 1)*s - WEB_E, WEB_E - y*s].map(v => v.toFixed(2)).join(','));
  }
  return L.url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
}
function TileView(el, state){
  const box = document.createElement('div'); box.className = 'k-tv'; el.appendChild(box);
  const svgNS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(svgNS, 'svg'); svg.setAttribute('class', 'k-tv-svg'); el.appendChild(svg);
  let layers = [], feats = [], divs = [];
  // position a tile <img>; a fallback (parent) tile is drawn 2^lv times larger and clipped to its own cell
  const place = im => {
    const c = im.cell; if (!c) return;
    const k = 2 ** (im.lv || 0), dx = c.ox % k, dy = c.oy % k;
    im.style.left = (c.l - dx*c.sz) + 'px'; im.style.top = (c.t - dy*c.sz) + 'px'; im.style.width = im.style.height = (c.sz*k + .6) + 'px';
    im.style.clipPath = k > 1 ? `inset(${dy/k*100}% ${(k - 1 - dx)/k*100}% ${(k - 1 - dy)/k*100}% ${dx/k*100}%)` : '';
  };
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
    const ws = 256 * 2 ** state.z, cx = state.x, cy = state.y;
    const sx = X => (X - cx)*ws + W/2, sy = Y => (Y - cy)*ws + H/2;
    layers.forEach((L, i) => {
      const d = divs[i]; if (!d) return;
      const want = new Set();
      const tz = Math.round(state.z);
      if (!(L.min && tz < L.min)){
        const z = Math.min(tz, L.max || 19), n = 2 ** z;
        const X0 = cx - W/2/ws, X1 = cx + W/2/ws, Y0 = cy - H/2/ws, Y1 = cy + H/2/ws;
        let bx0 = X0, bx1 = X1, by0 = Y0, by1 = Y1;
        if (L.bounds){ bx0 = Math.max(X0, MERC.x(L.bounds[0])); bx1 = Math.min(X1, MERC.x(L.bounds[2])); by0 = Math.max(Y0, MERC.y(L.bounds[3])); by1 = Math.min(Y1, MERC.y(L.bounds[1])); }
        if (bx0 < bx1 && by0 < by1){
          const x0 = Math.floor(bx0*n), x1 = Math.floor(bx1*n), y0 = Math.max(0, Math.floor(by0*n)), y1 = Math.min(n - 1, Math.floor(by1*n));
          if ((x1 - x0 + 1)*(y1 - y0 + 1) <= 600) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++){
            const xx = ((x % n) + n) % n, url = tileUrl(L, z, xx, y); want.add(url);
            let im = d.imgs.get(url);
            if (!im){ im = new Image(); im.alt = ''; im.decoding = 'async'; im.draggable = false; im.lv = 0;
              // a tile that fails (busy server, slow board connection) is retried once after 1.5 s; if it still fails, or the
              // provider has no tile at this zoom, the same spot is cut from the tile 1, 2 or 3 levels up (blurrier, not a hole)
              im.onerror = () => {
                if (!im.isConnected) return;
                if (!im.retried){ im.retried = true; setTimeout(() => { if (im.isConnected) im.src = url + (url.includes('?') ? '&' : '?') + 'r=1'; }, 1500); return; }
                if (im.lv < 3 && z - im.lv > (L.min || 0)){ im.lv++; place(im); im.src = tileUrl(L, z - im.lv, xx >> im.lv, y >> im.lv); return; }
                im.style.visibility = 'hidden';
              };
              im.src = url; d.imgs.set(url, im); d.el.appendChild(im); }
            const l = sx(x/n), t = sy(y/n), sz = ws/n;
            im.cell = {l, t, sz, ox:xx, oy:y}; place(im);
          }
        }
      }
      for (const [url, im] of d.imgs) if (!want.has(url)){ im.remove(); d.imgs.delete(url); }
    });
    // outlines and report dots
    const pt = c => sx(MERC.x(c[0])).toFixed(1) + ',' + sy(MERC.y(c[1])).toFixed(1);
    const ring = r => 'M' + r.map(pt).join('L') + 'Z';
    let html = '';
    for (const f of feats){
      const g = f.geometry; if (!g) continue;
      if (f.k === 'rep'){ const [x, y] = pt(g.coordinates).split(','); html += `<circle cx="${x}" cy="${y}" r="5" class="${f.d ? 'rep d' : 'rep'}"/>`; continue; }
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      html += `<path class="${f.k}" d="${polys.map(p => p.map(ring).join('')).join('')}"/>`;
    }
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.innerHTML = html;
  };
  return {
    draw,
    setLayers(ls){ for (const d of divs) d.el.remove(); layers = ls; divs = ls.map(L => { const e = document.createElement('div'); e.className = 'k-tv-l'; if (L.css) e.style.cssText = L.css; box.appendChild(e); return {el:e, imgs:new Map()}; }); draw(); },
    setFeatures(fs){ feats = fs; draw(); },
    destroy(){ box.remove(); svg.remove(); }
  };
}
function imgLayers(kind){
  if (kind.t === 'esri') return [{url:ESRI_IMG, max:19}];
  if (kind.t === 'nasa'){
    // oldest day first so the newest pass is drawn on top; each day's tiles are transparent where that day had no pass
    const out = [];
    for (const d of nasaDays(kind)) for (const L of ['L30', 'S30']) out.push({wms:GIBS_HLS(`HLS_${L}_Nadir_BRDF_Adjusted_Reflectance`, d), max:14});
    return out;
  }
  // NOAA: the basemap faded grey underneath, the photos only inside each flight's area
  return [{url:ESRI_IMG, max:19, css:'opacity:.35;filter:grayscale(1)'}].concat(kind.layers.map(x => ({url:x.u, max:20, min:8, bounds:x.b})));
}
function imgFeatures(e){
  // where the event is: counties of concern outlined, storm reports as dots (damage reports red), NOAA photo areas as cyan boxes
  const out = [...e.counties.values()].slice(0, 300).map(x => ({k:'co', geometry:x.c.geom}));
  for (const m of (e.reports || [])) if (m.lon != null) out.push({k:'rep', d:m.damage ? 1 : 0, geometry:{type:'Point', coordinates:[m.lon, m.lat]}});
  if (IMG && IMG.after.t === 'noaa') for (const x of IMG.after.layers){ const [w, s2, e2, n] = x.b; out.push({k:'strip', geometry:{type:'Polygon', coordinates:[[[w, s2], [e2, s2], [e2, n], [w, n], [w, s2]]]}}); }
  return out;
}
const nasaDays = k => { const out = [], t1 = Date.parse(k.d + 'T12:00:00Z'); for (let i = NASA_DAYS - 1; i >= 0; i--){ const t = t1 - i*DAY; if (!k.min || t >= Date.parse(k.min + 'T12:00:00Z')) out.push(isoDay(t)); } return out; };
const nasaSpan = k => { const d = nasaDays(k); return d.length > 1 ? `${d[0]} to ${d[d.length - 1]}` : d[0]; };
const imgLabel = k => k.t === 'esri' ? 'Esri World Imagery (sharp; date varies, usually before the event)'
  : k.t === 'nasa' ? `NASA satellite, ${nasaSpan(k)}, newest on top (30 m; clouds may cover the ground)` : `NOAA aerial photos, ${k.d} (shows individual roofs)`;
// fit the shared view to a lon/lat box inside the comparison area
function imgFit(b, pad = 30, maxZ = 15){
  const el = $('#kCmp'); if (!IMG || !el) return;
  const W = Math.max(el.clientWidth - 2*pad, 50), H = Math.max(el.clientHeight - 2*pad, 50);
  const x0 = MERC.x(b[0]), x1 = MERC.x(b[2]), y0 = MERC.y(b[3]), y1 = MERC.y(b[1]);
  const z = Math.log2(Math.min(W/Math.max((x1 - x0)*256, 1e-9), H/Math.max((y1 - y0)*256, 1e-9)));
  Object.assign(IMG.view, {x:(x0 + x1)/2, y:(y0 + y1)/2, z:clamp(z, 3, maxZ)});
  imgDraw();
}
function imgDraw(){ if (IMG) for (const v of IMG.views) v.draw(); }
function imgZoomAt(f, px, py){
  const el = $('#kCmp'), S = IMG.view, ws = 256 * 2 ** S.z;
  const nz = clamp(S.z + Math.log2(f), 3, 20), nws = 256 * 2 ** nz;
  const ox = px - el.clientWidth/2, oy = py - el.clientHeight/2;
  S.x = S.x + ox/ws - ox/nws; S.y = S.y + oy/ws - oy/nws; S.z = nz;
  imgDraw();
}
async function openImagery(e){
  if (!e) return;
  closeImagery();
  if (!C.demo || e.noaaBrowse) await loadNoaaImagery();
  const single = !hasAfterImagery(e);
  openModal((single ? 'Imagery: ' : 'Before / after imagery: ') + e.name, '<p class="k-note">Looking for imagery…</p>');
  const flights = C.demo && !e.noaaBrowse ? [] : noaaFor(e);
  const today = Date.now(), lastNasa = today - 3*DAY;          // NASA posts HLS a few days after each pass
  const nasaAfter = Math.min(today, Math.max(e.t0 + (NASA_DAYS - 1)*DAY, Math.min(lastNasa, e.t0 + 10*DAY)));   // 3.3.3: never ends before the event
  IMG = {e, x:.5, views:[], view:{x:.5, y:.5, z:4}, before:{t:'esri'},
    after:flights.length ? {t:'noaa', d:flights[flights.length - 1].d, layers:flights[flights.length - 1].layers} : {t:'nasa', d:isoDay(nasaAfter), min:isoDay(e.t0)}, flights};
  const sh = $('#kModal .k-sheet'); if (sh) sh.classList.add('k-wide');
  const fOpts = flights.map(f => `<option value="noaa:${f.d}">NOAA aerial photos — ${esc(f.d)}${f.ev ? ' · ' + esc(f.ev) : ''}</option>`).join('');
  $('#kMBody').innerHTML = `<div class="k-imgbar">
      <label>Before <select id="kImgB"><option value="esri">Sharp satellite basemap (Esri)</option><option value="nasa">NASA satellite, day before the event</option></select></label>
      <label>After <select id="kImgA">${fOpts}<option value="nasa">NASA satellite, after the event</option></select></label>
      <button id="kImgGo" hidden>Go to photos ▸</button><span class="k-note" id="kImgGoN"></span><span class="k-imgday" id="kImgDay" hidden><button id="kImgPrev" aria-label="Earlier day">◀</button><b id="kImgD"></b><button id="kImgNext" aria-label="Later day">▶</button></span></div>
    <div class="k-cmp" id="kCmp"><div class="m" id="kCmpA"></div><div class="m b" id="kCmpB"></div>
      <div class="k-cmp-bar" id="kCmpBar"><span>⟷</span></div><div class="k-cmp-l" id="kCmpL"></div><div class="k-cmp-r" id="kCmpR"></div>
      <div class="k-cmp-zoom"><button id="kImgZi" aria-label="Zoom in">+</button><button id="kImgZo" aria-label="Zoom out">−</button></div></div>
    <p class="k-note" id="kImgNote"></p>
    <p class="k-note">Drag the map to move it and the bar to compare; zoom with + / −, the mouse wheel or two fingers. Yellow lines: counties of concern. Dots: storm reports (red: damage described).
      ${flights.length ? '' : '<b>NOAA has not flown this area for this event,</b> so the "after" side uses NASA satellite passes. They show flood water, burn scars and large tornado tracks, not hail or wind damage to individual buildings. '}
      <span id="kImgNasaTip" hidden>NASA passes come every 2–3 days and appear a few days later; a NASA side stacks five days of passes, newest on top; use the ◀ ▶ arrows above the map to move the days when it is blank or cloudy.</span>
      Imagery: Esri World Imagery (Esri, Maxar, Earthstar Geographics); NOAA NGS Emergency Response Imagery; NASA GIBS / HLS. For situational awareness only.</p>`;
  $('#kImgA').value = IMG.after.t === 'noaa' ? 'noaa:' + IMG.after.d : 'nasa';
  if (single){   // 3.3.3: nothing to compare yet: one sharp satellite map, no slider
    $('#kImgA').closest('label').hidden = true; $('#kImgB').closest('label').hidden = true; $('#kCmpBar').hidden = true; $('#kCmpR').hidden = true; $('#kCmpB').hidden = true;
    IMG.x = 1;
  }
  IMG.views = [TileView($('#kCmpA'), IMG.view), TileView($('#kCmpB'), IMG.view)];
  IMG.views[0].setLayers(imgLayers(IMG.before)); IMG.views[1].setLayers(imgLayers(IMG.after));
  const setFeats = () => { const f = imgFeatures(e); for (const v of IMG.views) v.setFeatures(f); };
  setFeats();
  // browsing a past disaster: start on the chosen flight day's area rather than the whole disaster
  imgFit(padBox2(e.noaaBrowse && IMG.after.t === 'noaa' ? IMG.after.layers.map(x => x.b).reduce(bboxUnion) : e.bbox), 30, 14);
  imgLayout(); imgLabels();
  // pan (one pointer), pinch zoom (two pointers), wheel zoom, double-click / double-tap zoom in
  const box = $('#kCmp'), bar = $('#kCmpBar'), ptrs = new Map();
  let pinch = null, lastTap = 0;
  box.addEventListener('pointerdown', ev => {
    if (ev.target.closest('.k-cmp-bar, .k-cmp-zoom')) return;
    box.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, {x:ev.clientX, y:ev.clientY});
    if (ptrs.size === 2){ const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    if (ptrs.size === 1 && Date.now() - lastTap < 300){ const r = box.getBoundingClientRect(); imgZoomAt(2, ev.clientX - r.left, ev.clientY - r.top); }
    if (ptrs.size === 1) lastTap = Date.now();
  });
  box.addEventListener('pointermove', ev => {
    const p = ptrs.get(ev.pointerId); if (!p) return;
    if (ptrs.size === 1){
      const ws = 256 * 2 ** IMG.view.z; IMG.view.x -= (ev.clientX - p.x)/ws; IMG.view.y -= (ev.clientY - p.y)/ws; imgDraw();
    }
    ptrs.set(ev.pointerId, {x:ev.clientX, y:ev.clientY});
    if (ptrs.size === 2 && pinch){
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = box.getBoundingClientRect();
      imgZoomAt(d/pinch, (a.x + b.x)/2 - r.left, (a.y + b.y)/2 - r.top); pinch = d;
    }
  });
  const up = ev => { ptrs.delete(ev.pointerId); if (ptrs.size < 2) pinch = null; };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', ev => { ev.preventDefault(); const r = box.getBoundingClientRect(); imgZoomAt(Math.exp(-ev.deltaY*0.002), ev.clientX - r.left, ev.clientY - r.top); }, {passive:false});
  const mid = f => imgZoomAt(f, box.clientWidth/2, box.clientHeight/2);
  $('#kImgZi').addEventListener('click', () => mid(2)); $('#kImgZo').addEventListener('click', () => mid(.5));
  IMG.onResize = () => imgDraw(); window.addEventListener('resize', IMG.onResize);
  if (single){
    $('#kImgDay').hidden = true; $('#kImgNasaTip').hidden = true;
    $('#kCmpL').textContent = 'Sharp satellite basemap (Esri; date varies, usually before the event)';
    $('#kImgNote').textContent = 'No after-event imagery yet: NOAA has not flown this area, and NASA satellite pictures usually appear 2–4 days after a pass. ' +
      'After that, this button becomes Before / after imagery.';
    return;
  }
  let drag = false;
  const at = ev => { const r = box.getBoundingClientRect(); IMG.x = clamp((ev.clientX - r.left)/r.width, 0, 1); imgLayout(); };
  bar.addEventListener('pointerdown', ev => { drag = true; bar.setPointerCapture(ev.pointerId); ev.preventDefault(); ev.stopPropagation(); });
  bar.addEventListener('pointermove', ev => { if (drag) at(ev); });
  bar.addEventListener('pointerup', () => { drag = false; });
  $('#kImgB').addEventListener('change', ev => {
    IMG.before = ev.target.value === 'nasa' ? {t:'nasa', d:isoDay(e.t0 - DAY)} : {t:'esri'};
    IMG.views[0].setLayers(imgLayers(IMG.before)); imgLabels();
  });
  $('#kImgA').addEventListener('change', ev => {
    const v = ev.target.value;
    if (v === 'nasa') IMG.after = {t:'nasa', d:isoDay(nasaAfter), min:isoDay(e.t0)};
    else { const f = flights.find(x => 'noaa:' + x.d === v); IMG.after = {t:'noaa', d:f.d, layers:f.layers}; }
    IMG.go = -1; IMG.views[1].setLayers(imgLayers(IMG.after)); setFeats(); imgLabels();
  });
  // 3.3.4: step through the NOAA photo areas of the chosen day, zooming the view onto each one
  IMG.go = -1;
  $('#kImgGo').addEventListener('click', () => {
    if (IMG.after.t !== 'noaa') return;
    const L = IMG.after.layers; IMG.go = (IMG.go + 1) % L.length;
    imgFit(L[IMG.go].b, 30, 15);
    $('#kImgGoN').textContent = `Photo area ${IMG.go + 1} of ${L.length}`;
  });
  const step = n => {
    const k = IMG.after.t === 'nasa' ? IMG.after : IMG.before.t === 'nasa' ? IMG.before : null; if (!k) return;
    const t = Date.parse(k.d + 'T12:00:00Z') + n*DAY;
    if (t > today || t < e.t0 - 60*DAY || (k.min && t < Date.parse(k.min + 'T12:00:00Z'))) return;
    k.d = isoDay(t);
    IMG.views[k === IMG.after ? 1 : 0].setLayers(imgLayers(k)); imgLabels();
  };
  $('#kImgPrev').addEventListener('click', () => step(-1)); $('#kImgNext').addEventListener('click', () => step(1));
}
const padBox2 = b => { const p = padBox(b); return [p[0][0], p[0][1], p[1][0], p[1][1]]; };
// 3.3.2: every NOAA flight in the catalog, grouped into disasters, each opening the same before / after view. Lets past
// flights (e.g. last season's hurricanes) be viewed and tested when no current event has NOAA coverage.
function noaaGroups(){
  // 3.3.7: flights are grouped by place and date, never by folder: NOAA keeps several disasters in one shared folder (2026: the
  // Mississippi–Tennessee winter storm, Hawaii and Saipan). Each group is named by the listed disaster whose map position lies in
  // or near it, then by a single-disaster folder's name, otherwise by place.
  const L = ((P2.noaaImg && P2.noaaImg.layers) || []).slice().sort((a, b) => a.d.localeCompare(b.d)), groups = [];
  for (const x of L){
    const t = Date.parse(x.d + 'T12:00:00Z');
    // flights NOAA filed under different disasters (e.g. Helene and Milton, two weeks apart) are never merged
    let g = groups.find(g2 => t - g2.t1 < 14*DAY && bboxGap(g2.bbox, x.b) < 3 && (!x.ev || !g2.ev || g2.ev === x.ev));
    if (!g){ g = {t0:t, t1:t, bbox:x.b.slice(), days:new Set(), evs:new Set(), ev:x.ev || null}; groups.push(g); }
    if (!g.ev && x.ev) g.ev = x.ev;
    g.t1 = Math.max(g.t1, t); g.bbox = bboxUnion(g.bbox, x.b); g.days.add(x.d); if (x.ev) g.evs.add(x.ev);
  }
  const DIS = (P2.noaaImg && P2.noaaImg.disasters) || [];
  const place = (cx, cy) => {
    const c = CO.ready ? CO.list.find(k => k.bbox[0] <= cx && cx <= k.bbox[2] && k.bbox[1] <= cy && cy <= k.bbox[3]) : null;
    if (c) return `${c.name}, ${c.st}`;
    if (cx > 144 && cx < 147 && cy > 12 && cy < 21) return 'Guam / Northern Mariana Islands';
    if (cx > -68 && cx < -64 && cy > 17 && cy < 19) return 'Puerto Rico / U.S. Virgin Islands';
    if (cx > -161 && cx < -154 && cy > 18 && cy < 23) return 'Hawaii';
    return cy.toFixed(1) + '°, ' + cx.toFixed(1) + '°';
  };
  for (const g of groups){
    const cx = (g.bbox[0] + g.bbox[2])/2, cy = (g.bbox[1] + g.bbox[3])/2, b = g.bbox;
    const d = DIS.find(x => x.lat != null && x.lon >= b[0] - 1.5 && x.lon <= b[2] + 1.5 && x.lat >= b[1] - 1.5 && x.lat <= b[3] + 1.5 &&
      (!/\((\d{4})\)/.test(x.t) || x.t.includes('(' + new Date(g.t0).getUTCFullYear() + ')')));
    g.name = d ? d.t : g.evs.size === 1 ? [...g.evs][0] : `NOAA flights near ${place(cx, cy)}`;
  }
  // the same name twice (a long hurricane flown in two places): add where each group is
  const count = {}; for (const g of groups) count[g.name] = (count[g.name] || 0) + 1;
  for (const g of groups) if (count[g.name] > 1) g.name += ` — near ${place((g.bbox[0] + g.bbox[2])/2, (g.bbox[1] + g.bbox[3])/2)}`;
  return groups.sort((a, b) => b.t1 - a.t1);
}
async function openNoaaFlights(){
  openModal('NOAA aerial flights', '<p class="k-note">Loading the NOAA flight list…</p>');
  await loadNoaaImagery();
  const G = noaaGroups(), fmt = t => new Date(t).toLocaleDateString([], {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'});
  if (!G.length){ $('#kMBody').innerHTML = '<p class="k-empty">The NOAA flight list is not available right now. Try again later, or check Data source status.</p>'; return; }
  $('#kMBody').innerHTML = `<p class="k-note">Every disaster NOAA has photographed from the air since 2016, newest first. Open one to compare its aerial photos with
    the sharp satellite basemap. Photos appear when you zoom in. ${P2.noaaImg.generated ? 'List updated ' + esc(when(P2.noaaImg.generated)) + '.' : ''}</p>
    <div style="overflow:auto"><table class="k-tbl"><thead><tr><th>Disaster</th><th>Flown</th><th class="n">Flight days</th><th></th></tr></thead><tbody>
    ${G.map((g, i) => `<tr><td>${esc(g.name)}</td><td>${esc(fmt(g.t0))}${g.t1 > g.t0 ? ' – ' + esc(fmt(g.t1)) : ''}</td><td class="n">${g.days.size}</td>
      <td><button data-ng="${i}">Before / after</button></td></tr>`).join('')}</tbody></table></div>`;
  $$('#kMBody [data-ng]').forEach(b => b.addEventListener('click', () => {
    const g = G[+b.dataset.ng];
    openImagery({noaaBrowse:true, name:g.name, bbox:g.bbox, t0:g.t0, counties:new Map(), reports:[]});
  }));
}
function padBox(b){
  const w = Math.max(b[2] - b[0], .08), h = Math.max(b[3] - b[1], .06), cx = (b[0] + b[2])/2, cy = (b[1] + b[3])/2;
  return [[cx - w/2, cy - h/2], [cx + w/2, cy + h/2]];
}
function imgLayout(){
  if (!IMG) return;
  const pct = (IMG.x*100).toFixed(2) + '%';
  $('#kCmpB').style.clipPath = `inset(0 0 0 ${pct})`; $('#kCmpBar').style.left = pct;
}
function imgLabels(){
  if (!IMG) return;
  $('#kCmpL').textContent = 'Before: ' + imgLabel(IMG.before); $('#kCmpR').textContent = 'After: ' + imgLabel(IMG.after);
  const nk = IMG.after.t === 'nasa' ? IMG.after : IMG.before.t === 'nasa' ? IMG.before : null;
  $('#kImgGo').hidden = IMG.after.t !== 'noaa'; if (IMG.after.t !== 'noaa') $('#kImgGoN').textContent = '';
  $('#kImgNasaTip').hidden = !nk;   // 3.3.5: mention the ◀ ▶ arrows only when they are shown
  $('#kImgDay').hidden = !nk; if (nk) $('#kImgD').textContent = (nk === IMG.after ? 'After: ' : 'Before: ') + nasaSpan(nk);
  $('#kImgNote').textContent = IMG.after.t === 'noaa'
    ? `NOAA flew ${IMG.after.layers.length} strip${IMG.after.layers.length === 1 ? '' : 's'} here on ${IMG.after.d}. Cyan dashed boxes mark where the photos are; zoom in on one (or tap Go to photos) to see them. Outside the boxes the map is faded grey.`
    : `Event started ${when(IMG.e.t0)}.` + (IMG.after.t === 'nasa' && Date.now() - IMG.e.t0 < 5*DAY
      ? ' NASA usually posts satellite pictures 2–4 days after a pass, so the after side may still be dark for a very recent event.' : '');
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
  // 3.1: evacuation zones (California, Cal OES)
  const evz = demo ? src.evac : P2.evac && P2.evac.zones;
  for (const z of evz || []){
    const t = Math.min(z.first || z.upd || now, now);
    O.push({uid:'Z:' + z.state + ':' + z.id, src:'evacz', z, family:'evac', peril:z.status === 'shelter' ? 'shelter' : 'evac', kind:'zone', t0:t, t1:now, upd:t, stale:!!z.stale,
      bbox:z.bbox, geom:z.geom, counties:null, demo:!!demo});
  }
  // Phase 3: radar-estimated hail cells (MRMS MESH 24-hour maximum, 1 inch or more)
  const mesh = demo ? src.mesh : P2.mesh;
  if (mesh && (demo || !mesh.valid || now - mesh.valid < 6*3600000)){
    const t = mesh.valid || now;
    for (const f of mesh.cells || []){
      const p = f.properties;
      O.push({uid:'M:' + (p.id || hash(JSON.stringify(f.bbox))), src:'mesh', cell:f, family:'severe', peril:'hail', kind:'radar', t0:t, t1:t, upd:t,
        bbox:f.bbox || bboxOf(f.geometry), geom:f.geometry, maxIn:+p.max_in, areaMi:+p.area_mi2 || null, counties:null, demo:!!demo});
    }
  }
}

// ---------------------------------------------------------------- grouping
// Phase 2 rules: (1) different named systems (a storm, a fire incident) never merge; (2) a chain of storms stops growing
// once it would exceed the family's maximum span or duration, so a long squall line becomes several regional events;
// (3) watches, forecast river crests and outlooks add context to the overlapping event instead of enlarging it.
const watchLike = o => o.kind === 'watch' || o.src === 'rivfc';
// Keep chains of winter reports from carrying a warning into a different region.
function winterRegion(o){
  if (o.family !== 'winter') return '';
  const counts = new Map();
  for (const f of o.counties || []){
    const r = REGION_OF[STATE_FIPS[String(f).padStart(5,'0').slice(0,2)]];
    if (r) counts.set(r,(counts.get(r)||0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0] || REGION_OF[o.r?.state] || '';
}
const floodWatch = o => o.src === 'alert' && o.family === 'flood' && o.kind === 'watch';
function groupObservations(O){
  const winterRegions = O.map(winterRegion);
  const parent = O.map((_, i) => i);
  const attachOnly = o => o.src === 'mesh' || o.family === 'evac';     // joined to events afterwards, never by time span
  const comp = O.map(o => ({keys:o.key ? [o.key] : [], bbox:o.bbox, t0:attachOnly(o) ? Infinity : o.t0, t1:attachOnly(o) ? -Infinity : o.t1}));
  const find = i => { while (parent[i] !== i){ parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const unite = (a, b, rule) => {
    a = find(a); b = find(b); if (a === b) return;
    const A = comp[a], B = comp[b];
    if (winterRegions[a] && winterRegions[b] && winterRegions[a] !== winterRegions[b]) return;
    if (A.keys.length && B.keys.length && !A.keys.some(k => B.keys.includes(k))) return;        // two different named systems
    const bb = bboxUnion(A.bbox, B.bbox), k = Math.cos(((bb[1] + bb[3])/2)*Math.PI/180);
    if (rule.span && !A.keys.length && !B.keys.length && Math.max((bb[2] - bb[0])*k, bb[3] - bb[1]) > rule.span) return;
    if (rule.hrs && Math.max(A.t1, B.t1) - Math.min(A.t0, B.t0) > rule.hrs*3600000) return;
    winterRegions[a] = winterRegions[a] || winterRegions[b];
    parent[b] = a; A.keys = [...new Set(A.keys.concat(B.keys))]; A.bbox = bb; A.t0 = Math.min(A.t0, B.t0); A.t1 = Math.max(A.t1, B.t1);
  };
  const strong = o => !watchLike(o) && o.family !== 'outlook' && o.src !== 'mesh' && o.family !== 'evac';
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
  // Phase 3: radar hail cells join the nearest severe-storm group active within the 24-hour MESH window;
  // cells with no nearby storm group form their own events only when large or severe (MESH overestimates small hail).
  const meshIdx = []; O.forEach((o, i) => { if (o.src === 'mesh') meshIdx.push(i); });
  const loose = [];
  for (const i of meshIdx){
    const a = O[i]; let best = -1, bd = 1e9;
    for (const j of byFam.severe || []){ const b = O[j]; if (b.t1 < a.t1 - 24*3600000) continue; const d = bboxGap(a.bbox, b.bbox); if (d <= 0.35 && d < bd){ bd = d; best = j; } }
    if (best >= 0) unite(best, i, {}); else loose.push(i);
  }
  const keepLoose = loose.filter(i => O[i].maxIn >= 1.5 || O[i].areaMi >= 50);
  // 3.1: evacuation orders and zones join the closest event (any hazard) within about 25 miles that was active in the last 3 days
  const evacIdx = []; O.forEach((o, i) => { if (o.family === 'evac' && !watchLike(o)) evacIdx.push(i); });
  const strongIdx = []; O.forEach((o, i) => { if (strong(o)) strongIdx.push(i); });
  const evLoose = [];
  for (const i of evacIdx){
    const a = O[i]; let best = -1, bd = 1e9;
    if (a.stale){ evLoose.push(i); continue; }
    for (const j of strongIdx){ const b = O[j]; if (b.t1 < a.t1 - 72*3600000) continue; const d = bboxGap(a.bbox, b.bbox); if (d <= 0.35 && d < bd){ bd = d; best = j; } }
    if (best >= 0) unite(best, i, {}); else evLoose.push(i);
  }
  for (let x = 0; x < evLoose.length; x++) for (let y = x + 1; y < evLoose.length; y++)
    if (!!O[evLoose[x]].stale === !!O[evLoose[y]].stale && bboxGap(O[evLoose[x]].bbox, O[evLoose[y]].bbox) <= 0.5) unite(evLoose[x], evLoose[y], {});
  for (let x = 0; x < keepLoose.length; x++) for (let y = x + 1; y < keepLoose.length; y++)
    if (bboxGap(O[keepLoose[x]].bbox, O[keepLoose[y]].bbox) <= 0.5) unite(keepLoose[x], keepLoose[y], {});
  const meshKeep = new Set(meshIdx.filter(i => !loose.includes(i)).concat(keepLoose, evacIdx));
  const groups = new Map();
  O.forEach((o, i) => { if (!strong(o) && !meshKeep.has(i)) return; const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(o); });
  const evs = [...groups.values()].map(members => ({members}));
  // watches and forecast river crests attach to the strongest overlapping event of the same family; otherwise they stand alone
  for (const o of O.filter(watchLike)){
    // Keep the full watch footprint separate from local warnings and gauges.
    if (floodWatch(o)) continue;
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
  for (const o of O.filter(floodWatch)) evs.push({members:[o]});
  for (const o of O.filter(o => o.family === 'outlook')) evs.push({members:[o]});
  return evs;
}

// 3.2.2: one weather system often arrives as several events with the same name (warnings and watches from neighbouring NWS offices,
// snow or rain reports just beyond the grouping distance). Events of the same family and the same name that overlap in time and lie
// near each other (within these distances, in degrees) become one event. Severe storms, fires, quakes and named storms are not merged.
const MERGE_GAP = {winter:4, flood:2.5, freeze:4, highwind:3, heat:4};
function mergeLookalikes(evs, outlooks){
  for (let again = true; again;){
    again = false;
    find: for (let i = 0; i < evs.length; i++) for (let j = i + 1; j < evs.length; j++){
      const a = evs[i], b = evs[j], gap = MERGE_GAP[a.family];
      if (gap == null || a.family !== b.family || a.name !== b.name || !!a.demo !== !!b.demo) continue;
      if (a.isFloodWatch || b.isFloodWatch){
        if (!a.isFloodWatch || !b.isFloodWatch || a.active !== b.active) continue;
        if (!a.members.some(x => b.members.some(y => x.a.onset <= y.a.expires && y.a.onset <= x.a.expires && bboxGap(x.bbox,y.bbox) <= 0.65))) continue;
      }
      const t = FAMILY[a.family].t*3600000;
      if (a.t0 > b.t1 + t || b.t0 > a.t1 + t || bboxGap(a.bbox, b.bbox) > gap) continue;
      const ka = a.members.filter(m => m.key).map(m => m.key), kb = b.members.filter(m => m.key).map(m => m.key);
      if (ka.length && kb.length && !ka.some(k => kb.includes(k))) continue;
      evs[i] = assess({members:a.members.concat(b.members), related:a.related.concat(b.related)}, outlooks);
      evs.splice(j, 1); again = true; break find;
    }
  }
  return evs;
}

// ---------------------------------------------------------------- Phase 2: footprints per event
// 3.0.1 map colours: priority keeps red / orange / amber / grey. Hazard layers use hues that never repeat a priority colour:
// hail size = one cool ramp (radar or report-based), hurricane wind = violet (3.2.1; the ocean is teal), shaking = sand to brown, wildfire = hatched.
const HAIL_RAMP = [[0.75, '#a5d8ff'], [1, '#4dabf7'], [1.5, '#5c7cfa'], [2, '#9775fa'], [2.5, '#cc5de8'], [3, '#f06595']];
const hailColor = s => { let c = HAIL_RAMP[0][1]; for (const [v, col] of HAIL_RAMP) if (s >= v) c = col; return c; };
const HAIL_STEP = ['step', ['get','min_in'], HAIL_RAMP[0][1]].concat(HAIL_RAMP.slice(1).flat());
const shakeColor = v => v >= 7 ? '#9c6644' : v >= 6 ? '#c8a27c' : '#e6ccb2';
const WIND50 = '#e5dbff', WIND64 = '#9c36b5', FIRE = '#ff6b35';   // 3.2.1: violet, so it shows on the teal ocean
const mmiColor = v => (W.MMI[Math.max(0, Math.min(W.MMI.length - 1, W.mmiK(v) - 1))] || [0, '#ffd43b'])[1];
function buildFootprints(ev, M){
  const fps = [];
  // 3.1: evacuation zones. Not an impact footprint (no damage is implied): used for counties, people in zones and the map.
  const ez = M.filter(m => m.src === 'evacz');
  if (ez.length) fps.push({kind:'evac', noImpact:true, label:'Evacuation zones', basis:'Official (local authorities, via Cal OES)', basisShort:'evacuation zone', est:false,
    geom:{type:'MultiPolygon', coordinates:ez.flatMap(m => polysOf(m.geom))}, step:0.01, key:'evac:' + hash(ez.map(m => m.uid + ':' + m.z.status).join('|')), color:EVAC_COLOR.order});
  // Phase 3: radar-estimated hail swath (NOAA MRMS MESH, 24-hour maximum). When present it replaces the report-based estimate.
  const mc = M.filter(m => m.src === 'mesh');
  if (mc.length){
    const max = Math.max(...mc.map(m => m.maxIn));
    fps.push({kind:'mesh', label:'Radar-estimated hail swath (MESH 1″+)', basis:'Radar-estimated (NOAA MRMS MESH)', basisShort:'radar hail swath (estimated)', est:true, radar:true,
      geom:{type:'MultiPolygon', coordinates:mc.flatMap(m => polysOf(m.geom))}, step:0.02, key:'mesh:' + hash(mc.map(m => m.uid + ':' + m.maxIn).join('|')),
      max, color:meshColor(max), n:mc.length,
      valueAt:(x, y) => { let v = null; for (const m of mc) if (x >= m.bbox[0] && x <= m.bbox[2] && y >= m.bbox[1] && y <= m.bbox[3] && (v == null || m.maxIn > v) && inGeom([x, y], m.geom)) v = m.maxIn; return v; }});
  }
  // Estimated hail swath: corridors joining public hail reports of 1"+ (within 30 mi and 90 min), widened with hail size.
  // An estimate from reports, not radar: shown as "Estimated", never as surveyed damage.
  const hr = M.filter(m => m.src === 'lsr' && m.peril === 'hail' && m.r.mag >= 1).sort((a, b) => a.t0 - b.t0);
  if (hr.length && !mc.length){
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
      geom:s.sw50, step:0.1, key:'sw50:' + s.key + ':' + s.adv, color:WIND50});
    if (s.sw64) fps.push({kind:'hwind64', label:'Hurricane-force wind swath (64 kt / 74 mph+)', basis:'Estimated (NHC wind swath)', basisShort:'wind swath (estimated)', est:true,
      geom:s.sw64, step:0.1, key:'sw64:' + s.key + ':' + s.adv, color:WIND64});
  }
  // Earthquake strong-shaking area (USGS ShakeMap intensity VI and above)
  const qm = M.filter(m => m.src === 'quake').sort((a, b) => b.q.mag - a.q.mag)[0];
  const sh = qm && P2.shake.get(qm.q.id);
  if (sh && sh.polys.length){
    const strong = sh.polys.filter(p => p.v >= 6);
    if (strong.length) fps.push({kind:'shake', label:'Strong shaking area (intensity VI+)', basis:'Estimated (USGS ShakeMap)', basisShort:'ShakeMap VI+ (estimated)', est:true,
      geom:{type:'MultiPolygon', coordinates:strong.map(p => p.geom.coordinates)}, step:qm.q.mag >= 6.8 ? 0.04 : 0.02, key:'shake:' + qm.q.id + ':' + sh.t, color:shakeColor(6),
      valueAt:(x, y) => { let v = null; for (const p of sh.polys) if (x >= p.bbox[0] && x <= p.bbox[2] && y >= p.bbox[1] && y <= p.bbox[3] && (v == null || p.v > v) && inGeom([x, y], p.geom)) v = p.v; return v; }});
  }
  return fps;
}

// ---------------------------------------------------------------- event assessment
function assess(ev, outlooks){
  const M = ev.members, now = Date.now();
  ev.related = ev.related || [];
  const first = M.reduce((a, b) => (a.t0 <= b.t0 ? a : b));
  ev.family = M.find(m => m.kind !== 'watch' && m.family !== 'evac')?.family || M.find(m => m.kind !== 'watch')?.family || M[0].family;
  ev.demo = M.some(m => m.demo);
  const core = M.filter(m => m.src !== 'evacz' && m.src !== 'mesh' && m.family !== 'evac'), TM = core.length ? core : M;   // 3.1.1
  ev.t0 = Math.min(...TM.map(m => m.t0)); ev.t1 = Math.max(...M.map(m => m.t1)); ev.upd = Math.max(...M.map(m => m.upd || m.t1));
  ev.bbox = M.map(m => m.bbox).reduce(bboxUnion);
  ev.alerts = M.filter(m => m.src === 'alert'); ev.reports = M.filter(m => m.src === 'lsr');
  ev.surveys = M.filter(m => m.src === 'survey'); ev.rivers = M.filter(m => m.src === 'river');
  ev.quakes = M.filter(m => m.src === 'quake'); ev.fcst = M.filter(m => m.src === 'spc'); ev.mesh = M.filter(m => m.src === 'mesh');
  ev.evacZones = M.filter(m => m.src === 'evacz'); ev.evacAlerts = M.filter(m => m.src === 'alert' && m.family === 'evac');
  ev.perils = new Set(M.map(m => m.peril));
  if (ev.alerts.some(m => m.a.event === 'Severe Thunderstorm Warning' && m.a.hail >= 1)) ev.perils.add('hail');
  ev.active = ev.alerts.some(m => m.active) || ev.fcst.some(m => m.t1 > now) || M.some(m => m.src === 'nhc' || m.src === 'fire' || m.src === 'evacz');
  ev.relatedActive = ev.related.some(m => m.active);
  ev.damageReports = [...new Map(ev.reports.filter(m => m.damage).map(m => [m.uid, m])).values()];
  const dayKey = new Date(ev.t0).toISOString().slice(0, 10).replace(/-/g, '');
  const code = {evac:'EVC', severe:'SVR', flood:'FLD', winter:'WIN', freeze:'FRZ', tropical:'TRP', highwind:'WND', heat:'HET', wildfire:'FIR', quake:'EQK', outlook:'OTL'}[ev.family] || 'EVT';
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
    } else if (m.src === 'nhc' || m.src === 'fire' || m.src === 'mesh' || m.src === 'evacz'){
      // counties come from the mapped footprint below (fire perimeter, wind swath); the forecast cone is context only
    } else if (m.lon != null && CO.ready) add(countyAt(m.lon, m.lat), null, m.src === 'quake' ? 'epicenter' : m.src === 'river' ? 'river gauge' : 'storm report');
  }
  // ---- Phase 2: estimated and surveyed footprints → impact area, counties, population, housing units
  ev.reports = ev.reports || []; ev.surveys = ev.surveys || [];
  ev.evacPop = ev.evacHu = ev.evacArea = null;
  const fps = ev.footprints = buildFootprints(ev, M);
  const fpCounty = new Map();
  for (const fp of fps){
    analyzeFootprint(fp);
    if (fp.noImpact){                                // evacuation zones: counties and people in zones, never impact area
      ev.evacPop = fp.pop; ev.evacHu = fp.hu; ev.evacArea = fp.areaMi;
      for (const r of fp.counties.values()) if (!counties.has(r.c.fips)) counties.set(r.c.fips, {c:r.c, area:r.area, basis:'evacuation zone'});
      continue;
    }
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
  // 3.1 evacuations
  const ezc = st => ev.evacZones.filter(m => m.z.status === st && !m.stale).length;
  const staleZ = ev.evacZones.filter(m => m.stale);
  const evOrders = ezc('order') + ev.evacAlerts.filter(m => m.peril === 'evac').length, evShelter = ezc('shelter') + ev.evacAlerts.filter(m => m.peril === 'shelter').length;
  ev.evacOrders = evOrders;
  if (ev.evacZones.length || ev.evacAlerts.length){
    const parts = [evOrders && `${evOrders} evacuation order${evOrders > 1 ? 's' : ''}`, ezc('warning') && `${ezc('warning')} evacuation warning zone${ezc('warning') > 1 ? 's' : ''}`,
      evShelter && `${evShelter} shelter-in-place`, ezc('advisory') && `${ezc('advisory')} advisory zone${ezc('advisory') > 1 ? 's' : ''}`,
      staleZ.length && `${staleZ.length} long-standing zone${staleZ.length > 1 ? 's' : ''} (record unchanged since ${new Date(Math.min(...staleZ.map(m => m.z.upd))).toLocaleDateString()}; may be outdated)`].filter(Boolean);
    S.evac = {v:parts.join(', '), unit:'', ev:'Official (local authorities)', label:'Evacuations'};
  }
  const meshFp = fpOf('mesh');
  if (meshFp){
    S.mesh = {v:Math.round(meshFp.max*100)/100, unit:'in', ev:'Radar-estimated (MRMS MESH)', label:'Radar-estimated maximum hail'};
    S.meshSwath = {v:fmtMi(meshFp.areaMi), unit:'mi²', ev:'Radar-estimated, 1″ or larger', label:'Radar hail swath'};
  }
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
    : P.has('hail') && ((S.hail && S.hail.v >= 1.5) || (S.mesh && S.mesh.v >= 1.5)) ? 'hail'
    : ev.family === 'severe' ? ((S.hail || S.mesh) && (!S.gust || (S.hail || S.mesh).v >= 1.25) ? 'hail' : 'wind')
    : ev.family === 'winter' ? (P.has('ice') ? 'ice' : 'snow') : ev.family === 'tropical' ? (P.has('surge') && !P.has('hurricane') ? 'surge' : 'hurricane')
    : ev.family === 'highwind' ? 'wind' : ev.family === 'quake' ? 'quake' : [...P][0];
  ev.damageChars.sort((a, b) => (b === ev.primary) - (a === ev.primary));

  // ---- lifecycle
  const landSwath = ev.footprints.some(f => (f.kind === 'hwind50' || f.kind === 'hwind64') && f.areaMi > 0);
  const stage = ev.surveys.length ? 5 : ev.damageReports.length ? 4 : (ev.reports.length || ev.rivers.length || ev.quakes.length || ev.fires.length || ev.mesh.length || landSwath) ? 3 : ev.alerts.length ? 2 : 1;
  ev.stage = ev.family === 'evac' ? Math.max(stage, 2) : stage;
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
    snow:ev.alerts.some(m => m.a.event === 'Blizzard Warning' && (m.active || !ev.active)) ? 'Blizzard' : 'Winter storm', ice:'Ice storm',
    freeze:ev.alertTypes.some(t => /Extreme Cold|Wind Chill/.test(t)) ? 'Extreme cold' : 'Hard freeze',
    hurricane:ev.alertTypes.includes('Hurricane Warning') ? 'Hurricane' : 'Tropical storm', surge:'Storm surge',
    heat:'Extreme heat', wildfire:'Wildfire', evac:'Evacuations', shelter:'Shelter in place', quake:ev.quake ? 'M' + ev.quake.mag.toFixed(1) + ' earthquake' : 'Earthquake'
  }[ev.primary] || FAMILY[ev.family].label;
  const topFire = ev.fires.slice().sort((a, b) => b.fire.acres - a.fire.acres)[0];
  const fireName = topFire && (/\b(fire|complex)$/i.test(topFire.fire.name) ? topFire.fire.name : topFire.fire.name + ' Fire');
  ev.isFloodWatch = M.every(floodWatch);
  ev.name = ev.isFloodWatch ? `${ev.region} — Flood watch` : storm ? `${storm.kind.replace('Major hurricane', 'Hurricane')} ${storm.name} — ${ev.region}`
    : topFire ? `${fireName}${ev.fires.length > 1 ? ' + ' + (ev.fires.length - 1) + ' more' : ''} — ${topFire.fire.state || ev.region}`
    : M.every(watchLike) && M.some(m => m.src === 'rivfc') ? `${ev.region} — River flooding forecast`
    : ev.family === 'outlook' ? `${ev.region} — Severe storm risk` : M.every(m => m.src === 'mesh') ? `${ev.region} — Radar-estimated hail`
    : ev.family === 'evac' ? `${ev.evacZones[0] && ev.evacZones[0].z.county ? ev.evacZones[0].z.county.replace(/ County$/i, '').replace(/\b\w+/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) + ' County, ' + ev.evacZones[0].z.state : ev.region} — ${ev.evacOrders ? 'Evacuation orders' : M.every(m => m.stale) ? 'Long-standing evacuation zones' : 'Evacuations'}`
    : ev.family === 'quake' && ev.quake
    ? `${ev.quake.place.replace(/^\d+ km [NSEW]+ of /, '')} — ${pname}` : `${ev.region} — ${pname}`;
  ev.type = ev.isFloodWatch ? 'Flood watch' : ev.family === 'outlook' ? 'Forecast threat · ' + S.outlook.v : DAMAGE[ev.primary] ? DAMAGE[ev.primary].label : FAMILY[ev.family].label;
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
      // radar-estimated hail (MESH) counts at 85% of the same report size: MESH tends to overestimate ground hail
      const mesh = S.mesh ? .85*interp(S.mesh.v, [[0.75, .15], [1, .3], [1.75, .55], [2.5, .8], [3, .92], [4, 1]]) : null;
      sev = max(hail, gust, efv, tor, dmgT, mesh, ev.alerts.length ? .3 : null, ev.reports.length ? .25 : null);
      why.sev = 'Hail size (reported, or radar-estimated MESH at 85%), wind gusts, tornado reports/warnings/threat tags and surveyed EF rating (highest applies)'; break;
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
    case 'evac': sev = ev.members.every(m => m.stale) ? .15 : max(ev.evacOrders ? .75 : null, S.evac && /shelter-in-place/.test(S.evac.v) ? .6 : null, S.evac ? .45 : null);
      why.sev = 'Evacuation orders (highest), shelter-in-place, then evacuation warnings and advisories issued by local officials'; break;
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
  if (ev.evacOrders) x = Math.max(x == null ? 0 : x, .9);           // officials ordering evacuations signals expected harm
  f.esc = x; why.esc = 'Active warnings, recent reports, emergencies, evacuation orders, active watches nearby and higher SPC risk over the area';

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
  const observed = ev.reports.length || ev.mesh.length || ev.surveys.length || ev.rivers.length || ev.quakes.length || ev.fires.length || (ev.storm && ev.footprints.length);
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
  if (ev.footprints && ev.footprints.some(f => f.kind === 'mesh')) r.push('Review the radar-estimated hail swath; compare it with public hail reports.');
  if (ev.footprints && ev.footprints.some(f => f.kind === 'hail')) r.push('Review the estimated hail swath; confirm against later radar and survey data.');
  if (ev.fires && ev.fires.length) r.push('Review the mapped fire perimeter and containment updates.');
  if (ev.storm) r.push('Review the forecast cone and wind swath as each NHC advisory updates.');
  if (ev.footprints && ev.footprints.some(f => f.kind === 'shake')) r.push('Review the ShakeMap strong-shaking footprint.');
  if (ev.rivfc && ev.rivfc.length) r.push('Monitor forecast river crests.');
  if (ev.active && ev.family !== 'outlook') r.push('Review updated event footprint as warnings change.');
  return [...new Set(r)];
}

// ---------------------------------------------------------------- engine run
let EVENTS = [], lastBuild = 0, buildTimer = null, trackReady = false;
try { localStorage.removeItem('cat.prev'); } catch (e) {}      // 2.x "new/escalated" memory, replaced by the event history register
const answered = k => W.SRC[k] && (W.SRC[k].everOk || W.SRC[k].ok === false);
function feedsReady(){
  if (C.demo) return CO.ready;
  return ['alerts', 'lsr', 'quakes', 'spc1', 'nhc', 'fires', 'rivfc', 'mesh'].every(answered) && (CO.ready || CO.failed) && (CO.pop || W.SRC.census)
    && W.dmgHours === C.period && !W.dmgLoading && !!W.dmg.time;
}
function rebuild(){
  clearTimeout(buildTimer);
  buildTimer = setTimeout(() => {
    try {
      if (!C.demo) archiveAlerts();
      const O = buildObservations(C.demo);
      const outlooks = O.filter(o => o.src === 'spc');
      if (!C.demo) for (const o of O) if (o.src === 'quake' && SHAKE_MIN(o.q)) loadShake(o.q);
      if (CO.ready) for (const o of O) if (o.counties == null && o.lon != null){ const c = countyAt(o.lon, o.lat); o.counties = c ? [c.fips] : []; }
      const evs = mergeLookalikes(groupObservations(O).map(e => assess(e, outlooks)), outlooks);
      const now = Date.now(), ready = feedsReady();
      // Phase 3: history register, escalation tracking and CAT alerts. Until every core feed has answered once in this
      // session the run only records a baseline, so partially loaded data is never reported as escalation or as an alert.
      trackEvents(evs, now, !trackReady);
      // Feed updates can replace the first bulletin and change the event ID.
      if (detailOpen && selId && !evs.some(e=>e.id === selId)){
        const previous = EVENTS.find(e=>e.id === selId);
        const next = previous && evs.filter(e=>e.family === previous.family &&
          e.isFloodWatch === previous.isFloodWatch && e.region === previous.region &&
          ((previous.recId && previous.recId === e.recId) || e.members.some(m=>previous.members.some(p=>p.uid === m.uid))));
        if (next?.length === 1) selId = next[0].id;
        else { clearEventSelection(); infoToast('Event updated. Select a current event.'); }
      }
      EVENTS = evs; lastBuild = now;
      if (trackReady) evaluateAlerts(evs, now);
      if (ready) trackReady = true;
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
const DEMO_P2 = {storms:[], fires:[], rivfc:[], mesh:null, evac:[], roads:null};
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
  // Radar-estimated hail (MESH): a cell over the Wichita demonstration hail event and a standalone cell in Oklahoma
  const mcell = (id, g, max) => ({type:'Feature', geometry:{type:'Polygon', coordinates:g.coordinates}, properties:{kind:'cell', id, max_in:max, area_mi2:Math.round(geomArea(g))}, bbox:bboxOf(g)});
  const c1 = ell(-97.32, 37.74, .42, .11, .45), c2 = ell(-98.1, 35.45, .3, .08, .5);
  DEMO_P2.mesh = {valid:now - 20*60000, cells:[mcell('DEMO-M1', c1, 2.6), mcell('DEMO-M2', c2, 1.8)],
    bands:[[1, 1, 1], [1.5, .8, .7], [2, .55, .45], [2.5, .3, .25]].map(([v, kx, ky]) => ({type:'Feature', properties:{kind:'band', min_in:v},
      geometry:{type:'MultiPolygon', coordinates:[ell(-97.32, 37.74, .42*kx, .11*ky, .45).coordinates].concat(v <= 1.5 ? [ell(-98.1, 35.45, .3*kx, .08*ky, .5).coordinates] : [])}}))};
  // Evacuation zones next to the demonstration wildfire (order + warning)
  const fb = bboxOf(fire.geometry), fcx = (fb[0] + fb[2])/2, fcy = (fb[1] + fb[3])/2;
  const ez = (id, st, g, nm) => ({id, status:st, raw:EVAC_NAME[st], name:nm, county:'Demonstration County', city:'Demo Town', type:'Wildfire', info:'DEMONSTRATION ZONE',
    upd:now - 40*60000, geom:g, bbox:bboxOf(g), state:'CA', src:'Demonstration'});
  DEMO_P2.evac = [ez('DEMO-Z1', 'order', ell(fcx + .12, fcy + .05, .1, .06, .3), 'DEMO Zone 1'), ez('DEMO-Z2', 'warning', ell(fcx + .3, fcy + .08, .14, .08, .3), 'DEMO Zone 2')];
  DEMO_P2.storms = [storm]; DEMO_P2.fires = [fire];
  // Road closures: storm-related near the demonstration wildfire and hurricane, construction and an incident elsewhere
  const rd = (id, st, cause, full, coords, road, desc) => ({type:'Feature', geometry:coords.length > 1 ? {type:'LineString', coordinates:coords} : {type:'Point', coordinates:coords[0]},
    properties:{id:'DEMO:' + id, st, cause, full:full ? 1 : 0, road, dir:'Both directions', county:'Demonstration County', sub:'DEMONSTRATION', desc:'DEMONSTRATION. ' + desc,
      start:new Date(now - 6*h).toISOString(), end:null, upd:new Date(now - 20*60000).toISOString(), src:'Demonstration', at:coords[Math.floor(coords.length/2)]}});
  DEMO_P2.roads = {time:now, generated:now - 10*60000, states:{CA:{name:'Demonstration', ok:true, count:2}, LA:{name:'Demonstration', ok:true, count:2}, KS:{name:'Demonstration', ok:true, count:1}},
    feats:[rd('R1', 'CA', 'weather', true, [[fcx - .05, fcy - .1], [fcx + .08, fcy - .02], [fcx + .2, fcy + .02]], 'DEMO SR 70', 'Road closed, wildfire'),
      rd('R2', 'CA', 'weather', false, [[fcx + .35, fcy - .12]], 'DEMO SR 32', 'One lane closed, downed trees'),
      rd('R3', 'LA', 'weather', true, [[-90.3, 29.55], [-90.15, 29.62], [-90.05, 29.7]], 'DEMO LA 1', 'Road closed, flooding'),
      rd('R4', 'LA', 'incident', true, [[-91.1, 30.45]], 'DEMO I-10 ramp', 'Ramp closed, crash'),
      rd('R5', 'KS', 'construction', true, [[-97.45, 37.6], [-97.38, 37.62]], 'DEMO K-96', 'Road closed for bridge replacement')]};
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
let eventListMode = 'monitor';
const listFilterKeys = ['priority','peril','region','state','status','sort','limit'];
const savedListFilters = {};

/* Independent three-day forecast shortlist. Forecast impact categories are not observed CAT scores. */
const THREAT_MAX = 4, THREAT_HOUR = 3600000;
const threatFeed = {winter:null,flood:null};
let threatLoading = null, threatAttempt = 0, shownThreats = [];
const threatConfig = {
  winter:{base:'outlooks/wpc_wssi', offset:0, where:"impact IN ('MODERATE','MAJOR','EXTREME')", title:'Winter storm impacts', source:'NOAA WPC Winter Storm Severity Index', url:'https://www.wpc.ncep.noaa.gov/wwd/wssi/wssi.php',
    ranks:{MODERATE:2,MAJOR:3,EXTREME:4}},
  flood:{base:'hazards/wpc_precip_hazards', offset:-1, where:'dn >= 2', title:'Excessive rainfall / flash flooding', source:'NOAA WPC Excessive Rainfall Outlook', url:'https://www.wpc.ncep.noaa.gov/qpf/excessive_rainfall_outlook_ero.php',
    ranks:{2:2,3:3,4:4}}
};
function threatDate(v){
  if (v == null || v === '') return NaN;
  if (typeof v === 'number') return v > 1e11 ? v : NaN;
  const str=String(v).trim(), z=str.match(/^(\d{1,2})(?::?(\d\d))?Z\s+(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/i);
  if(z) return Date.UTC(+z[3],+z[4]-1,+z[5],+z[1],+(z[2]||0));
  const m=str.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)?$/);
  if(m) return Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+(m[5]||0));
  return Date.parse(str.replace(/ UTC$/i,'Z').replace(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d(?::\d\d)?)$/,'$1T$2Z'));
}
function threatWindow(start,end,now){
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end>now&&start<now+72*THREAT_HOUR;
}
function forecastParts(features,kind,day,now){
  const c=threatConfig[kind], out=[];
  for(const f of features||[]){
    const p=f.properties||{}, start=threatDate(p.start_time), end=threatDate(p.end_time), issued=threatDate(p.issue_time);
    const category=kind==='winter'?String(p.impact||'').toUpperCase():String(p.dn);
    const rank=c.ranks[category];
    if(!rank||!threatWindow(start,end,now)||!Number.isFinite(issued)||issued>now+THREAT_HOUR||issued<now-36*THREAT_HOUR) continue;
    for(const poly of polysOf(f.geometry)){
      const geom={type:'Polygon',coordinates:poly}, area=geomArea(geom);
      // Exclude tiny isolated pockets of moderate winter weather, but retain major/extreme areas.
      if(!Number.isFinite(area)||area<(kind==='winter'&&rank===2?100:5)) continue;
      out.push({kind,day,start,end,issued,rank,category,geom,bbox:bboxOf(geom),area,source:c.source,url:c.url,title:c.title});
    }
  }
  return out;
}
function loadThreatForecasts(force=false){
  if(C.demo||threatLoading||(!force&&Date.now()-threatAttempt<15*60000)) return threatLoading||Promise.resolve();
  threatAttempt=Date.now();
  threatLoading=Promise.all(Object.entries(threatConfig).map(async ([kind,c])=>{
    const outcome=await Promise.allSettled([1,2,3].map(async day=>{
      const url='https://mapservices.weather.noaa.gov/vector/rest/services/'+c.base+'/MapServer/'+(day+c.offset)+'/query?'+new URLSearchParams({where:c.where,outFields:'impact,dn,start_time,end_time,issue_time'.split(',').filter(x=>kind==='winter'?x!=='dn':x!=='impact').join(','),returnGeometry:'true',outSR:'4326',maxAllowableOffset:'0.025',geometryPrecision:'3',f:'geojson'});
      const j=await getJSON(url);
      if(!fcOK(j)||j.exceededTransferLimit||j.properties?.exceededTransferLimit) throw Error('Incomplete forecast response');
      const pieces=forecastParts(j.features,kind,day,Date.now());
      // Nonempty data with wholly unparseable validity fields is a feed failure, not a quiet forecast.
      if(j.features.length&&!j.features.some(f=>Number.isFinite(threatDate(f.properties?.start_time))&&Number.isFinite(threatDate(f.properties?.end_time))&&Number.isFinite(threatDate(f.properties?.issue_time)))) throw Error('Unrecognized forecast dates');
      return pieces;
    }));
    const parts=outcome.flatMap(r=>r.status==='fulfilled'?r.value:[]);
    const complete=outcome.every(r=>r.status==='fulfilled');
    threatFeed[kind]={parts,time:Date.now(),complete};
    W.srcMark(kind==='winter'?'wpcwinter':'wpcflood',complete,complete?null:Error('One or more forecast days unavailable'),complete?Date.now():undefined);
  })).finally(()=>{threatLoading=null; if(CAT.active&&eventListMode==='developing') render();});
  return threatLoading;
}
function spcForecastParts(now){
  const result=[];
  for(const day of [1,2,3]){
    if(W.SRC['spc'+day]?.ok===false) continue;
    const j=W.spc[day];
    for(const f of j?.features||[]){
      const p=f.properties||{}, rank={SLGT:2,ENH:3,MDT:4,HIGH:5}[p.LABEL];
      const start=threatDate(p.VALID),end=threatDate(p.EXPIRE),issued=threatDate(p.ISSUE);
      if(!rank||!threatWindow(start,end,now)||!Number.isFinite(issued)||issued<now-36*THREAT_HOUR||issued>now+THREAT_HOUR) continue;
      for(const poly of polysOf(f.geometry)){
        const geom={type:'Polygon',coordinates:poly},area=geomArea(geom);
        if(area>=5)result.push({kind:'severe',day,start,end,issued,rank,category:p.LABEL,geom,bbox:bboxOf(geom),area,source:'NOAA Storm Prediction Center',url:'https://www.spc.noaa.gov/products/outlook/',title:'Severe thunderstorm risk'});
      }
    }
  }
  return result;
}
function threatGroups(parts){
  const groups=[];
  for(const p of parts.slice().sort((a,b)=>b.area-a.area)){
    const g=groups.find(g=>g.kind===p.kind&&g.parts.some(q=>bboxGap(q.bbox,p.bbox)<=1.0&&p.start<=q.end+THREAT_HOUR&&q.start<=p.end+THREAT_HOUR)&&(()=>{
      const b=bboxUnion(g.bbox,p.bbox);return b[2]-b[0]<=17&&b[3]-b[1]<=12;
    })());
    if(g){g.parts.push(p);g.bbox=bboxUnion(g.bbox,p.bbox);g.rank=Math.max(g.rank,p.rank);g.start=Math.min(g.start,p.start);g.end=Math.max(g.end,p.end);g.area+=p.area;}
    else groups.push({...p,parts:[p]});
  }
  return groups;
}
function threatLabel(t){
  const top=t.parts.reduce((a,b)=>a.rank>=b.rank?a:b);
  return t.kind==='winter'?top.category.charAt(0)+top.category.slice(1).toLowerCase()+' impacts':
    t.kind==='flood'?({2:'Slight',3:'Moderate',4:'High'}[top.category]+' flash flood risk'):
    ({SLGT:'Slight',ENH:'Enhanced',MDT:'Moderate',HIGH:'High'}[top.category]+' severe risk');
}
function threatLocation(t){
  const states=[...new Set(t.parts.flatMap(p=>outlookStates(p.geom)))];
  const regions=[...new Set(states.map(st=>REGION_OF[st]).filter(Boolean))];
  if(regions.length) return {region:regions.slice(0,2).join(' / '),states};
  const x=(t.bbox[0]+t.bbox[2])/2,y=(t.bbox[1]+t.bbox[3])/2;
  return {region:x>-80?(y>=39?'Northeast':'East Coast'):x>-95?(y>=38?'Midwest':'South'):x>-110?'Central U.S.':'Western U.S.',states};
}
function threatShortlist(now=Date.now()){
  const parts=C.demo?[]:[...Object.values(threatFeed).flatMap(f=>f&&now-f.time<3*THREAT_HOUR?f.parts:[]),...spcForecastParts(now)].filter(p=>threatWindow(p.start,p.end,now));
  const groups=threatGroups(parts).map(t=>({...t,...threatLocation(t),label:threatLabel(t)}));
  // Only significant real future-onset watches/warnings; do not recycle an ongoing event or an un-timed river forecast.
  const upcoming=EVENTS.filter(e=>!e.historical&&e.score>=40).flatMap(e=>{
    const alerts=[...(e.alerts||[]),...(e.related||[])].filter(m=>m.active&&m.a&&m.a.onset>now&&threatWindow(m.a.onset,m.a.expires,now)&& /Watch|Warning/.test(m.a.event));
    if(!alerts.length) return [];
    const bb=alerts.map(m=>m.bbox).reduce(bboxUnion);
    if(groups.some(g=>g.kind===(e.family==='outlook'?'severe':e.family)&&bboxGap(g.bbox,bb)<1.5))return [];
    return [{kind:e.family,event:e,region:e.region,states:e.states,title:alerts[0].a.event,source:'National Weather Service',rank:e.score>=80?4:e.score>=65?3:2,area:0,bbox:bb,start:Math.min(...alerts.map(m=>m.a.onset)),end:Math.max(...alerts.map(m=>m.a.expires)),label:'Upcoming official alert',alerts}];
  });
  const sorted=groups.concat(upcoming).sort((a,b)=>b.rank-a.rank||b.area-a.area||a.start-b.start);
  const result=[];
  for(const t of sorted){
    if(result.some(g=>g.kind===t.kind&&bboxGap(g.bbox,t.bbox)<1.0&&t.start<=g.end&&g.start<=t.end))continue;
    result.push(t);if(result.length===THREAT_MAX)break;
  }
  return result;
}
function renderThreatList(){
  shownThreats=threatShortlist();
  const L=$('#kList'), now=Date.now();
  const unavailable=Object.entries(threatFeed).filter(([k,f])=>!f||!f.complete||now-f.time>=3*THREAT_HOUR).map(([k])=>k==='winter'?'winter impact':'rainfall');
  const spcMissing=[1,2,3].some(d=>!W.SRC['spc'+d]?.everOk||W.SRC['spc'+d]?.ok===false);
  if(spcMissing)unavailable.push('severe weather');
  const gap=unavailable.length?'<div class="k-empty" style="font-size:.85em">'+esc((threatLoading?'Updating forecast feeds: ':'Forecast coverage incomplete: ')+unavailable.join(', ')+'.')+'</div>':'';
  L.innerHTML='<div class="k-empty" style="padding:.6em">Next 72 hours · up to '+THREAT_MAX+' significant threats · forecast risks, not observed damage</div>'+shownThreats.map((t,i)=>{
    const k=t.rank>=4?'crit':t.rank===3?'high':'elev', early=Math.max(now,t.start);
    const timing=when(early)+' – '+when(Math.min(t.end,now+72*THREAT_HOUR));
    return '<button class="k-ev pc-'+k+'" data-threat="'+i+'" role="listitem"><span class="bar"></span><span class="nm">'+esc(t.region+' — '+t.title)+'</span><span class="sc"><span>'+esc(t.label)+'</span></span><span class="sub">'+esc(t.states.join(', ')||t.region)+'</span><span class="sub">'+esc(timing)+'</span><span class="k-tags" style="grid-column:2/4"><span class="k-tag">'+esc(t.source)+'</span></span></button>';
  }).join('')+(!shownThreats.length?'<div class="k-empty">'+(threatLoading?'Checking forecast outlooks…':unavailable.length?'No significant threats found in available forecast data. Missing feeds prevent a complete assessment.':'No significant threats identified in the next 72 hours.')+'</div>':'')+gap;
}
// Map framing is regional; the outlined polygons remain the actual forecast footprint.
const THREAT_REGION_BOUNDS={'Northeast':[-80.6,38.7,-66.8,47.6],'Mid-Atlantic':[-83.8,36.4,-74.5,40.2],'Great Lakes':[-92.9,36.8,-80.4,49.1],'Southeast':[-92,24.3,-75,39.3],'Central Plains':[-104.2,36.8,-89,43.7],'Northern Plains':[-104.2,42.4,-89.2,49.1],'South Central':[-106.7,25.7,-88.7,37.2],'Rockies':[-117.3,36.8,-102,49.1],'Southwest':[-120.1,31.2,-102.9,42.1],'West Coast':[-125,32.4,-114,49.1]};
function threatViewBounds(t){
  return t.region.split(' / ').map(r=>THREAT_REGION_BOUNDS[r]).filter(Boolean).reduce(bboxUnion,t.bbox);
}
function threatCoverage(now){
  const gaps=Object.entries(threatFeed).filter(([k,f])=>!f||!f.complete||now-f.time>=3*THREAT_HOUR).map(([k])=>k==='winter'?'WPC winter impacts':'WPC excessive rainfall');
  if([1,2,3].some(d=>!W.SRC['spc'+d]?.everOk||W.SRC['spc'+d]?.ok===false))gaps.push('SPC severe weather');
  return gaps.length?'Forecast coverage incomplete: '+gaps.join(', ')+'. Other threats may be present.':'Winter, excessive rainfall and severe weather outlook feeds available; only the significant forecast shortlist is shown.';
}
function threatImpactText(t){
  if(t.kind==='winter')return 'Possible CAT concerns: hazardous travel and access restrictions; depending on the mix of snow, ice, wind and cold, outages, frozen pipes or snow/ice loading may occur. WSSI is a forecast impact index, not a snowfall or ice accumulation forecast.';
  if(t.kind==='flood')return 'Possible CAT concerns: flash flooding, water intrusion, road closures and delayed access to affected properties. An outlook is not a prediction of flooding at a specific property.';
  if(t.kind==='severe'||t.kind==='outlook')return 'Possible CAT concerns: damaging winds, hail or tornadoes where supported by local forecasts, with potential roof, siding, tree and utility damage.';
  return 'Monitor official local forecasts for expected conditions, access restrictions and potential property impacts.';
}
function threatPeriodLines(t,a,b){
  const parts=(t.parts||[]).filter(p=>p.start<b&&p.end>a);
  if(!parts.length&&!t.event)return [];
  if(t.event&&!(t.start<b&&t.end>a))return [];
  const label=parts.length?threatLabel({...t,parts}):t.label;
  const states=parts.length?threatLocation({...t,parts,bbox:parts.map(p=>p.bbox).reduce(bboxUnion)}).states:t.states;
  const start=Math.max(a,parts.length?Math.min(...parts.map(p=>p.start)):t.start);
  const end=Math.min(b,parts.length?Math.max(...parts.map(p=>p.end)):t.end);
  return [t.region+' — '+t.title+': '+label+'; '+(states.length?'forecast areas in '+states.join(', '):'see mapped footprint')+'. '+when(start)+' – '+when(end)+'.'];
}
function threatOutlookSection(threats,now){
  return {h:'Developing threats',sub:['Next 24 hours','24 to 48 hours','48 to 72 hours'].map((name,i)=>{
    const lines=threats.flatMap(t=>threatPeriodLines(t,now+i*24*THREAT_HOUR,now+(i+1)*24*THREAT_HOUR));
    return [name,lines.length?lines:['No shortlisted threat identified in available forecast data for this period.']];
  }),note:threatCoverage(now)+' Forecast categories indicate possible impacts, not verified damage or CAT event scores.'};
}
function threatRelatedAlerts(t,now){
  const family=t.kind==='outlook'?'severe':t.kind;
  const candidates=t.event?t.alerts:EVENTS.filter(e=>e.family===family).flatMap(e=>[...(e.alerts||[]),...(e.related||[])]);
  const match=[...new Map((candidates||[]).filter(m=>m.active&&m.a&&m.bbox&&m.a.family===family&&m.a.expires>Math.max(now,t.start)&&m.a.onset<t.end&&bboxGap(m.bbox,t.bbox)===0).map(m=>[m.a.id,m])).values()];
  return match.sort((a,b)=>b.a.sent-a.a.sent).slice(0,5).map(m=>{
    const a=m.a, p=(W.alerts||[]).find(f=>(f.properties?.id||f.id||f.properties?.['@id'])===a.id)?.properties;
    const description=String(p?.description||'').replace(/\s+/g,' ').trim();
    const detail=description?description.slice(0,1400)+(description.length>1400?'…':''):(a.headline||'');
    return a.event+' — '+(a.area||a.sender)+'. '+when(a.onset)+' – '+when(a.expires)+'. '+detail;
  });
}
function buildThreatBriefing(threats=threatShortlist(),single=false){
  const now=Date.now(), sections=[threatOutlookSection(threats,now)];
  if(threats.length){
    sections.push({h:'Forecast impact and claims readiness',b:threats.map(t=>t.region+' — '+t.title+': '+threatImpactText(t))});
    const alerts=[...new Set(threats.flatMap(t=>threatRelatedAlerts(t,now).map(line=>t.region+': '+line)))];
    sections.push({h:'Related official local forecasts and alerts',b:alerts.length?alerts:['No overlapping matching active NWS alerts with available geometry and timing were found. Local details may not yet be issued.'],note:'Alert geography is matched using overlapping bounds and valid times; each alert applies only to its named local areas.'});
    sections.push({h:'Forecast sources and validity',b:threats.map(t=>t.region+' — '+t.source+'. '+(t.parts?'Latest selected outlook issued '+when(Math.max(...t.parts.map(p=>p.issued)))+'. ':'')+(t.url||'https://www.weather.gov/'))});
  }
  sections.push({h:'Recommended CAT actions',b:['Monitor forecast changes, local watch and warning issuance, and utility and road access data. Review staffing and exposure in the actual forecast footprint as warranted.']});
  return {title:single?threats[0].region+' — '+threats[0].title+' Forecast Briefing':'72-Hour Developing Threats Briefing',when:now,demo:C.demo,period:'next 72 hours',forecast:true,emailBounds:single?threatViewBounds(threats[0]).map((v,i)=>v+(i<2?-.2:.2)):null,emailRegion:single?threats[0].region:null,forecastSources:[...new Map(threats.filter(t=>t.url).map(t=>[t.url,t.source])).entries()],sections,limits:[NOTICE,'Forecast risk does not establish actual damage, insured losses or coverage.',threatCoverage(now)]};
}
function openThreatReport(){
  openBriefing(buildThreatBriefing());
}
function openThreat(i){
  const t=shownThreats[i];if(!t)return;
  clearEventSelection();
  renderMap(filtered(true));
  const m=W.map,b=threatViewBounds(t);
  if(m){
    viewVersion++;
    m.stop();
    const source=m.getSource('cat-focus');
    const features=(t.parts||t.alerts||[]).filter(p=>p.geom).map(p=>({type:'Feature',geometry:p.geom,properties:{}}));
    if(source)source.setData({type:'FeatureCollection',features});
    m.fitBounds([[b[0]-.2,b[1]-.2],[b[2]+.2,b[3]+.2]],{padding:40,maxZoom:7,duration:900,retainPadding:false});
    $('#kAllEv').hidden=false;
  }
  openBriefing(buildThreatBriefing([t],true));
}

function developingThreat(e){return shownThreats.some(t=>t.event?.id===e.id);}
function setEventListMode(mode){
  if (!['monitor','developing'].includes(mode) || mode === eventListMode) return;
  savedListFilters[eventListMode] = Object.fromEntries(listFilterKeys.map(k=>[k,F[k]]));
  eventListMode=mode;
  Object.assign(F,savedListFilters[mode] || {priority:'all',peril:'all',region:'all',state:'all',status:'all',sort:'priority',limit:60});
  for(const [id,k] of [['#fPri','priority'],['#fPer','peril'],['#fReg','region'],['#fSt','state'],['#fStat','status'],['#kSort','sort']]) $(id).value=F[k];
  if(mode==='developing') loadThreatForecasts();
  closeDetail();
}
function filtered(ignoreMode=false){
  return EVENTS.filter(e => {
    if (!ignoreMode && eventListMode === 'developing' && !developingThreat(e)) return false;
    if (F.priority === 'ch' && !(e.pclass === 'crit' || e.pclass === 'high')) return false;
    if (F.priority !== 'all' && F.priority !== 'ch' && e.pclass !== F.priority) return false;
    if (F.peril === 'hail' ? !(e.perils && e.perils.has('hail')) : F.peril !== 'all' && e.family !== F.peril && !(F.peril === 'forecast' && e.family === 'outlook')) return false;   // 3.2.2: hail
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
  for (const e of live) for (const f of e.footprints || []){ if (!(f.areaMi > 0) || f.noImpact) continue; const k = f.label.replace(/^.* perimeter$/, 'Mapped fire perimeter').replace(/^EF\S* /, ''); (by[k] || (by[k] = {a:0, n:0})).a += f.areaMi || 0; by[k].n++; }
  M.impactBy = Object.keys(by).length ? by : null;
  M.warned = warned.size ? [...warned.values()].reduce((a, b) => a + b, 0) : null;
  const reps = new Map();
  for (const e of live) for (const m of e.damageReports) reps.set(m.uid, {m, e});
  M.damage = (W.dmg.ok && W.dmg.ok.lsr) || C.demo ? reps.size : null; M.damageList = [...reps.values()];
  return M;
}

// ---------------------------------------------------------------- DOM
let built = false, selId = null, detailOpen = false, layersOpen = false, roadsOpen = false;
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
      ${reloadMarkup}
    </nav>
    <div class="k-meta">
      <span class="k-pill hide-sm" id="kRefreshed">Loading data…</span>
      <button class="k-iconbtn k-hl" id="kChanges" aria-label="What's Changed">${ICON.delta}<span>What's Changed</span><span class="bdg" hidden></span></button>
      <button class="k-iconbtn k-hl" id="kAlerts" aria-label="CAT alerts" title="CAT alerts">${ICON.bell}<span class="lbl-lg">Alerts</span><span class="bdg" hidden></span></button>
      <button class="k-iconbtn hide-sm" id="kBrief" aria-label="Daily CAT briefing" title="Daily CAT briefing">${ICON.doc}<span class="lbl-xl">Briefing</span></button>
      <button class="k-iconbtn hide-sm" id="kHist" aria-label="Event history" title="Event history">${ICON.clock}<span class="lbl-xl">History</span></button>
      <button class="k-iconbtn hide-sm" id="kStatus" aria-label="Data source status"><span class="k-dot" id="kStatusDot"></span><span id="kStatusTxt">Sources</span></button>
      <button class="k-iconbtn hide-sm" id="kRefresh" aria-label="Refresh data now" title="Refresh data now">${ICON.refresh}<span class="lbl-xl">Refresh</span></button>
      <button class="k-iconbtn hide-sm" id="kPresent" aria-label="Presentation mode" title="Presentation mode">${ICON.screen}<span class="lbl-xl">Present</span></button>
      <button class="k-iconbtn hide-sm" id="kSettings" aria-label="Settings" title="Settings">${ICON.gear}</button>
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
        <button id="kAllEv" class="on" hidden>${ICON.back}<span>All events</span></button>
        <button id="kZoomEv" hidden>${ICON.zoom}<span>Zoom to event</span></button>
        <button id="kRoadsToggle" aria-pressed="false" title="Show or hide road closures">${ICON.road}<span>Roads</span></button>
        <button id="kRoadsBtn" aria-expanded="false" aria-label="Road closure settings" title="Road closure settings and exports">${ICON.gear}</button>
        <button id="kPowerToggle" aria-pressed="false" title="Show or hide power outages"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-12h-8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><span>Power Outages</span></button>
        <button id="kLayersBtn" aria-expanded="false">${ICON.layers}<span>Layers</span></button>
      </div>
      <div class="k-roadsbar" id="kRoadsBar" hidden role="status">${ICON.road}<span>Road closures only · weather layers hidden</span><button id="kRoadsAll">Show all layers</button></div>
      <div class="k-layers" id="kLayers" hidden></div>
      <div class="k-layers k-roads" id="kRoads" hidden></div>
      <div class="k-caption" id="kCaption" hidden></div>
      <button class="k-fpill" id="kFPill" hidden></button>
      <div class="k-legend" id="kLegend"></div>
    </div>
    <aside class="k-side" aria-label="National event monitoring">
      <div class="k-reghead">
        <div class="row1"><h2>National event monitoring</h2><button id="kClear" hidden>Reset filters ✕</button><button id="kExport" title="Export the listed events">Export</button><select id="kSort" aria-label="Sort events">
          <option value="priority">Priority</option><option value="recent">Most recent</option><option value="severity">Severity</option>
          <option value="extent">Geographic extent</option><option value="reports">Public reports</option><option value="type">Event type</option></select></div>
        <div class="k-chips" id="kEventMode" role="group" aria-label="Event list mode"><button data-event-mode="monitor" aria-pressed="true" class="on" style="flex:1">Event Monitoring</button><button data-event-mode="developing" aria-pressed="false" style="flex:1">Developing Threats</button></div>
        <div class="k-chips" id="kThreatReportRow" style="display:none"><button id="kThreatReport" style="flex:1">72-Hour Forecast Briefing</button></div>
        <div class="k-fbar" id="kFBar" role="status" hidden><span class="t"></span><button id="kReset">Reset to default</button></div>
        <div class="k-chips" id="kPeriod" role="group" aria-label="Monitoring period">${PERIODS.map(([h, l]) => `<button data-h="${h}">${l}</button>`).join('')}</div>
        <div class="row2">
          <select id="fPri" aria-label="Priority filter"><option value="all">All priorities</option><option value="ch">Critical + High</option>
            <option value="crit">Critical</option><option value="high">High</option><option value="elev">Elevated</option><option value="mon">Monitor</option></select>
          <select id="fPer" aria-label="Peril filter"><option value="all">All perils</option>${Object.entries(FAMILY).filter(([k]) => k !== 'outlook').map(([k, v]) => `<option value="${k}">${v.label}</option>${k === 'severe' ? '<option value="hail">Hail</option>' : ''}`).join('')}<option value="forecast">Forecast threats</option></select>
          <select id="fReg" aria-label="Region filter"><option value="all">All regions</option>${REGIONS.map(r => `<option>${r}</option>`).join('')}</select>
          <select id="fSt" aria-label="State filter"><option value="all">All states</option></select>
          <select id="fStat" aria-label="Status filter"><option value="all">Any status</option><option>Active</option><option>Recent</option><option>Ended</option><option>Historical</option><option>Forecast</option></select>
        </div>
      </div>
      <div class="k-list" id="kList" role="list"></div>
      <section class="k-detail" id="kDetail" hidden aria-label="Event detail">
        <div class="k-dhead"><button id="kBack">${ICON.back}<span>All events</span></button><span class="sp"></span>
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
  if (C.legendMin == null) C.legendMin = matchMedia('(max-width:1279px)').matches;   // smaller screens: the key starts folded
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
  $('#kEventMode').addEventListener('click',e=>{const b=e.target.closest('[data-event-mode]'); if(b) setEventListMode(b.dataset.eventMode);});
  $('#kPeriod').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (!b) return; setPeriod(+b.dataset.h); });
  $('#kList').addEventListener('click', e => { const t=e.target.closest('[data-threat]'); if(t){openThreat(+t.dataset.threat);return;} const b = e.target.closest('[data-ev]'); if (b) select(b.dataset.ev, true); const m = e.target.closest('.k-more'); if (m){ F.limit += 60; render(); } });
  $('#kBack').addEventListener('click', closeDetail);
  $('#kZoom2').addEventListener('click', () => {
    if (getComputedStyle($('#kDetail')).position === 'fixed'){
      $('#kDetail').hidden = true;
      $('#kZoomEv span').textContent = 'Event details';
      $('.k-mapwrap').scrollIntoView({block:'center'});
    }
    zoomToEvent(selId);
  });
  $('#kZoomEv').addEventListener('click', () => {
    if ($('#kDetail').hidden && selId) select(selId, false);
    else zoomToEvent(selId);
  });
  $('#kAllEv').addEventListener('click', closeDetail);
  $('#kLayersBtn').addEventListener('click', () => { layersOpen = !layersOpen; if (layersOpen && roadsOpen){ roadsOpen = false; renderRoadsPanel(); } renderLayers(); });
  $('#kRoadsToggle').addEventListener('click', () => {
    const on = !roadsShown(); C.layers.roads = on; if (!on) C.roadsOnly = false;
    saveC(); applyLayers(); renderRoads(); renderLegend(); keyFromView(); if (layersOpen) renderLayers();
  });
  $('#kPowerToggle').addEventListener('click', () => {
    const on = !C.layers.outage || C.roadsOnly;
    if (on && C.roadsOnly) { C.roadsOnly = false; C.layers.roads = true; }
    C.layers.outage = on; saveC(); applyLayers(); renderRoads(); renderLegend(); keyFromView(); if (layersOpen) renderLayers();
  });
  $('#kRoadsBtn').addEventListener('click', () => { roadsOpen = !roadsOpen; if (roadsOpen && layersOpen){ layersOpen = false; renderLayers(); } renderRoadsPanel(); });
  $('#kRoadsAll').addEventListener('click', () => setRoadsOnly(false));
  $$('#cat [data-area]').forEach(b => b.addEventListener('click', () => fitArea(b.dataset.area)));
  $('#kRefresh').addEventListener('click', () => refreshAll(false));
  $('#kStatus').addEventListener('click', openSources);
  $('#kSettings').addEventListener('click', openSettings);
  $('#kPresent').addEventListener('click', togglePresent);
  $('#kMore').addEventListener('click', openMore);
  $('#kChanges').addEventListener('click', openChanges);
  $('#kAlerts').addEventListener('click', openAlerts);
  $('#kBrief').addEventListener('click', () => eventListMode==='developing'?openThreatReport():openBriefing());
  $('#kThreatReport').addEventListener('click', openThreatReport);
  $('#kHist').addEventListener('click', openHistory);
  $('#kMClose').addEventListener('click', closeModal);
  $('#kModal').addEventListener('click', e => { if (e.target.id === 'kModal') closeModal(); });
  const keyToggle = () => { C.legendMin = !C.legendMin; saveC(); renderLegend(); };
  $('#kLegend').addEventListener('click', e => { if (e.target.closest('.hd')) keyToggle(); });
  $('#kLegend').addEventListener('keydown', e => { if (e.target.closest('.hd') && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); keyToggle(); } });
  document.addEventListener('keydown', e => {
    if (!CAT.active) return;
    if (e.key === 'Escape'){ if (!$('#kModal').hidden) closeModal(); else if (roadsOpen){ roadsOpen = false; renderRoadsPanel(); } else if (detailOpen) closeDetail(); else if (layersOpen){ layersOpen = false; renderLayers(); } }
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
  if (!out.length && e.alertTypes.length){
    const types = e.family === 'winter' && e.active ? [...new Set(e.alerts.filter(m => m.active).map(m => m.a.event))] : e.alertTypes;
    if (types.length) out.push(types.slice(0, 2).join(', '));
  }
  return out.slice(0, 3).join(' · ');
}
// potential damage as running text: "roofing, siding, …, HVAC and solar panels" (acronyms keep their capitals)
const dmgText = p => DAMAGE[p].dmg.map(x => /^[A-Z]{2,}\b/.test(x) ? x : x.charAt(0).toLowerCase() + x.slice(1)).join(', ');
function dmgShort(e){ const d = DAMAGE[e.primary] || DAMAGE[e.damageChars[0]]; return d ? d.dmg.slice(0, 4).join(', ') : ''; }

const FILTER_LABEL = {
  priority:{ch:'Critical + High', crit:'Critical', high:'High', elev:'Elevated', mon:'Monitor'},
};
function activeFilters(){
  const out = [];
  if (F.priority !== 'all') out.push((FILTER_LABEL.priority[F.priority] || F.priority) + ' only');
  if (F.peril !== 'all') out.push(F.peril === 'forecast' ? 'Forecast threats' : F.peril === 'hail' ? 'Hail' : (FAMILY[F.peril] ? FAMILY[F.peril].label : F.peril));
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
  infoToast(`Filters reset · ${eventListMode==='developing'?'developing threats':'all events'} · ${periodLabel(C.period).toLowerCase()}`);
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
  document.querySelectorAll('#kEventMode [data-event-mode]').forEach(b=>{const on=b.dataset.eventMode===eventListMode;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  // state filter options follow the data
  const sts = [...new Set(EVENTS.flatMap(e => e.states))].sort();
  const fs = $('#fSt'), cur = fs.value;
  fs.innerHTML = '<option value="all">All states</option>' + sts.map(s => `<option>${s}</option>`).join('');
  fs.value = sts.includes(cur) ? cur : 'all';
  $$('#kPeriod [data-h]').forEach(b => b.classList.toggle('on', +b.dataset.h === C.period));
  const forecastMode=eventListMode==='developing';
  $('.k-reghead h2').textContent=forecastMode?'Developing threats':'National event monitoring';
  $('#kThreatReportRow').style.display=forecastMode?'':'none';
  for(const el of [$('#kPeriod'),$('.k-reghead .row2'),$('#kSort'),$('#kExport')]) el.style.display=forecastMode?'none':'';
  const active = forecastMode?[]:activeFilters();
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
  renderCards(eventListMode==='developing' ? filtered(true) : list);
  renderBadges();
  if(forecastMode)renderThreatList();else renderList(list);
  renderMap(eventListMode==='developing' ? filtered(true) : list);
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
  if (selEv) setCard('#mArea', selEv.impactArea == null ? 'N/A' : fmtN(selEv.impactArea), `Selected event · ${M.impact == null ? 'N/A' : fmtN(M.impact)} mi² nationally`);
  else setCard('#mArea', M.impact == null ? 'N/A' : fmtN(M.impact),
    M.impact == null ? (M.warned ? `No estimated footprint yet · warned area ≈ ${fmtN(M.warned)} mi²` : 'No estimated footprints available') : 'Surveyed/estimated footprints only');
  $('#mArea').classList.toggle('sel', !!selEv);
  if (selEv && M.damage != null) setCard('#mDmg', selEv.damageReports.length, `Selected event · ${M.damage} nationally · ${per}`);
  else setCard('#mDmg', M.damage == null ? (W.SRC.lsr && W.SRC.lsr.ok === false ? 'Unavailable' : 'Loading…') : M.damage, `Public reports describing damage · ${per}`);
  $('#mDmg').classList.toggle('sel', !!selEv);
  CAT._metrics = M;
}

// Display the net increase separately from the current linked report total.
function escalationText(e, reason){
  return /^\d+ new damage reports?$/.test(reason)
    ? reason + ' — ' + e.damageReports.length + ' total'
    : reason;
}
function escalationTexts(e){ return e.escWhy.map(x => escalationText(e, x)); }
function rowHtml(e){
  const [k, label, glyph] = e.pclass ? classInfo(e.pclass) : ['na', 'Unscored', '◌'];
  const st = STAGES[e.historical ? 6 : e.stage];
  const tags = [`<span class="k-tag">${st[1]} ${esc(st[0])}</span>`, `<span class="k-tag">${esc(e.status)}</span>`];
  if (eventListMode==='developing' && developingThreat(e) && e.status!=='Forecast') tags.push('<span class="k-tag">◌ Developing threat</span>');
  if (e.demo) tags.unshift('<span class="k-tag demo">DEMO</span>');
  if (e.isNew) tags.push('<span class="k-tag new">NEW</span>');
  if (e.escalated) tags.push(`<span class="k-tag up" title="${esc(escalationTexts(e).join('; '))}">▲ Escalating: ${esc(W.clip(escalationText(e, e.escWhy[0] || ''), 64))}</span>`);
  if (e.evacOrders) tags.push(`<span class="k-tag evac">⇢ Evacuation order${e.evacOrders > 1 ? 's' : ''}</span>`);
  else if (e.evacZones && e.evacZones.length) tags.push('<span class="k-tag">⇢ Evacuation warning</span>');
  const alerting = e.recId && unackedFor(e.recId);
  if (alerting) tags.push('<span class="k-tag alert">◉ CAT alert</span>');
  const cc = e.counties.size;
  return `<button class="k-ev pc-${k} ${e.id === selId ? 'sel' : ''} ${alerting ? 'alerting' : ''}" data-ev="${esc(e.id)}" role="listitem"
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
      eventListMode==='developing' ? 'No developing threats match the available forecast products, active watches and filters.' : EVENTS.length ? `No events match these filters (${EVENTS.length} events hidden). Tap “Clear filters” to show everything.` : `No qualifying events in the ${periodLabel(C.period).toLowerCase()}. Data sources are being monitored.`}</div>`;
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
  ['wpcwinter','WPC winter storm impacts (Days 1–3)','mapservices.weather.noaa.gov',120], ['wpcflood','WPC excessive rainfall (Days 1–3)','mapservices.weather.noaa.gov',120], ['spc3','SPC Day 3 outlook','spc.noaa.gov',120],
  ['radar', 'NEXRAD radar mosaic (IEM)', 'mesonet.agron.iastate.edu', 15], ['obs', 'NWS surface observations', 'mapservices.weather.noaa.gov', 30],
  ['nhc', 'NHC tropical cyclones (cone, track, wind swath)', 'mapservices.weather.noaa.gov', 30], ['fires', 'Wildfire perimeters (NIFC WFIGS)', 'services3.arcgis.com', 60],
  ['rivfc', 'NWS river flood forecasts', 'mapservices.weather.noaa.gov', 60], ['shakemap', 'USGS ShakeMap intensity', 'earthquake.usgs.gov', 0],
  ['evac', 'California active evacuation zones (Cal OES)', 'services.arcgis.com (Cal OES)', 10],
  ['mesh', 'MRMS radar hail swaths (MESH 24-h max, converted by the nicolaro.com GitHub Action)', 'nicolaro.com/weather/mesh', 45, 120],
  ['power', 'Power outages (published feed or direct Power Out Map fallback)', 'GitHub data-power / poweroutmap.com', 30, 30],
  ['roads', 'Road closures (state DOT feeds, collected by the nicolaro.com GitHub Action)', 'raw.githubusercontent.com (data-roads)', 30, 45],
  ['noaaimg', 'NOAA aerial imagery catalog (NGS emergency response flights; collected by the nicolaro.com GitHub Action; loaded when imagery is opened)', 'raw.githubusercontent.com (data-imagery)', 0],
  ['rain', 'MRMS rainfall tiles (when the layer is on)', 'mesonet.agron.iastate.edu', 0],
  ['counties', 'Census county boundaries (bundled)', 'us-atlas · Census cartographic boundaries', 0], ['census', 'Census county population & housing (bundled)', 'ACS 2019–2023 5-year · public domain', 0]
];
function srcStatus(key, mins, dataMins){
  const s = W.SRC[key];
  if (!s) return 'Pending';
  if (!s.everOk) return s.ok === false ? 'Unavailable' : 'Pending';
  if (s.ok === false) return 'Cached';
  if (mins && Date.now() - s.lastSuccess > mins*2*60000) return 'Delayed';
  // the file was fetched, but the data in it is old. The MESH file only changes when hail areas change, so its age matters only while it shows hail.
  if (key === 'mesh' && !(P2.mesh && P2.mesh.cells.length)) dataMins = 0;
  if (dataMins && s.dataTime && Date.now() - s.dataTime > dataMins*60000) return 'Delayed';
  return 'Current';
}
function renderHeader(){
  renderQuickLayers();
  let ok = 0, bad = 0, n = 0, last = 0;
  for (const [k, , , m, dm] of SOURCES){
    const st = srcStatus(k, m, dm); if (st === 'Pending') continue;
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
  ['water', 'fill-color', '#2f6b6e'], ['mask', 'fill-opacity', 0], ['state-casing', 'line-opacity', 0],
  ['state-line', 'line-color', '#5f7488'], ['state-line', 'line-width', 0.9*W.S], ['country', 'line-color', '#8ca0b3'],
  ['trunk', 'line-color', '#34414d'], ['minor-roads', 'line-color', '#28333e'], ['motorway-casing', 'line-opacity', 0], ['motorway', 'line-color', '#46566a'],
  ['shield', 'text-color', '#9fb2c4'], ['shield', 'text-halo-color', '#0d1620'],
  ['city-dot', 'circle-color', '#c9d4de'], ['city-dot', 'circle-stroke-color', '#0d1620'],
  ['city-label', 'text-color', '#94a5b5'], ['city-label', 'text-halo-color', 'rgba(10,16,24,.92)'],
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
  for (const id of ['cat-counties', 'cat-evcounty', 'cat-warn', 'cat-fcst', 'cat-obsfp', 'cat-sel', 'cat-rep', 'cat-eq', 'cat-label', 'cat-fp', 'cat-fires', 'cat-trop', 'cat-shake', 'cat-mesh', 'cat-evac', 'cat-focus', 'cat-roads'])
    m.addSource(id, {type:'geojson', data:empty});
  const below = 'mask', lines = 'city-dot';
  const op = () => C.opacity;
  // Phase 2 context layers (drawn first so event layers sit on top)
  m.addLayer({id:'cat-density', type:'fill', source:'cat-counties', layout:{visibility:'none'}, filter:['has', 'd'],
    paint:{'fill-color':['interpolate', ['linear'], ['get','d'], 1, '#14232f', 10, '#1f4560', 50, '#2a6a93', 200, '#3b8bc2', 1000, '#6db3e6', 5000, '#cde9ff'], 'fill-opacity':.6}}, below);
  // 3.3.0: power outages by county (ODIN): percent of customers without power
  m.addLayer({id:'cat-outage', type:'fill', source:'cat-counties', layout:{visibility:'none'}, filter:['has', 'o'],
    paint:{'fill-color':['step', ['get','o'], '#94a3b8', 0, OUT_RAMP[0][1], 1, OUT_RAMP[1][1], 5, OUT_RAMP[2][1], 15, OUT_RAMP[3][1], 35, OUT_RAMP[4][1]], 'fill-opacity':.62}}, below);
  m.addLayer({id:'cat-trop-cone', type:'fill', source:'cat-trop', filter:['==', ['get','k'], 'cone'], layout:{visibility:'none'}, paint:{'fill-color':'#ffffff', 'fill-opacity':.09}}, below);
  m.addLayer({id:'cat-fp-wind', type:'fill', source:'cat-fp', filter:['in', ['get','kind'], ['literal', ['hwind50', 'hwind64']]], layout:{visibility:'none'},
    paint:{'fill-color':['get','color'], 'fill-opacity':.28}}, below);
  m.addLayer({id:'cat-shake-fill', type:'fill', source:'cat-shake', layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.16}}, below);
  if (!m.hasImage('cat-hatch-fire')){          // diagonal orange stripes: wildfire areas never look like a solid priority fill
    const n = Math.round(12*S), d = new Uint8Array(n*n*4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++){ const on = ((x + y) % n) < n*.38, i = (y*n + x)*4;
      d[i] = 255; d[i + 1] = 107; d[i + 2] = 53; d[i + 3] = on ? 235 : 40; }
    m.addImage('cat-hatch-fire', {width:n, height:n, data:d});
  }
  // 3.1 evacuations: order = rose cross-hatch, warning = yellow horizontal lines, shelter in place = blue dots, advisory = grey lines
  const pat = (id, rgb, draw) => { if (m.hasImage(id)) return; const n = Math.round(10*S), d = new Uint8Array(n*n*4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++){ const i = (y*n + x)*4, on = draw(x, y, n); d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = on ? 255 : 0; }
    m.addImage(id, {width:n, height:n, data:d}); };
  const lw = n => Math.max(1, Math.round(n*.18));
  pat('cat-evac-order', [255, 77, 109], (x, y, n) => ((x + y) % n) < lw(n) || ((x - y + n) % n) < lw(n));
  pat('cat-evac-warning', [255, 212, 59], (x, y, n) => y % n < lw(n));
  pat('cat-evac-shelter', [116, 192, 252], (x, y, n) => Math.hypot(x % n - n/2, y % n - n/2) < n*.18);
  pat('cat-evac-advisory', [173, 181, 189], (x, y, n) => x % n < lw(n));
  m.addLayer({id:'cat-evac-fill', type:'fill', source:'cat-evac', filter:['all', ['==', ['geometry-type'], 'Polygon'], ['!=', ['get','county'], 1]], layout:{visibility:'none'},
    paint:{'fill-pattern':['concat', 'cat-evac-', ['get','st']], 'fill-opacity':.95}}, lines);   // above warning fills so their colour can't tint it
  m.addLayer({id:'cat-fire-fill', type:'fill', source:'cat-fires', layout:{visibility:'none'}, paint:{'fill-pattern':'cat-hatch-fire', 'fill-opacity':['case', ['==', ['get','ev'], 1], .85, .55]}}, below);
  m.addLayer({id:'cat-mesh-fill', type:'fill', source:'cat-mesh', layout:{visibility:'none'},
    paint:{'fill-color':HAIL_STEP, 'fill-opacity':.38}}, below);
  m.addLayer({id:'cat-fp-hail', type:'fill', source:'cat-fp', filter:['==', ['get','kind'], 'hail'], layout:{visibility:'none'}, paint:{'fill-color':['get','color'], 'fill-opacity':.42}}, below);
  m.addLayer({id:'cat-fp-tor', type:'fill', source:'cat-fp', filter:['in', ['get','kind'], ['literal', ['tornado', 'damage']]], minzoom:7, layout:{visibility:'none'},
    paint:{'fill-color':['get','color'], 'fill-opacity':.55}}, below);
  m.addSource('cat-states-lbl', {type:'geojson', data:stateLabels()});
  SN_BANDS.forEach(([z0, z1], i) => m.addLayer({id:'cat-state-names-' + i, type:'symbol', source:'cat-states-lbl', minzoom:z0, maxzoom:z1, filter:['==', ['get','z0'], z0],
    layout:{visibility:'none', 'text-field':['get','t'], 'text-font':['Noto Sans Bold'],
      'text-size':['interpolate', ['linear'], ['zoom'], 3, 5.5*S, 5, 7.5*S, 7, 11*S],
      'text-letter-spacing':.22, 'text-max-width':40, 'text-line-height':1.2, 'text-allow-overlap':true, 'text-ignore-placement':true},
    paint:{'text-color':'#b8c7d6', 'text-opacity':.28}}, below));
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
  m.addLayer({id:'cat-mesh-line', type:'line', source:'cat-mesh', filter:['>=', ['get','min_in'], 1], layout:{visibility:'none'},
    paint:{'line-color':HAIL_STEP, 'line-width':.9*S, 'line-opacity':.9}}, lines);
  const evLineColor = ['match', ['get','st'], 'order', EVAC_COLOR.order, 'warning', EVAC_COLOR.warning, 'shelter', EVAC_COLOR.shelter, EVAC_COLOR.advisory];
  m.addLayer({id:'cat-evac-line', type:'line', source:'cat-evac', filter:['!=', ['get','county'], 1], layout:{visibility:'none', 'line-join':'round'},
    paint:{'line-color':evLineColor, 'line-width':['match', ['get','st'], 'order', 2.4*S, 1.6*S]}}, lines);
  m.addLayer({id:'cat-evac-cline', type:'line', source:'cat-evac', filter:['==', ['get','county'], 1], layout:{visibility:'none', 'line-join':'round'},
    paint:{'line-color':evLineColor, 'line-width':2.2*S, 'line-dasharray':[2, 1.5]}}, lines);   // county-wide NWS orders: dashed outline only
  m.addLayer({id:'cat-fire-line', type:'line', source:'cat-fires', layout:{visibility:'none'}, paint:{'line-color':FIRE, 'line-width':1.4*S}}, lines);
  m.addLayer({id:'cat-shake-line', type:'line', source:'cat-shake', layout:{visibility:'none'}, paint:{'line-color':['get','color'], 'line-width':1.2*S, 'line-opacity':.9}}, lines);
  m.addLayer({id:'cat-trop-coneline', type:'line', source:'cat-trop', filter:['==', ['get','k'], 'cone'], layout:{visibility:'none'},
    paint:{'line-color':'#e9eef3', 'line-width':1.3*S, 'line-dasharray':[3, 2], 'line-opacity':.8}}, lines);
  m.addLayer({id:'cat-trop-track', type:'line', source:'cat-trop', filter:['==', ['get','k'], 'track'], layout:{visibility:'none', 'line-cap':'round'},
    paint:{'line-color':'#e9eef3', 'line-width':1.8*S}}, lines);
  m.addLayer({id:'cat-focus-line', type:'line', source:'cat-focus', filter:['!=', ['geometry-type'], 'Point'], paint:{'line-color':'#22d3ee', 'line-width':4*S, 'line-opacity':.95}}, lines);
  m.addLayer({id:'cat-focus-pt', type:'circle', source:'cat-focus', filter:['==', ['geometry-type'], 'Point'],
    paint:{'circle-radius':16*S, 'circle-color':'rgba(34,211,238,.18)', 'circle-stroke-color':'#22d3ee', 'circle-stroke-width':3*S}});
  m.addLayer({id:'cat-sel-line', type:'line', source:'cat-sel', paint:{'line-color':'#ffffff', 'line-width':3*S, 'line-blur':.5*S, 'line-opacity':.95}}, lines);
  m.addLayer({id:'cat-eq-dot', type:'circle', source:'cat-eq', layout:{visibility:'none'},
    paint:{'circle-radius':['interpolate', ['linear'], ['get','mag'], 4, 7*S, 5, 11*S, 6, 16*S, 7, 23*S], 'circle-color':['get','color'],
      'circle-opacity':.8, 'circle-stroke-color':'#fff', 'circle-stroke-width':1.5*S}});
  m.addLayer({id:'cat-rep-dot', type:'circle', source:'cat-rep', layout:{visibility:'none', 'circle-sort-key':['get','hl']},
    paint:{'circle-radius':['case', ['==', ['get','hl'], 1], 7.5*S, ['==', ['get','dmg'], 1], 5.6*S, 4.2*S],
      'circle-color':['case', ['==', ['get','dmg'], 1], ['case', ['==', ['get','hl'], 1], REPORT_BLUE.damageSelected, REPORT_BLUE.damage], ['case', ['==', ['get','hl'], 1], REPORT_BLUE.generalSelected, REPORT_BLUE.general]],
      'circle-stroke-color':['case', ['==', ['get','dmg'], 1], '#ffffff', '#0d1620'], 'circle-stroke-width':['case', ['==', ['get','dmg'], 1], 2*S, 1*S]}});
  m.addLayer({id:'cat-rep-glyph', type:'symbol', source:'cat-rep', minzoom:6, layout:{visibility:'none', 'text-field':['get','g'], 'text-font':['Noto Sans Bold'],
    'text-size':8.5*S, 'text-allow-overlap':true, 'text-ignore-placement':true}, paint:{'text-color':['case', ['all', ['==', ['get','dmg'], 1], ['!=', ['get','hl'], 1]], '#ffffff', '#04121f']}});
  m.addLayer({id:'cat-trop-pt', type:'circle', source:'cat-trop', filter:['==', ['get','k'], 'pt'], layout:{visibility:'none'},
    paint:{'circle-radius':['case', ['==', ['get','cur'], 1], 8*S, 4.5*S], 'circle-color':['get','color'], 'circle-stroke-color':'#0d1620', 'circle-stroke-width':1.2*S}});
  m.addLayer({id:'cat-trop-lbl', type:'symbol', source:'cat-trop', filter:['all', ['==', ['get','k'], 'pt'], ['==', ['get','cur'], 1]], layout:{visibility:'none',
    'text-field':['get','t'], 'text-font':['Noto Sans Bold'], 'text-size':11.5*S, 'text-offset':[0, 1.4], 'text-anchor':'top', 'text-max-width':12},
    paint:{'text-color':'#eef3f8', 'text-halo-color':'rgba(8,13,20,.95)', 'text-halo-width':2*S}});
  // 3.2 road closures: drawn above every weather layer so warnings never cover them. Square markers (no other layer uses squares):
  // filled = road closed, hollow = lanes closed. Letter and colour give the cause: S storm / weather, C construction, ! incident / other.
  for (const [k, v] of Object.entries(ROAD_CAUSE)) for (const hollow of [false, true]) roadIcon(m, 'cat-road-' + k + (hollow ? '-p' : ''), v.color, v.letter, hollow);
  const rColor = ['match', ['get','cause'], 'weather', ROAD_CAUSE.weather.color, 'construction', ROAD_CAUSE.construction.color, ROAD_CAUSE.incident.color];
  m.addLayer({id:'cat-road-case', type:'line', source:'cat-roads', filter:['==', ['geometry-type'], 'LineString'], layout:{visibility:'none', 'line-cap':'round', 'line-join':'round'},
    paint:{'line-color':'#05090e', 'line-width':['interpolate', ['linear'], ['zoom'], 4, 3.5*S, 9, 7*S], 'line-opacity':.9}});
  m.addLayer({id:'cat-road-line', type:'line', source:'cat-roads', filter:['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get','full'], 1]], layout:{visibility:'none', 'line-cap':'round', 'line-join':'round'},
    paint:{'line-color':rColor, 'line-width':['interpolate', ['linear'], ['zoom'], 4, 1.8*S, 9, 4*S]}});
  m.addLayer({id:'cat-road-pline', type:'line', source:'cat-roads', filter:['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get','full'], 1]], layout:{visibility:'none', 'line-join':'round'},
    paint:{'line-color':rColor, 'line-width':['interpolate', ['linear'], ['zoom'], 4, 1.8*S, 9, 4*S], 'line-dasharray':[1.5, 1.2]}});   // lanes closed: dashed
  m.addLayer({id:'cat-road-pt', type:'symbol', source:'cat-roads', filter:['==', ['geometry-type'], 'Point'], layout:{visibility:'none', 'icon-image':['get','icon'],
    'icon-size':['interpolate', ['linear'], ['zoom'], 3, .75, 6, 1, 9, 1.2], 'icon-allow-overlap':true, 'icon-ignore-placement':true, 'symbol-sort-key':['get','r']}});
  // 3.0.1: event labels by importance so the national map stays readable. Critical, High and the selected event always;
  // Elevated from zoom 4.5 (large wall displays show them at the national view); Monitor from zoom 6.5.
  const lblLayout = {visibility:'none', 'text-field':['get','t'], 'text-font':['Noto Sans Bold'],
    'text-size':['case', ['==', ['get','k'], 'crit'], 14*S, 12.5*S], 'text-letter-spacing':.06, 'symbol-sort-key':['get','r'], 'text-padding':6*S,
    'text-max-width':14, 'text-line-height':1.15};
  const lblPaint = {'text-color':'#eef3f8', 'text-halo-color':'rgba(8,13,20,.95)', 'text-halo-width':2.2*S};
  m.addLayer({id:'cat-label', type:'symbol', source:'cat-label', filter:['any', ['in', ['get','k'], ['literal', ['crit', 'high']]], ['==', ['get','sel'], 1]], layout:lblLayout, paint:lblPaint});
  m.addLayer({id:'cat-label-elev', type:'symbol', source:'cat-label', minzoom:4.5, filter:['all', ['==', ['get','k'], 'elev'], ['!=', ['get','sel'], 1]], layout:lblLayout,
    paint:Object.assign({}, lblPaint, {'text-color':'#d6e0ea'})});
  m.addLayer({id:'cat-label-mon', type:'symbol', source:'cat-label', minzoom:6.5, filter:['all', ['in', ['get','k'], ['literal', ['mon', 'na']]], ['!=', ['get','sel'], 1]], layout:lblLayout,
    paint:Object.assign({}, lblPaint, {'text-color':'#b8c7d6'})});
  setCountySource();
  setRainSource();
  m.on('moveend', () => { if (CAT.active) keyFromView(); });
}
function roadIcon(m, id, color, letter, hollow){
  if (m.hasImage(id)) return;
  const n = Math.round(20*W.S), c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), lw = Math.max(1.5, 2*W.S), p = lw/2 + .5, r = n*.2, e = n - p;
  x.beginPath(); x.moveTo(p + r, p); x.lineTo(e - r, p); x.arcTo(e, p, e, p + r, r); x.lineTo(e, e - r); x.arcTo(e, e, e - r, e, r);
  x.lineTo(p + r, e); x.arcTo(p, e, p, e - r, r); x.lineTo(p, p + r); x.arcTo(p, p, p + r, p, r); x.closePath();
  x.fillStyle = hollow ? 'rgba(5,9,14,.92)' : color; x.fill();
  x.lineWidth = lw; x.strokeStyle = hollow ? color : '#05090e'; x.stroke();
  x.fillStyle = hollow ? color : '#05090e'; x.font = `bold ${Math.round(n*.6)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(letter, n/2, n/2 + n*.05);
  m.addImage(id, x.getImageData(0, 0, n, n));
}
function setCountySource(){
  const m = W.map; if (!m || !layersAdded || !CO.ready || !m.getSource('cat-counties')) return;
  const PW = C.demo || !P2.power || !powerFresh(P2.power.generated) ? null : P2.power;
  m.getSource('cat-counties').setData({type:'FeatureCollection', features:CO.list.map(c => {
    const p = popOf(c.fips); const props = {f:c.fips}; if (p != null && c.area > 0) props.d = Math.round(p/c.area*10)/10;
    // 3.3.0: share of customers without power (ODIN), for the outage layer
    const o = PW && PW.counties[c.fips];
    if (o && o.out > 0) props.o = o.served > 0 ? Math.min(100, Math.round(o.out/o.served*1000)/10) : -1;
    return {type:'Feature', geometry:c.geom, properties:props};
  })});
}
// Radar-estimated rainfall (NOAA MRMS, served as map tiles by the Iowa Environmental Mesonet)
let rainOn = null;
function setRainSource(){
  const m = W.map; if (!m || !layersAdded) return;
  const want = C.layers.rain && CAT.active && !C.roadsOnly ? C.rainH : null;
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
// State names (3.0). 2.1 placed each name at the average of the state's border points, which pulled labels toward detailed river
// borders (Missouri ran over its eastern border). Now, for each zoom band, every state gets the longest text that fits inside it —
// the full name, the name on two lines, or the abbreviation — placed at the "pole of inaccessibility" (the interior point farthest
// from the border) when the whole label box fits there, otherwise at the nearest interior point where it does. Fitting is checked
// in map (Web Mercator) space with this screen's text size, so it holds on the SMART Board, desktops and phones alike.
// Hawaii's label sits at the center of the island chain; DC, Delaware and Rhode Island are too small for any text and keep the abbreviation.
const LABEL_AT = {HI:[-157.3, 20.6]};
const mercY = lat => Math.log(Math.tan(Math.PI/4 + lat*Math.PI/360))*180/Math.PI;
const mercLat = y => Math.atan(Math.sinh(y*Math.PI/180))*180/Math.PI;
const SN_BANDS = [[0, 3.5, 3], [3.5, 4, 3.5], [4, 4.5, 4], [4.5, 5, 4.5], [5, 6, 5], [6, 24, 6]];   // [from, to, zoom the fit is checked at]
const snSize = z => (z <= 3 ? 5.5 : z <= 5 ? 5.5 + (z - 3) : z <= 7 ? 7.5 + (z - 5)*1.75 : 11)*W.S;
let snCanvas = null;
function textBox(txt, size){             // px: Noto Sans Bold ≈ Arial Bold × 1.06, plus 0.22 em letter spacing; two lines when txt has \n
  snCanvas = snCanvas || document.createElement('canvas').getContext('2d');
  snCanvas.font = `bold ${size}px Arial, Helvetica, sans-serif`;
  const lines = txt.split('\n');
  return [Math.max(...lines.map(l => snCanvas.measureText(l).width*1.06 + l.length*.22*size)) + 4, lines.length*size*1.2 + 2];
}
function stateLabelFeatures(name, geom){
  let best = null, ba = 0;
  for (const p of polysOf(geom)){ const a = ringArea(p[0]); if (a > ba){ ba = a; best = p; } }
  if (!best) return [];
  const rings = best.map(r => r.map(c => [c[0], mercY(c[1])]));
  const xs = rings[0].map(c => c[0]), ys = rings[0].map(c => c[1]);
  const bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const inside = (x, y) => pip([x, y], rings[0]) && !rings.slice(1).some(h => pip([x, y], h));
  const pole = window.CATX ? window.CATX.polylabel(rings, Math.max(0.005, (bb[2] - bb[0])/400)) : [(bb[0] + bb[2])/2, (bb[1] + bb[3])/2];
  const fits = (cx, cy, w, h) => {      // w, h in map degrees: corners, edge points and the middle row must all be inside
    for (const fx of [-.5, -.25, 0, .25, .5]) for (const fy of [-.5, 0, .5]) if (!inside(cx + fx*w, cy + fy*h)) return false;
    return true;
  };
  const words = name.split(' '), two = words.length > 1 ? (() => { let k = 1, bestK = 1, bd = 1e9;
    for (; k < words.length; k++){ const d = Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length); if (d < bd){ bd = d; bestK = k; } }
    return words.slice(0, bestK).join(' ') + '\n' + words.slice(bestK).join(' '); })() : null;
  const ab = STATE_ABBR[name.replace(/\b\w/g, c => c)] || '';
  const out = [];
  for (const [z0, z1, zc] of SN_BANDS){
    const k = 512*Math.pow(2, zc)/360, size = snSize(zc);                 // px per map degree at this zoom
    let pick = null;
    for (const txt of [name.toUpperCase(), two && two.toUpperCase(), ab].filter(Boolean)){
      const [wp, hp] = textBox(txt, size), w = wp/k, h = hp/k;
      if (fits(pole[0], pole[1], w, h)){ pick = {txt, at:pole}; break; }
      let cand = null, cd = 1e9;                                           // nearest interior point where the box fits
      const nx = 36, ny = 36;
      for (let i = 1; i < nx; i++) for (let j = 1; j < ny; j++){
        const x = bb[0] + (bb[2] - bb[0])*i/nx, y = bb[1] + (bb[3] - bb[1])*j/ny;
        const d = Math.hypot(x - pole[0], y - pole[1]);
        if (d < cd && fits(x, y, w, h)){ cd = d; cand = [x, y]; }
      }
      if (cand){ pick = {txt, at:cand}; break; }
    }
    if (!pick) pick = {txt:ab, at:pole, tight:true};
    out.push({z0, z1, txt:pick.txt, at:[Math.round(pick.at[0]*1000)/1000, Math.round(mercLat(pick.at[1])*1000)/1000], tight:!!pick.tight});
  }
  return out;
}
function stateLabels(){
  const feats = [];
  for (const f of (window.US_STATES && window.US_STATES.features) || []){
    const name = f.properties.name, ab = STATE_ABBR[name]; if (!ab) continue;
    if (LABEL_AT[ab]){ for (const [z0, z1] of SN_BANDS) feats.push({type:'Feature', geometry:{type:'Point', coordinates:LABEL_AT[ab]}, properties:{t:z0 < 5 ? ab : name.toUpperCase(), ab, z0, z1}}); continue; }
    for (const L of stateLabelFeatures(name, f.geometry))
      feats.push({type:'Feature', geometry:{type:'Point', coordinates:L.at}, properties:{t:L.txt, ab, z0:L.z0, z1:L.z1, tight:L.tight ? 1 : 0}});
  }
  return {type:'FeatureCollection', features:feats};
}
const CAT_LAYERS = {
  statenames:SN_BANDS.map((_, i) => 'cat-state-names-' + i),
  labels:['cat-label', 'cat-label-elev', 'cat-label-mon'], warnings:['cat-warn-fill', 'cat-warn-line', 'cat-evcounty-fill', 'cat-evcounty-line', 'cat-evcounty-wline'], forecast:['cat-fcst-fill', 'cat-fcst-line'],
  surveys:['cat-obsfp-fill', 'cat-obsfp-line', 'cat-fp-tor'], quakes:['cat-eq-dot'], counties:['cat-county-line'], states:['state-line'],
  hailswath:['cat-fp-hail'], mesh:['cat-mesh-fill', 'cat-mesh-line'], evac:['cat-evac-fill', 'cat-evac-line', 'cat-evac-cline'], fires:['cat-fire-fill', 'cat-fire-line'], tropical:['cat-trop-cone', 'cat-trop-coneline', 'cat-trop-track', 'cat-trop-pt', 'cat-trop-lbl', 'cat-fp-wind'],
  shake:['cat-shake-fill', 'cat-shake-line'], density:['cat-density'], outage:['cat-outage'], roads:['cat-road-case', 'cat-road-line', 'cat-road-pline', 'cat-road-pt']
};
const ROADS_ONLY_KEEP = new Set(['statenames', 'states', 'counties']);   // context layers that stay in the closures-only view
function renderQuickLayers(){
  const road = $('#kRoadsToggle'), power = $('#kPowerToggle');
  const R = roadSrc(), P = P2.power;
  const roadOK = !!(R && (C.demo || (R.generated && Date.now()-R.generated<=45*60000)));
  const powerOK = !!(!C.demo && P && powerFresh(P.generated));
  if (road) {
    const on = roadOK && roadsShown();
    road.disabled = !roadOK; road.classList.toggle('on', on); road.setAttribute('aria-pressed', String(on));
    road.title = roadOK ? 'Show or hide road closures' : 'Road closure data unavailable or delayed. Open road settings for feed details.';
  }
  if (power) {
    const on = powerOK && !!(C.layers.outage && !C.roadsOnly);
    power.disabled = !powerOK; power.classList.toggle('on', on); power.setAttribute('aria-pressed', String(on));
    power.title = (powerOK ? 'Show or hide power outages · ' : 'Power outage data unavailable · ') + outageNote();
  }
}
function applyLayers(){
  renderQuickLayers();
  const m = W.map; if (!m || !layersAdded) return;
  const vis = (id, on) => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  const RO = !!C.roadsOnly;
  for (const [k, ids] of Object.entries(CAT_LAYERS)) for (const id of ids)
    vis(id, CAT.active && (k === 'roads' ? roadsShown() : C.layers[k] && (!RO || ROADS_ONLY_KEEP.has(k))));
  vis('cat-sel-line', CAT.active && !RO);
  const repOn = CAT.active && !RO && (C.layers.dmgrep || C.layers.hail || C.layers.tornado || C.layers.wind || C.layers.flood || C.layers.winter);
  vis('cat-rep-dot', repOn); vis('cat-rep-glyph', repOn);
  const cats = ['hail', 'tornado', 'wind', 'flood', 'winter'].filter(k => C.layers[k]);
  const f = ['any', ['in', ['get','c'], ['literal', cats]]];
  if (C.layers.dmgrep) f.push(['==', ['get','dmg'], 1]);
  for (const id of ['cat-rep-dot', 'cat-rep-glyph']) if (m.getLayer(id)) m.setFilter(id, f);
  for (const id of ['pin-dot', 'pin-label']) vis(id, !CAT.active || C.layers.pins);
  vis('cat-fp-line', CAT.active && !RO && (C.layers.hailswath || C.layers.tropical));
  if (m.getLayer('cat-fp-line')) m.setFilter('cat-fp-line', ['in', ['get','kind'], ['literal', [C.layers.hailswath && 'hail', C.layers.tropical && 'hwind50', C.layers.tropical && 'hwind64'].filter(Boolean)]]);
  setRainSource();
  const o = C.opacity/.55;
  if (m.getLayer('cat-warn-fill')){ m.setPaintProperty('cat-warn-fill', 'fill-opacity', Math.min(.9, .28*o)); m.setPaintProperty('cat-evcounty-fill', 'fill-opacity', Math.min(.9, .3*o));
    m.setPaintProperty('cat-fcst-fill', 'fill-opacity', Math.min(.6, .1*o)); m.setPaintProperty('cat-obsfp-fill', 'fill-opacity', Math.min(.95, .55*o)); }
  showRadar();
}
function showRadar(){
  const m = W.map, L = W.radar; if (!m || !L) return;
  for (const f of L.frames) if (f.id && m.getLayer(f.id)) m.setPaintProperty(f.id, 'raster-opacity', 0);
  if (CAT.active && C.layers.radar && !C.roadsOnly){ const i = W.nowIndex(L), f = L.frames[i]; if (f && m.getLayer(f.id)) m.setPaintProperty(f.id, 'raster-opacity', .55); }
}
const REPORT_BLUE = {general:'#8bd8ff', generalSelected:'#c0ebff', damage:'#4169e1', damageSelected:'#7896ff'};
const repGlyph = {tornado:'T', hail:'H', wind:'W', flood:'F', snow:'S', ice:'I', freeze:'C', wildfire:'X', hurricane:'U', lightning:'L', heat:'E'};
const repCat = p => p === 'snow' || p === 'ice' || p === 'freeze' ? 'winter' : p === 'tornado' || p === 'hail' || p === 'flood' ? p : 'wind';
function renderRoads(){
  renderQuickLayers();
  const m = W.map; if (!m || !layersAdded || !m.getSource('cat-roads')) return;
  const out = [];
  if (roadsShown()) for (const f of roadList()){
    const p = f.properties, base = {id:p.id, cause:p.cause, full:p.full ? 1 : 0};
    if (f.geometry.type !== 'Point') out.push({type:'Feature', geometry:f.geometry, properties:base});
    const at = p.at || (f.geometry.type === 'Point' ? f.geometry.coordinates : null);
    if (at) out.push({type:'Feature', geometry:{type:'Point', coordinates:at}, properties:Object.assign({icon:'cat-road-' + p.cause + (p.full ? '' : '-p'),
      r:p.cause === 'weather' ? 3 : p.cause === 'incident' ? 2 : 1}, base)});
  }
  m.getSource('cat-roads').setData({type:'FeatureCollection', features:out});
  const bar = $('#kRoadsBar'); if (bar) bar.hidden = !(CAT.active && C.roadsOnly);
  renderRoadsPanel();
}
// Color the individual bulletin, even when a storm has several alert types.
function alertPaint(mm, e){
  const key = mm.a.event === 'Blizzard Warning' ? 'Blizzard warning' :
    mm.family === 'flood' ? (mm.kind === 'watch' ? 'Flood watch' : 'Flood warning') :
    mm.family === 'winter' ? (mm.kind === 'watch' ? 'Winter watch' : 'Winter warning') : '';
  const k = e.pclass || 'na';
  return {eid:e.id, kind:mm.kind, k, hazard:key,
    color:HAZARD_COLOR[key] || (mm.kind === 'watch' ? '#f9c74f' : PCOLOR[k])};
}
const HAZARD_COLOR = {'Flood watch':'#54d9ff','Flood warning':'#2785ff',
  'Winter watch':'#c8b5ff','Winter warning':'#9865fa','Blizzard warning':'#ff50bb'};
const hazardSet = props => new Set(props.map(p=>p.hazard).filter(Boolean));
function renderMap(list){
  const m = W.map; if (!m || !layersAdded) return;
  // 3.1: while an event is open, the map shows that event only (its warnings, footprints, reports and evacuations)
  const selOnly = EVENTS.find(e => e.id === selId);
  if (selOnly) list = [selOnly];
  const fc = a => ({type:'FeatureCollection', features:a});
  const warn = [], evc = [], fcst = [], obsfp = [], rep = [], eq = [], lbl = [];
  const sel = EVENTS.find(e => e.id === selId);
  const fcColor = c => ({SLGT:'#f9c74f', ENH:'#f8961e', MDT:'#f3722c', HIGH:'#e5383b'})[c] || '#f9c74f';
  list.forEach((e, rank) => {
    const k = e.pclass || 'na', color = PCOLOR[k];
    for (const mm of e.members){
      if (mm.src === 'alert'){
        const properties = alertPaint(mm, e);
        if (mm.geom) warn.push({type:'Feature', geometry:mm.geom, properties});
        else for (const f of mm.counties){ const c = CO.byFips.get(f); if (c) evc.push({type:'Feature', geometry:c.geom, properties}); }
      } else if (mm.src === 'spc'){
        fcst.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, color:fcColor('SLGT')}});
        for (const q of mm.inner || []) fcst.push({type:'Feature', geometry:q.geom, properties:{eid:e.id, color:fcColor(q.L)}});
      }
      else if (mm.src === 'survey') obsfp.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, color:mm.ef ? W.efColor(mm.ef) : '#8C6E4E'}});
      else if (mm.src === 'lsr' || mm.src === 'river') rep.push({type:'Feature', geometry:{type:'Point', coordinates:[mm.lon, mm.lat]},
        properties:{k, eid:e.id, uid:mm.uid, c:mm.src === 'river' ? 'flood' : repCat(mm.peril), g:mm.src === 'river' ? 'R' : repGlyph[mm.peril] || '•', dmg:mm.damage ? 1 : 0, hl:e.id === selId ? 1 : 0}});
      else if (mm.src === 'quake') eq.push({type:'Feature', geometry:{type:'Point', coordinates:[mm.lon, mm.lat]}, properties:{eid:e.id, mag:mm.q.mag, color, k}});
    }
    if (e.family !== 'outlook' || e.pclass === 'high' || e.pclass === 'crit' || list.length < 25){
      const cx = (e.bbox[0] + e.bbox[2])/2, cy = (e.bbox[1] + e.bbox[3])/2;
      const short = e.family === 'quake' ? e.name.split(' — ')[1] : e.region;
      lbl.push({type:'Feature', geometry:{type:'Point', coordinates:[cx, cy]},
        properties:{eid:e.id, k, r:rank, sel:e.id === selId ? 1 : 0, t:`${short.toUpperCase()}\n${classInfo(k)[1].toUpperCase()}${e.score != null ? ' ' + e.score : ''}${e.demo ? ' · DEMO' : ''}`}});
    }
  });
  // Phase 2: footprints of the listed events, all current fire perimeters, tropical systems and ShakeMap intensity
  const fp = [], fires = [], trop = [], shake = [];
  const evFires = new Set();
  list.forEach(e => {
    for (const f of e.footprints || []){
      if (f.kind === 'fire' || f.kind === 'evac') continue;
      fp.push({type:'Feature', geometry:f.geom, properties:{eid:e.id, kind:f.kind, color:f.color, k:e.pclass || 'na'}});
    }
    for (const mm of e.members) if (mm.src === 'fire') evFires.add(mm.uid);
    const q = e.quake && P2.shake.get(e.quake.id);
    if (q) for (const p of q.polys) shake.push({type:'Feature', geometry:p.geom, properties:{eid:e.id, v:p.v, color:shakeColor(p.v)}});
  });
  const fireSrc = C.demo ? (DEMO_P2.fires || []) : (P2.fires ? P2.fires.list : []);
  for (const f of fireSrc){
    const p = f.properties || {}, id = 'W:' + (p.attr_UniqueFireIdentifier || p.attr_IncidentName || '');
    const ev = list.find(e => e.members.some(mm => mm.uid === id));
    if (selOnly && !ev) continue;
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
  const meshSrc = C.demo ? DEMO_P2.mesh : P2.mesh;
  const evac = [];
  for (const e of list){
    for (const mm of e.evacZones || []) evac.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, st:mm.z.status}});
    for (const mm of e.evacAlerts || []){
      const st = mm.peril === 'shelter' ? 'shelter' : 'order';
      if (mm.geom) evac.push({type:'Feature', geometry:mm.geom, properties:{eid:e.id, st}});
      else for (const f of mm.counties){ const c = CO.byFips.get(f); if (c) evac.push({type:'Feature', geometry:c.geom, properties:{eid:e.id, st, county:1}}); }   // whole county: outline only
    }
  }
  m.getSource('cat-evac').setData(fc(evac));
  m.getSource('cat-mesh').setData(fc(meshSrc && (!selOnly || (selOnly.mesh && selOnly.mesh.length)) ? meshSrc.bands.slice().sort((a, b) => a.properties.min_in - b.properties.min_in)
    .map(f => ({type:'Feature', geometry:f.geometry, properties:{min_in:+f.properties.min_in}})) : []));
  m.getSource('cat-fp').setData(fc(fp)); m.getSource('cat-fires').setData(fc(fires)); m.getSource('cat-trop').setData(fc(trop)); m.getSource('cat-shake').setData(fc(shake));
  m.getSource('cat-warn').setData(fc(warn)); m.getSource('cat-evcounty').setData(fc(evc)); m.getSource('cat-fcst').setData(fc(fcst));
  m.getSource('cat-obsfp').setData(fc(obsfp)); m.getSource('cat-rep').setData(fc(rep)); m.getSource('cat-eq').setData(fc(eq)); m.getSource('cat-label').setData(fc(lbl));
  const selF = [];
  if (sel) for (const mm of sel.members){
    if (mm.src === 'evacz' || mm.src === 'mesh' || mm.family === 'evac') continue;
    if (mm.geom) selF.push({type:'Feature', geometry:mm.geom, properties:{}});
    else if (mm.counties && mm.src === 'alert') for (const f of mm.counties){ const c = CO.byFips.get(f); if (c) selF.push({type:'Feature', geometry:c.geom, properties:{}}); }
  }
  m.getSource('cat-sel').setData(fc(selF));
  const kinds = new Set(fp.map(f => f.properties.kind));
  ONMAP = {hazards:hazardSet([...warn,...evc].map(f=>f.properties)), cls:new Set(list.map(e => e.pclass || 'na')), warn:warn.length + evc.filter(f => f.properties.kind !== 'watch').length > 0,
    watch:evc.some(f => f.properties.kind === 'watch'), fcst:fcst.length > 0, obs:obsfp.length > 0 || kinds.has('tornado') || kinds.has('damage'),
    rep:rep.length > 0, repDmg:rep.some(f => f.properties.dmg), quake:eq.length > 0, mesh:!!(meshSrc && meshSrc.bands.length), hailEst:kinds.has('hail'),
    wind:kinds.has('hwind50') || kinds.has('hwind64'), cone:trop.some(f => f.properties.k === 'cone'), storm:trop.some(f => f.properties.k === 'pt'),
    fire:fires.length > 0, shake:shake.length > 0, evac:new Set(evac.map(f => f.properties.st)), roads:null};
  renderRoads();
  renderLegend();
  keyFromView(); m.once('idle', keyFromView);
}
let ONMAP = null, keyTimer = null;
// 3.1.2: the map key lists what is drawn inside the current view, not everything loaded. Recomputed after every pan/zoom and data update.
function keyFromView(){
  const m = W.map; if (!m || !layersAdded) return;
  clearTimeout(keyTimer);
  keyTimer = setTimeout(() => updateKeyFromView(), 250);
}
function updateKeyFromView(box){
    const m = W.map;
    if (!m || !layersAdded || !CAT.active) return;
    const ids = Object.keys(m.style._layers).filter(id => /^cat-/.test(id) && !/^cat-(state-names|sel|county-line|density|label)/.test(id) && m.getLayoutProperty(id, 'visibility') === 'visible');
    let F = [];
    try { F = box ? m.queryRenderedFeatures(box,{layers:ids}) : m.queryRenderedFeatures({layers:ids}); } catch (e) { return; }
    const lay = new Map(); for (const f of F) (lay.get(f.layer.id) || lay.set(f.layer.id, []).get(f.layer.id)).push(f.properties || {});
    const has = id => lay.has(id), any = (...a) => a.some(has), props = (...a) => a.flatMap(id => lay.get(id) || []);
    const cls = new Set(props('cat-warn-fill', 'cat-warn-line', 'cat-evcounty-fill', 'cat-evcounty-line', 'cat-obsfp-line', 'cat-obsfp-fill', 'cat-eq-dot', 'cat-rep-dot',
      'cat-fp-hail', 'cat-fp-tor', 'cat-fp-wind').map(p => p.k).filter(Boolean));
    for (const p of props('cat-evcounty-wline')) if (p.k) cls.add(p.k);
    const rp = props('cat-rep-dot'), kinds = new Set(props('cat-fp-line', 'cat-fp-hail', 'cat-fp-tor', 'cat-fp-wind').map(p => p.kind));
    ONMAP = {view:true, cls, hazards:hazardSet(props('cat-evcounty-fill','cat-evcounty-line','cat-evcounty-wline','cat-warn-fill','cat-warn-line')), warn:any('cat-warn-fill', 'cat-warn-line', 'cat-evcounty-line'), watch:has('cat-evcounty-wline'), fcst:any('cat-fcst-fill', 'cat-fcst-line'),
      obs:any('cat-obsfp-line', 'cat-obsfp-fill', 'cat-fp-tor'), rep:rp.length > 0, repDmg:rp.some(p => p.dmg === 1 || p.dmg === '1'), quake:has('cat-eq-dot'),
      mesh:any('cat-mesh-fill', 'cat-mesh-line'), hailEst:kinds.has('hail'), wind:has('cat-fp-wind') || kinds.has('hwind50') || kinds.has('hwind64'),
      cone:any('cat-trop-cone', 'cat-trop-coneline'), storm:has('cat-trop-pt'), fire:any('cat-fire-fill', 'cat-fire-line'), shake:any('cat-shake-fill', 'cat-shake-line'),
      evac:new Set(props('cat-evac-fill', 'cat-evac-line', 'cat-evac-cline').map(p => p.st).filter(Boolean)),
      roads:props('cat-road-pt', 'cat-road-line', 'cat-road-pline').map(p => p.cause + (p.full === 1 || p.full === '1' ? '' : '-p'))};
    renderLegend();
    const vn = $('#rViewN'); if (vn) vn.textContent = roadsInView(roadList()).length;
}
// 3.0.1 map key: one compact column listing only what is drawn on the map right now (and switched on in Layers).
// The full list of layers, each with its swatch, is in the Layers panel. The key can be folded; the choice is remembered.
function renderLegend(){
  const L = $('#kLegend'); if (!L) return;
  const O = ONMAP || {cls:new Set()}, on = k => C.layers[k];
  const sw = (c, extra = '') => `<span class="lg-sw" style="background:${c};${extra}"></span>`;
  const item = (s1, t) => `<span class="it">${s1}<span>${t}</span></span>`;
  const row = (...items) => { const x = items.filter(Boolean); return x.length ? `<div class="row">${x.join('')}</div>` : ''; };
  const pri = [['crit', '◆ Critical'], ['high', '▲ High'], ['elev', '● Elevated'], ['mon', '○ Monitor']];
  const ramp = (cols, labels) => `<span class="it"><span class="lg-ramp">${cols.map((c, i) => `<span style="background:${c}">${labels[i]}</span>`).join('')}</span></span>`;
  const hailSrc = on('mesh') && O.mesh && on('hailswath') && O.hailEst ? 'radar & reports' : on('mesh') && O.mesh ? 'radar-estimated' : 'estimated from reports';
  const RO = !!C.roadsOnly;
  const rIco = (k, hollow) => `<span class="lg-road${hollow ? ' p' : ''}" style="--c:${ROAD_CAUSE[k].color}">${esc(ROAD_CAUSE[k].letter)}</span>`;
  const rSet = new Set(O.roads || []), rCauses = Object.keys(ROAD_CAUSE).filter(k => rSet.has(k) || rSet.has(k + '-p'));
  const roadRow = roadsShown() && (rCauses.length || !O.view) ? row(...(O.view ? rCauses : Object.keys(ROAD_CAUSE).filter(k => C.roadCauses[k] !== false))
      .map(k => item(rIco(k, !rSet.has(k) && rSet.has(k + '-p')), 'Closed: ' + ROAD_CAUSE[k].short.toLowerCase())),
    [...rSet].some(x => /-p$/.test(x)) && item(rIco('weather', true), 'Hollow / dashed: lanes closed')) : '';
  const rows = RO ? (roadRow || '') + (roadRow ? '' : '<div class="row"><span class="k-note">No current road closures in this view (check Roads feed status)</span></div>') : [
    row(...Object.entries(HAZARD_COLOR).filter(([h])=>on('warnings') && O.hazards?.has(h)).map(([h,c])=>item(sw(c),h))),
    row(...pri.filter(([k]) => !O.view || O.cls.has(k) || (k === 'mon' && O.cls.has('na'))).map(([k, t]) => item(sw(PCOLOR[k]), t + ' priority'))),
    row(O.obs && on('surveys') && item('<span class="lg-ln"></span>', 'Surveyed / observed'), O.warn && on('warnings') && item('<span class="lg-ln dot"></span>', 'Warning area'),
      O.watch && on('warnings') && item('<span class="lg-ln dash" style="border-color:currentColor"></span>', 'Watch'),
      O.fcst && on('forecast') && item('<span class="lg-ln dash" style="border-color:#f8961e"></span>', 'Forecast risk')),
    row(O.rep && item('<span class="lg-dot" style="background:' + REPORT_BLUE.general + ';border-color:#0d1620"></span>', 'Storm report — no damage described'), O.repDmg && item('<span class="lg-dot" style="background:' + REPORT_BLUE.damage + '"></span>', 'Storm report — describes damage'),
      O.quake && on('quakes') && item('<span class="lg-dot" style="background:transparent;border-color:#e7edf3"></span>', 'Earthquake')),
    ((on('mesh') && O.mesh) || (on('hailswath') && O.hailEst)) ? `<div class="row">${ramp(HAIL_RAMP.map(x => x[1]), ['¾', '1', '1½', '2', '2½', '3+'])}<span class="it"><span>Hail size, in (${hailSrc})</span></span></div>` : '',
    row(on('tropical') && O.wind && item(sw(WIND50) + sw(WIND64), 'Hurricane wind 58+ · 74+ mph'), on('tropical') && O.cone && item('<span class="lg-ln dash" style="border-color:#e9eef3"></span>', 'Forecast cone')),
    row(...(on('evac') && O.evac ? ['order', 'warning', 'shelter', 'advisory'].filter(k => O.evac.has(k)).map(k => item(`<span class="lg-sw ev-${k}"></span>`, EVAC_NAME[k])) : [])),
    row(on('fires') && O.fire && item('<span class="lg-sw hatch"></span>', 'Wildfire perimeter'),
      on('shake') && O.shake && item(sw(shakeColor(5)) + sw(shakeColor(6)) + sw(shakeColor(7)), 'Shaking V · VI · VII+')),
    row(on('rain') && item(sw('linear-gradient(90deg,#7fcdff,#1e6eff,#ffd43b,#ff6b6b)'), `Rainfall, last ${C.rainH} h (radar)`),
      on('density') && item(sw('linear-gradient(90deg,#14232f,#3b8bc2,#cde9ff)'), 'People per mi²')),
    on('outage') ? `<div class="row">${ramp(['#94a3b8', ...OUT_RAMP.map(x => x[1])], ['?%', ...OUT_RAMP.map(x => x[0])])}<span class="it"><span>${P2.power ? 'Customers without power, % (' + (P2.power.backup ? backupCredit : 'ODIN') + '; ?% = count known, denominator unknown) · ' + esc((powerDelayed(P2.power.generated) ? 'Delayed · ' : '') + 'As of ' + when(P2.power.generated)) : esc(outageNote())}</span></span></div>` : '',
    roadRow
  ].join('');
  L.classList.toggle('min', !!C.legendMin);
  L.innerHTML = `<span class="hd" role="button" tabindex="0" aria-expanded="${!C.legendMin}">${RO ? 'Road closures' : 'Map key'}${O.view ? ' <span class="k-note" style="font-weight:400">· in view</span>' : ''} <span>${C.legendMin ? '▸' : '▾'}</span></span>` +
    (rows || '<div class="row"><span class="k-note">Nothing from the CAT layers in this view</span></div>');
}
function evacNote(){
  const st = srcStatus('evac', 10);
  return `<label class="sub">Nationwide: NWS-relayed orders. California: Cal OES zones (${esc(st)}).</label>`;
}
function meshNote(){
  const s = W.SRC.mesh, st = srcStatus('mesh', 45, 120);
  if (C.demo) return '<label class="sub">Demonstration cells</label>';
  if (st === 'Current') return `<label class="sub">24-h maximum, valid ${esc(when(s.dataTime))}</label>`;
  if (st === 'Pending') return '<label class="sub">Loading…</label>';
  return `<label class="sub">${esc(st)}${s && s.error ? ': ' + esc(W.clip(s.error, 90)) : ''}</label>`;
}
function renderLayers(){
  const P = $('#kLayers'); P.hidden = !layersOpen; $('#kLayersBtn').setAttribute('aria-expanded', String(layersOpen));
  $('#kLayersBtn').classList.toggle('on', layersOpen);
  if (!layersOpen) return;
  const SWX = {mesh:`<span class="lg-ramp mini">${HAIL_RAMP.map(x => `<span style="background:${x[1]}"></span>`).join('')}</span>`,
    hailswath:`<span class="lg-ramp mini">${HAIL_RAMP.map(x => `<span style="background:${x[1]}"></span>`).join('')}</span>`,
    tropical:`<span class="lg-sw" style="background:${WIND50}"></span><span class="lg-sw" style="background:${WIND64}"></span>`, fires:'<span class="lg-sw hatch"></span>',
    shake:[5, 6, 7].map(v => `<span class="lg-sw" style="background:${shakeColor(v)}"></span>`).join(''), warnings:Object.values(HAZARD_COLOR).map(c=>`<span class="lg-sw" style="background:${c}"></span>`).join(''),
    forecast:'<span class="lg-ln dash" style="border-color:#f8961e"></span>', surveys:'<span class="lg-ln"></span>', dmgrep:'<span class="lg-dot"></span>',
    evac:'<span class="lg-sw ev-order"></span><span class="lg-sw ev-warning"></span><span class="lg-sw ev-shelter"></span>',
    roads:Object.values(ROAD_CAUSE).map(v => `<span class="lg-road" style="--c:${v.color}">${esc(v.letter)}</span>`).join('')};
  const cb = (k, t) => `<label><input type="checkbox" data-l="${k}" ${C.layers[k] ? 'checked' : ''}> ${t}${SWX[k] ? ` <span class="lsw">${SWX[k]}</span>` : ''}</label>`;
  const pend = (t, why) => `<div class="pend"><span>${t}</span><em>${why}</em></div>`;
  const rainSel = `<label class="sub">Rainfall period <select id="kRainH">${[24, 48, 72].map(hh => `<option value="${hh}" ${C.rainH === hh ? 'selected' : ''}>${hh} hours</option>`).join('')}</select></label>`;
  P.innerHTML = `<h4>Events</h4>${cb('labels', 'Active catastrophe events (labels)')}${cb('warnings', 'Weather watches & warnings')}${cb('forecast', 'Forecast threats (SPC outlook)')}${cb('evac', 'Evacuations (orders, warnings, shelter in place)')}${evacNote()}
    <h4>Footprints</h4>${cb('mesh', 'Radar hail swaths (MRMS MESH, radar-estimated)')}${meshNote()}${cb('hailswath', 'Estimated hail swaths (from reports)')}${cb('surveys', 'Surveyed tornado / damage paths')}${cb('tropical', 'Hurricanes: cone, track & wind swath')}
    ${cb('fires', 'Wildfire perimeters')}${cb('shake', 'Earthquake shaking (ShakeMap)')}
    <h4>Public reports</h4>${cb('dmgrep', 'Reported storm damage')}${cb('hail', 'Hail reports')}${cb('tornado', 'Tornado reports')}${cb('wind', 'Wind reports')}${cb('flood', 'Flash flooding & river gauges')}${cb('winter', 'Winter storms / freeze reports')}
    <h4>Transportation (separate from events)</h4>${cb('roads', 'Road closures (state DOT)')}<label class="sub">Storm-related, construction and other closures, labeled by cause. More options under Roads.</label>
    <h4>Other hazards & context</h4>${cb('quakes', 'Earthquakes')}${cb('rain', 'Rainfall (radar estimate)')}${C.layers.rain ? rainSel : ''}${cb('density', 'Population density (Census)')}${cb('outage', 'Power outages (% of customers out)')}${C.layers.outage ? `<label class="sub">${esc(outageNote())}${P2.power?.backup ? ' · '+backupCredit : ''}</label>` : ''}
    ${cb('statenames', 'State names')}${cb('radar', 'Weather radar (latest)')}${cb('counties', 'County boundaries')}${cb('states', 'State boundaries')}${cb('pins', 'My pins (private to this device)')}
    <h4>Overlay opacity</h4><input type="range" min="0.15" max="1" step="0.05" value="${C.opacity}" id="kOpacity" aria-label="Overlay opacity">
    <h4>Not available yet</h4>${pend('Storm surge inundation', 'Later phase')}
    ${pend('Public building footprints', 'Phase 4')}`;
  $$('[data-l]', P).forEach(x => x.addEventListener('change', () => { C.layers[x.dataset.l] = x.checked; saveC(); applyLayers(); if (x.dataset.l === 'roads') renderRoads(); renderLegend(); keyFromView();
    if (x.dataset.l === 'rain' || x.dataset.l === 'outage') renderLayers(); }));
  const rh = $('#kRainH'); if (rh) rh.addEventListener('change', () => { C.rainH = +rh.value; saveC(); applyLayers(); renderLegend(); });
  $('#kOpacity').addEventListener('input', e => { C.opacity = +e.target.value; saveC(); applyLayers(); });
}

// ---------------------------------------------------------------- 3.2: road closures panel, detail and export
function setRoadsOnly(on){
  C.roadsOnly = !!on; saveC();
  applyLayers(); renderRoads(); renderLegend(); keyFromView();
}
function roadStateRows(){
  const R = roadSrc(), st = (R && R.states) || {};
  const counts = {}; for (const f of R ? R.feats : []) counts[f.properties.st] = (counts[f.properties.st] || 0) + 1;
  const keys = C.demo ? Object.keys(st) : ROAD_STATES;
  return keys.map(k => {
    const s = st[k] || {};
    const status = C.demo ? 'Demonstration' : s.ok === true && R && (!R.generated || Date.now()-R.generated>45*60000) ? 'Delayed · earlier data' : s.ok === true ? (s.kept_previous ? 'Feed down · earlier data' : s.warning && !s.count ? 'No current data' : 'Current')
      : s.ok === false ? 'Feed down' : s.needs ? 'Off · ' + s.needs : R ? 'Not collected' : 'Loading';
    const cls = /^Current|^Demonstration/.test(status) ? 'Current' : /^Off|^Not/.test(status) ? 'Pending' : /earlier|No current/.test(status) ? 'Delayed' : 'Unavailable';
    const note = s.warning || s.error || '';
    return `<tr><td><b>${esc(k)}</b> <span class="k-note">${esc(s.name || '')}</span></td><td style="text-align:right">${counts[k] || 0}</td><td class="k-stat ${cls}">${esc(status)}</td></tr>` +
      (note && !s.needs ? `<tr><td colspan="3" class="k-note" style="padding-top:0">${esc(W.clip(note, 140))}</td></tr>` : '');
  }).join('');
}
function renderRoadsPanel(){
  const P = $('#kRoads'); if (!P) return;
  P.hidden = !roadsOpen; $('#kRoadsBtn').setAttribute('aria-expanded', String(roadsOpen)); $('#kRoadsBtn').classList.toggle('on', roadsOpen);
  if (!roadsOpen) return;
  const R = roadSrc(), all = R ? R.feats : [], list = roadList(), inView = roadsInView(list);
  const by = k => all.filter(f => f.properties.cause === k).length;
  const st = srcStatus('roads', 30, 45), sr = W.SRC.roads;
  const gen = R && R.generated ? when(R.generated) : '—';
  P.innerHTML = `<h4>Road closures</h4>
    <label><input type="checkbox" id="rOn" ${C.layers.roads || C.roadsOnly ? 'checked' : ''}> Show road closures on the map</label>
    <div class="k-exp" style="margin:.35em 0"><button id="rOnly" class="${C.roadsOnly ? 'on' : ''}" aria-pressed="${!!C.roadsOnly}">${C.roadsOnly ? 'Show weather layers again' : 'Closures only (hide weather layers)'}</button></div>
    <h4>Cause</h4>${Object.entries(ROAD_CAUSE).map(([k, v]) => `<label><input type="checkbox" data-rc="${k}" ${C.roadCauses[k] !== false ? 'checked' : ''}>
      <span class="lg-road" style="--c:${v.color}">${esc(v.letter)}</span> ${esc(v.label)} <span class="k-note">(${by(k)})</span></label>`).join('')}
    <label><input type="checkbox" id="rFull" ${C.roadFullOnly ? 'checked' : ''}> Full closures only (hide storm-related lane closures)</label>
    <h4>Export closures <span class="k-note" style="font-weight:400">· <span id="rViewN">${inView.length}</span> in view · ${list.length} with these filters</span></h4>
    <div class="k-exp"><button data-rx="csv:view">In view (CSV)</button><button data-rx="geo:view">In view (GeoJSON)</button><button data-rx="kml:view">In view (KML)</button></div>
    <div class="k-exp"><button data-rx="csv:all">All (CSV)</button><button data-rx="geo:all">All (GeoJSON)</button><button data-rx="kml:all">All (KML)</button></div>
    <h4>States</h4><table class="k-tbl k-rst"><tbody>${roadStateRows()}</tbody></table>
    <label class="sub">${C.demo ? 'Demonstration closures (labeled DEMO); live closures are not shown in demonstration mode.' :
      `State DOT traveler information, collected every 15 minutes · file written ${esc(gen)} · ${esc(st)}${sr && sr.error ? ': ' + esc(W.clip(sr.error, 90)) : ''}`}</label>
    <label class="sub">Full closures of any cause; lane closures only when storm-related. Kept apart from events: never scored or grouped. Confirm with the state 511 service before travel.</label>`;
  $('#rOn', P).addEventListener('change', e => { C.layers.roads = e.target.checked; if (!e.target.checked) C.roadsOnly = false; saveC(); applyLayers(); renderRoads(); renderLegend(); keyFromView(); if (layersOpen) renderLayers(); });
  $('#rOnly', P).addEventListener('click', () => { if (!C.roadsOnly) C.layers.roads = true; setRoadsOnly(!C.roadsOnly); });
  $$('[data-rc]', P).forEach(x => x.addEventListener('change', () => { C.roadCauses[x.dataset.rc] = x.checked; saveC(); renderRoads(); keyFromView(); }));
  $('#rFull', P).addEventListener('change', e => { C.roadFullOnly = e.target.checked; saveC(); renderRoads(); keyFromView(); });
  $$('[data-rx]', P).forEach(b => b.addEventListener('click', () => { const [k, scope] = b.dataset.rx.split(':'); exportRoads(k, scope); }));
}
const roadKind = p => p.full ? 'Road closed' : 'Lanes closed';
const roadWhen = t => t ? (/Z$/.test(t) ? when(Date.parse(t)) : t.replace('T', ' ').slice(0, 16) + ' local') : '';
function openRoad(id){
  const R = roadSrc(), f = R && R.feats.find(x => x.properties.id === id); if (!f) return;
  const p = f.properties, c = ROAD_CAUSE[p.cause];
  const row = (k, v) => v ? `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>` : '';
  openModal(`${roadKind(p)}: ${p.road || p.st}`, `<p><span class="k-tag road" style="--c:${c.color}">${esc(c.label)}</span> <span class="k-tag">${esc(roadKind(p))}</span>${C.demo || p.src === 'Demonstration' ? ' <span class="k-tag">DEMO</span>' : ''}</p>
    <p>${esc(p.desc || '')}</p>
    <table class="k-tbl">${row('State', p.st)}${row('Road', p.road)}${row('Direction', p.dir)}${row('County', p.county)}${row('Reported type', p.sub)}
      ${row('Started', roadWhen(p.start))}${row('Expected to end', roadWhen(p.end))}${row('Updated', roadWhen(p.upd))}${row('Source', p.src)}</table>
    <p class="k-note">Road closures are shown for situational awareness. They are not part of any catastrophe event or score. Closures change quickly; confirm with the state's 511 service.</p>
    <div class="k-exp"><button id="rZoom">${ICON.zoom}<span>Zoom to closure</span></button></div>`);
  $('#rZoom').addEventListener('click', () => { closeModal(); focusRoad(f); });
}
function focusRoad(f){
  const m = W.map; if (!m) return;
  const b = bboxOf(f.geometry), pad = .02;
  m.fitBounds([[b[0] - pad, b[1] - pad], [b[2] + pad, b[3] + pad]], {padding:80*W.S, maxZoom:12, duration:900});
  if (m.getSource('cat-focus')) m.getSource('cat-focus').setData({type:'FeatureCollection', features:[{type:'Feature', geometry:f.geometry.type === 'Point' ? f.geometry :
    f.geometry, properties:{}}, {type:'Feature', geometry:{type:'Point', coordinates:f.properties.at || f.geometry.coordinates}, properties:{}}]});
}
function exportRoads(kind, scope){
  const list = scope === 'view' ? roadsInView(roadList()) : roadList();
  if (!list.length){ infoToast('No road closures to export with these settings'); return; }
  const R = roadSrc(), demo = C.demo, tag = (demo ? 'DEMO-' : '') + stamp() + (scope === 'view' ? '-view' : '');
  const filt = [Object.keys(ROAD_CAUSE).filter(k => C.roadCauses[k] !== false).map(k => ROAD_CAUSE[k].short).join(' + '), C.roadFullOnly ? 'full closures only' : '',
    scope === 'view' ? 'current map view' : 'all collected states'].filter(Boolean).join(', ');
  const notice = 'State DOT traveler information (public). Closures change quickly; confirm with the state 511 service. Not part of any catastrophe event, score, coverage or claim determination.';
  if (kind === 'csv'){
    const rows = list.map(f => { const p = f.properties, at = p.at || f.geometry.coordinates;
      return [p.id, p.st, ROAD_CAUSE[p.cause].label, p.full ? 'Full closure' : 'Lanes closed', p.road, p.dir, p.county, p.sub, p.desc, p.start || '', p.end || '', p.upd || '', p.src,
        at ? at[1] : null, at ? at[0] : null, demo ? 'yes' : 'no']; });
    download(`road-closures-${tag}.csv`, toCSV(['closure_id', 'state', 'cause', 'closure', 'road', 'direction', 'county', 'reported_type', 'description', 'start', 'expected_end',
      'updated', 'source', 'latitude', 'longitude', 'demonstration'], rows), 'text/csv');
  } else if (kind === 'geo'){
    download(`road-closures-${tag}.geojson`, JSON.stringify({type:'FeatureCollection', name:'Road closures' + (demo ? ' (DEMO)' : ''), generated:new Date().toISOString(),
      data_time:R && R.generated ? new Date(R.generated).toISOString() : null, filters:filt, notice, demonstration:demo,
      features:list.map(f => ({type:'Feature', geometry:f.geometry, properties:Object.assign({}, f.properties, {cause_label:ROAD_CAUSE[f.properties.cause].label,
        closure:f.properties.full ? 'Full closure' : 'Lanes closed', at:undefined})}))}), 'application/geo+json');
  } else {
    const folders = Object.entries(ROAD_CAUSE).map(([k, v]) => ({name:v.label, features:list.filter(f => f.properties.cause === k).flatMap(f => {
      const p = f.properties, d = `${roadKind(p)}. ${p.desc || ''}`, data = {state:p.st, cause:v.label, closure:p.full ? 'Full closure' : 'Lanes closed', road:p.road, direction:p.dir,
        county:p.county, start:p.start || '', expected_end:p.end || '', updated:p.upd || '', source:p.src, demonstration:demo ? 'yes' : 'no'};
      const nm = `${p.road || p.st}${demo ? ' (DEMO)' : ''}`;
      const out = [{name:nm, description:d, geom:{type:'Point', coordinates:p.at || f.geometry.coordinates}, style:'road_' + k, data}];
      if (f.geometry.type !== 'Point') out.push({name:nm + ' (segment)', description:d, geom:f.geometry, style:'road_' + k + '_line', data});
      return out;
    })}));
    const styles = {};
    for (const [k, v] of Object.entries(ROAD_CAUSE)){ styles['road_' + k] = {color:k === 'construction' ? '#f08c00' : v.color, scale:.8, label:0};
      styles['road_' + k + '_line'] = {color:k === 'construction' ? '#f08c00' : v.color, width:4, fillOpacity:0}; }
    download(`road-closures-${tag}.kml`, window.CATX.kml({name:'Road closures' + (demo ? ' (DEMO)' : ''), description:`${notice} Filters: ${filt}.`, styles, folders}),
      'application/vnd.google-earth.kml+xml');
  }
}

// ---------------------------------------------------------------- selection & detail
// Event selection is temporary. All Events always returns to the national extent.
function select(id, fromList){
  selId = id; detailOpen = true;
  $('#kZoomEv span').textContent = 'Zoom to event';
  $('#kDetail').hidden = false; $('#kZoomEv').hidden = false; $('#kAllEv').hidden = false;
  render();
  zoomToEvent(id);
  $('#kDBody').scrollTop = 0;
}
function clearEventSelection(){
  if (W.map && W.map.getSource('cat-focus')) W.map.getSource('cat-focus').setData({type:'FeatureCollection', features:[]});
  detailOpen = false; selId = null; $('#kDetail').hidden = true; $('#kZoomEv').hidden = true; $('#kAllEv').hidden = true;
  $('#kCaption').hidden = true;
}
function closeDetail(){
  clearEventSelection();
  render();
  fitArea('us',0);
}
function zoomToEvent(id){
  viewVersion++;
  const e = EVENTS.find(x => x.id === id), m = W.map; if (!e || !m) return;
  const b = e.bbox, pad = Math.max(0.15, (b[2] - b[0])*.15);
  m.fitBounds([[b[0] - pad, b[1] - pad], [b[2] + pad, b[3] + pad]], {padding:40, maxZoom:9, duration:1200, retainPadding:false});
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
  const reps = e.reports.slice().sort((a, b) => Number(!!b.damage) - Number(!!a.damage) || b.t1 - a.t1).slice(0, 25).map(m => `<div class="k-rep" ${flyAttr(m)}><b>${esc(m.r.type)}${m.r.mag != null ? ' · ' + esc(m.r.mag) + ' ' + esc(String(m.r.unit).toLowerCase()) : ''}${m.damage ? ' · <span style="color:var(--m-teal)">describes damage</span>' : ''}</b>
    <span class="k-note">${esc(m.r.city)}${m.r.state ? ', ' + esc(m.r.state) : ''} · ${esc(when(m.t1))} · ${esc(m.r.source || '')} · ${evidenceOf(m.r)}</span>${m.r.remark ? `<div>${esc(W.clip(m.r.remark, 300))}</div>` : ''}</div>`).join('');
  const relatedAlerts = e.related.filter(m => m.src === 'alert' && m.a);
  const warns = e.alerts.concat(relatedAlerts).sort((a, b) => b.a.sent - a.a.sent).slice(0, 20).map(m => `<li ${flyAttr(m)}>${esc(m.a.event)} — ${esc(m.a.sender)} · issued ${esc(when(m.a.sent))} · ${m.active ? 'in effect until ' + esc(when(m.a.expires)) : 'expired ' + esc(when(m.a.expires))} · <a href="#" data-alert="${esc(m.uid)}">Read alert</a></li>`).join('');
  const surv = e.surveys.map(m => { const p = m.f.properties || {}; return `<li ${flyAttr(m)}>${esc(m.ef || p.efscale || 'Damage')} path · ${p.length ? (+p.length).toFixed(1) + ' mi long' : ''}${p.width ? ' · ' + Math.round(p.width) + ' yd wide' : ''}${+p.injuries ? ' · ' + p.injuries + ' injured' : ''}${+p.fatalities ? ' · ' + p.fatalities + ' killed' : ''} · ${esc(when(m.t0))}${p.comments ? '<br><span class="k-note">' + esc(W.clip(p.comments, 260)) + '</span>' : ''}</li>`; }).join('');
  const limits = eventLimits(e);
  const srcLinks = [
    e.alerts.length && '<a href="https://www.weather.gov/" target="_blank" rel="noopener">National Weather Service</a>',
    e.reports.length && '<a href="https://mesonet.agron.iastate.edu/lsr/" target="_blank" rel="noopener">NWS Local Storm Reports (IEM)</a>',
    e.surveys.length && '<a href="https://apps.dat.noaa.gov/StormDamage/DamageViewer/" target="_blank" rel="noopener">NWS Damage Assessment Toolkit</a>',
    e.rivers.length && '<a href="https://water.noaa.gov/" target="_blank" rel="noopener">National Water Prediction Service</a>',
    e.quake && `<a href="${esc(e.quake.url || 'https://earthquake.usgs.gov/')}" target="_blank" rel="noopener">USGS event page</a>`,
    e.fcst.length && '<a href="https://www.spc.noaa.gov/products/outlook/" target="_blank" rel="noopener">SPC convective outlooks</a>',
    e.storm && '<a href="https://www.nhc.noaa.gov/" target="_blank" rel="noopener">National Hurricane Center</a>',
    e.fires && e.fires.length && '<a href="https://data-nifc.opendata.arcgis.com/" target="_blank" rel="noopener">NIFC wildfire perimeters</a>',
    e.mesh && e.mesh.length && '<a href="https://www.nssl.noaa.gov/projects/mrms/" target="_blank" rel="noopener">NOAA MRMS (MESH)</a>',
    e.rivfc && e.rivfc.length && '<a href="https://water.noaa.gov/" target="_blank" rel="noopener">NWS river forecasts</a>'
  ].filter(Boolean);
  const ts = SOURCES.filter(([kk]) => W.SRC[kk] && W.SRC[kk].lastSuccess).map(([kk, n]) => `${esc(n)}: ${esc(when(W.SRC[kk].lastSuccess))}`).join(' · ');
  const ops = [...new Set(e.damageChars.flatMap(p => DAMAGE[p].ops))];
  B.innerHTML = `
    ${e.demo ? '<div class="k-demo" style="margin-top:.6em">DEMONSTRATION EVENT — simulated, not live data</div>' : ''}
    <h2>${esc(e.name)}</h2>
    ${e.isFloodWatch ? '<p><b>Watch area</b> · ' + esc(e.states.join(', ')) + ' · ' + e.counties.size + ' counties</p>' : ''}
    <div class="pc-${k}" style="display:flex;gap:.6em;align-items:center;flex-wrap:wrap;margin:.3em 0 .2em">
      <span class="k-badge">${glyph} ${label}${e.score != null ? ' — ' + e.score + '/100' : ''}</span>
      <span class="k-tag">${st[1]} ${esc(st[0])}</span><span class="k-tag">${esc(e.status)}</span><span class="k-tag">Confidence: ${esc(e.confidence)}</span>
    </div>
    <div class="k-exp" style="margin:.4em 0"><button data-x="ev-brief" class="on">${ICON.doc} Event briefing</button><button data-x="ev-img">${hasAfterImagery(e) ? 'Before / after imagery' : 'Imagery'}</button><button data-x="ev-pdf">Event report (PDF)</button></div>
    <h3>Event identification</h3>
    <dl class="k-kv">${row('Reference', `<b>${esc(e.id)}</b> <span class="k-note">(Weather Wall reference, not an industry catastrophe number)</span>`)}
      ${row('Type', esc(e.type))}${row('Perils', esc([...e.perils].map(p => DAMAGE[p] ? DAMAGE[p].label : ({evac:'Evacuation', shelter:'Shelter in place'})[p] || p).join(', ')))}
      ${row('Started', esc(when(e.t0)))}${row('Last update', esc(when(e.upd)) + ' (' + esc(ago(e.upd)) + ')')}${row('Status', esc(e.status))}</dl>
    <h3>Severity</h3>
    <dl class="k-kv">${sevRows || row('Measurements', '<span class="k-note">None available yet</span>')}</dl>
    ${flags.length ? `<p>${flags.map(x => `<span class="k-tag up">${esc(x)}</span>`).join(' ')}</p>` : ''}
    <h3>Potential damage characteristics</h3>
    <ul class="k-list2">${e.damageChars.map(p => `<li><b>${esc(DAMAGE[p].label)}:</b> potential ${esc(dmgText(p))}</li>`).join('')}</ul>
    ${ops.length ? `<p class="k-note">Possible operational impact: ${esc(ops.join(', ').toLowerCase())}.</p>` : ''}
    <p class="k-note">Typical damage for these perils — not verified damage unless a public report below describes it.</p>
    <h3>Recommended action</h3>
    <div class="k-reco">${recommend(e).map(esc).join('<br>')}<div class="k-note" style="margin-top:.4em">Public monitoring guidance only. Does not determine coverage, insured losses or claim eligibility.</div></div>
    ${evacHtml(e)}
    <h3>Geographic impact</h3>
    <dl class="k-kv">${row('States', esc(e.states.join(', ') || '—'))}${row('Counties of concern', e.counties.size + (CO.ready ? '' : ' (boundaries loading)'))}
      ${row('Estimated impact area', e.impactArea != null ? fmtMi(e.impactArea) + ' mi² ' + tagEv(e.footprints.some(f => f.est) ? (e.footprints.every(f => f.est) ? 'Estimated' : 'Estimated + surveyed') : 'Surveyed / mapped') : 'N/A')}
      ${e.warnedArea != null ? row('Warning polygon area', fmtN(e.warnedArea) + ' mi² <span class="k-ev-tag">Official warning — not impact</span>') : ''}
      ${e.countyAlertArea != null ? row('County-based alert area', fmtN(e.countyAlertArea) + ' mi² <span class="k-ev-tag">Whole counties</span>') : ''}
      ${e.forecastArea != null ? row('Forecast threat area', fmtN(e.forecastArea) + ' mi² <span class="k-ev-tag">Forecast</span>') : ''}
      ${row('Power outages', powerRow(e))}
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
    ${escalationHtml(e)}
    ${e.alertHits && e.alertHits.length ? `<h3>CAT alert conditions met</h3><ul class="k-list2">${e.alertHits.map(h => `<li>${esc(h.text)}</li>`).join('')}</ul>` : ''}
    <h3>Supporting evidence</h3>
    ${warns ? `<p><b>Related warnings & watches (${e.alerts.length + e.related.length})</b></p><ul class="k-list2">${warns}</ul>` : ''}
    ${relatedAlerts.length ? '<p class="k-note">Nearby watches are listed for context only; they do not enlarge this event\'s counties or footprint.</p>' : ''}
    ${surv ? `<p><b>Official damage surveys</b></p><ul class="k-list2">${surv}</ul>` : ''}
    ${e.rivers.length ? `<p><b>River gauges in flood</b></p><ul class="k-list2">${e.rivers.map(m => `<li ${flyAttr(m)}>${esc(m.f.properties.location)} — ${esc(m.river)} flooding (${esc(m.f.properties.observed)} ${esc(m.f.properties.units || '')})</li>`).join('')}</ul>` : ''}
    ${e.storm ? `<p><b>Tropical cyclone (NHC advisory ${esc(e.storm.adv)})</b></p><ul class="k-list2"><li>${esc(e.storm.kind)} ${esc(e.storm.name)}${e.storm.kt ? ' · ' + Math.round(e.storm.kt*1.15078/5)*5 + ' mph sustained' : ''}${e.storm.mslp && e.storm.mslp < 1100 ? ' · ' + e.storm.mslp + ' mb' : ''} · center ${e.storm.lat.toFixed(1)}°N ${Math.abs(e.storm.lon).toFixed(1)}°W${e.storm.advDate ? ' · ' + esc(e.storm.advDate) : ''}</li>
      <li class="k-note">The forecast cone shows where the center may track; impacts extend well beyond it. Wind swaths show where 50-kt and 64-kt winds have already occurred.</li></ul>` : ''}
    ${e.fires && e.fires.length ? `<p><b>Wildfire perimeters (NIFC)</b></p><ul class="k-list2">${e.fires.map(m => `<li ${flyAttr(m)}>${esc(m.fire.name)} · ${fmtN(m.fire.acres)} acres${m.fire.contained != null ? ' · ' + m.fire.contained + '% contained' : ''}${m.fire.county ? ' · ' + esc(m.fire.county) + ' County' : ''}${m.fire.state ? ', ' + esc(m.fire.state) : ''} · discovered ${esc(when(m.fire.discovered))} · perimeter updated ${esc(when(m.fire.updated))}</li>`).join('')}</ul>` : ''}
    ${e.rivfc && e.rivfc.length ? `<p><b>River gauges forecast to flood</b></p><ul class="k-list2">${e.rivfc.map(m => { const p = m.f.properties; return `<li ${flyAttr(m)}>${esc(p.location)}${p.waterbody ? ' (' + esc(p.waterbody) + ')' : ''} — forecast ${esc(m.river)} flooding${p.forecast != null ? ', crest ' + esc(p.forecast) + ' ' + esc(p.units || '') : ''}${p.flood != null ? ' · flood stage ' + esc(p.flood) : ''}</li>`; }).join('')}</ul>` : ''}
    ${e.quake ? `<p><b>Earthquake</b></p><ul class="k-list2"><li>M${e.quake.mag.toFixed(1)} ${esc(e.quake.place)} · ${esc(when(e.quake.time))} · ${Math.round(e.quake.depth || 0)} km deep${e.quake.felt ? ' · ' + fmtN(e.quake.felt) + ' felt reports' : ''}</li></ul>` : ''}
    ${reps ? `<p><b>Public storm reports (${e.reports.length}, ${e.damageReports.length} describing damage)</b> ${e.damageReports.length ? `<button id="kDetailDamage">View all ${e.damageReports.length} damage reports</button>` : ''}</p>${reps}${e.reports.length > 25 ? '<p class="k-note">Showing 25 reports, damage reports first.</p>' : ''}` : '<p class="k-note">No public storm reports linked to this event yet.</p>'}
    <h3>Sources & timestamps</h3>
    <p>${srcLinks.join(' · ') || '<span class="k-note">—</span>'}</p><p class="k-note">${ts}</p>
    <h3>Confidence & limitations</h3>
    <p><b>Confidence: ${esc(e.confidence)}.</b> <span class="k-note">Based on how many priority factors are known and whether the event has been observed, reported or surveyed. Separate from the priority score.</span></p>
    <ul class="k-list2 k-note">${limits.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Export for Exposure Analysis</h3>
    <p class="k-note">Public event data only: counties, footprints and measurements. No pins, notes or insured information are ever included.</p>
    <div class="k-exp"><button data-x="ev-co">Counties (CSV)</button><button data-x="ev-geo">Footprints & reports (GeoJSON)</button>
      <button data-x="ev-kml">Footprints & reports (KML)</button><button data-x="ev-pdf">Event report (PDF)</button></div>
    <p class="k-note">CSV opens in Excel. GeoJSON and KML use WGS84 coordinates and label each shape as a warning polygon, forecast area, radar-estimated, estimated, officially surveyed or mapped footprint.</p>`;
  $$('[data-x]', B).forEach(b => b.addEventListener('click', () => doExport(b.dataset.x, e)));
  $('#kDetailDamage', B)?.addEventListener('click', () => openReports());
  wireFly(B, e);
}
function evacHtml(e){
  const Z = e.evacZones || [], A = e.evacAlerts || [];
  if (!Z.length && !A.length) return '';
  const zr = Z.slice().sort((a, b) => ['order', 'shelter', 'warning', 'advisory'].indexOf(a.z.status) - ['order', 'shelter', 'warning', 'advisory'].indexOf(b.z.status)).slice(0, 40)
    .map(m => `<tr ${flyAttr(m)}><td><span class="lg-sw ev-${m.z.status}"></span> ${esc(EVAC_NAME[m.z.status])}</td><td>${esc(m.z.name)}</td><td>${esc([m.z.city, m.z.county].filter(Boolean).join(', '))}</td>
      <td>${esc(m.z.type || '—')}</td><td>${esc(when(m.z.first || m.t0))}${m.stale ? ' <span class="k-tag up">Long-standing: record unchanged since ' + esc(new Date(m.z.upd).toLocaleDateString()) + '</span>' : ''}</td></tr>${m.z.info ? `<tr><td></td><td colspan="4" class="k-note">${esc(m.z.info)}</td></tr>` : ''}`).join('');
  return `<h3>Evacuations</h3>
    ${A.length ? `<ul class="k-list2">${A.map(m => `<li ${flyAttr(m)}><b>${esc(m.a.event)}</b> · ${esc(m.a.sender)} · ${esc(when(m.a.sent))}${m.active ? '' : ' (expired)'}<br><span class="k-note">${esc(W.clip(m.a.headline || m.a.area, 220))}</span></li>`).join('')}</ul>` : ''}
    ${Z.length ? `<div style="overflow:auto"><table class="k-tbl"><thead><tr><th>Status</th><th>Zone</th><th>Place</th><th>Hazard</th><th>First seen</th></tr></thead><tbody>${zr}</tbody></table></div>` : ''}
    ${Z.length > 40 ? `<p class="k-note">Showing 40 of ${Z.length} zones.</p>` : ''}
    <dl class="k-kv">${e.evacPop != null ? `<dt>People in evacuation zones</dt><dd>${fmtN(e.evacPop)} <span class="k-ev-tag">Census ACS · approx.</span></dd>` : ''}
      ${e.evacArea != null ? `<dt>Zone area</dt><dd>${fmtMi(e.evacArea)} mi²</dd>` : ''}</dl>
    <p class="k-note">Issued by local officials. Nationwide, only orders sent through the NWS (IPAWS "Evacuation Immediate" and "Shelter In Place Warning") appear; zone maps are
    available for California (Cal OES). Always confirm with the local authority before acting. Evacuation areas are not damage areas.</p>`;
}
// 3.1.3: tapping a report, warning, survey, gauge, fire or evacuation zone zooms the map to it and outlines it for a few seconds.
const flyAttr = (m, e) => `data-fly="${esc(m.uid)}"${e ? ` data-flyev="${esc(e.id)}"` : ''} tabindex="0" role="button" title="Show on map"`;
function wireFly(root, e, inModal){
  const go = el => {
    const ev = e || EVENTS.find(x => x.id === el.dataset.flyev); if (!ev) return;
    const m = ev.members.concat(ev.related || []).find(x => x.uid === el.dataset.fly); if (!m) return;
    if (inModal) closeModal();
    if (selId !== ev.id) select(ev.id, true);
    focusMember(m);
  };
  $$('[data-fly]', root).forEach(el => {
    el.addEventListener('click', ev => { if (ev.target.closest('a,button')) return; go(el); });
    el.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && !ev.target.closest('a,button')){ ev.preventDefault(); go(el); } });
  });
  $$('[data-alert]', root).forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation();
    const m = (e || {members:[]}).members.concat((e && e.related) || []).find(x => x.uid === a.dataset.alert); if (m) openAlertText(m); }));
}
let focusTimer = null;
function focusMember(m){
  const map = W.map; if (!map || !map.getSource('cat-focus')) return;
  let geom = m.geom, bbox = m.bbox;
  if (!geom && m.lon != null) geom = {type:'Point', coordinates:[m.lon, m.lat]};
  if (!geom && m.counties && m.counties.length && CO.ready){
    const cs = m.counties.map(f => CO.byFips.get(f)).filter(Boolean);
    geom = {type:'MultiPolygon', coordinates:cs.flatMap(c => polysOf(c.geom))}; bbox = cs.map(c => c.bbox).reduce(bboxUnion);
  }
  if (!geom) return;
  map.getSource('cat-focus').setData({type:'FeatureCollection', features:[{type:'Feature', geometry:geom, properties:{}}]});
  if (geom.type === 'Point') map.flyTo({center:geom.coordinates, zoom:Math.max(map.getZoom(), 10.5), duration:1100});
  else { const b = bbox || bboxOf(geom), pad = Math.max(.01, (b[2] - b[0])*.15); map.fitBounds([[b[0] - pad, b[1] - pad], [b[2] + pad, b[3] + pad]], {padding:60, maxZoom:12.5, duration:1100}); }
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => { if (map.getSource('cat-focus')) map.getSource('cat-focus').setData({type:'FeatureCollection', features:[]}); }, 9000);
}
// "Read alert": the alert's text from the NWS (the API's JSON is not meant for reading), shown in the app
async function openAlertText(m){
  const a = m.a;
  const head = `<p><b>${esc(a.event)}</b> · ${esc(a.sender)}</p><p class="k-note">Issued ${esc(when(a.sent))} · ${m.active ? 'in effect until ' : 'expired '}${esc(when(a.expires))}</p>`;
  openModal(a.event, head + '<p class="k-note">Loading the alert text from the National Weather Service…</p>');
  let p = null;
  if (a.url && /^https:\/\/api\.weather\.gov\/alerts\//.test(a.url) && !m.demo){
    try { const r = await W.xfetch(a.url, {headers:{Accept:'application/geo+json'}}); if (r.ok) p = (await r.json()).properties; } catch (err) {}
  }
  const txt = t => `<div style="white-space:pre-wrap;line-height:1.45">${esc(String(t || '').trim())}</div>`;
  openModal(a.event, head + (p ? `${p.headline ? `<p><b>${esc(p.headline)}</b></p>` : ''}${txt(p.description)}
      ${p.instruction ? `<h3>What to do</h3>${txt(p.instruction)}` : ''}<h3>Areas</h3><p>${esc(p.areaDesc || a.area)}</p>`
    : `${a.headline ? `<p><b>${esc(a.headline)}</b></p>` : ''}<h3>Areas</h3><p>${esc(a.area || '—')}</p>
       <p class="k-note">${m.demo ? 'Demonstration alert: no text.' : 'The full text is no longer available from the NWS for this alert, or could not be loaded.'}</p>`) +
    '<p class="k-note">Official text from the National Weather Service. CAT alerts supplement, and do not replace, official warnings.</p>');
}
function eventLimits(e){
  return [
    'Public information only. Geographic intersection with an event does not mean property was damaged.',
    'Storm reports are preliminary, may contain errors or duplicates, and are not complete.',
    e.alerts.length ? 'Warning areas show where hazards were expected, not where damage occurred.' : null,
    e.impactArea == null && e.family !== 'outlook' ? 'No estimated or surveyed footprint for this event yet, so the impact area is N/A (warning areas are not used as impact).' : null,
    e.footprints.some(f => f.kind === 'mesh') ? 'The radar hail swath is NOAA MRMS MESH (Maximum Estimated Size of Hail), a radar estimate of the largest hail aloft over the last 24 hours. It is radar-estimated, not confirmed ground-level hail, and often runs larger than hail found on the ground.' : null,
    e.footprints.some(f => f.kind === 'hail') ? 'The hail swath is estimated from public hail reports (corridors between nearby reports, widened with hail size). It is not radar-derived and will miss hail where no one reported it.' : null,
    e.storm ? 'Wind swaths are NHC estimates of where tropical-storm and hurricane-force winds occurred, clipped to U.S. land. The forecast cone is not an impact area.' : null,
    e.fires && e.fires.length ? 'Fire perimeters are the latest mapped perimeters from NIFC and may lag behind the actual fire.' : null,
    e.footprints.some(f => f.kind === 'shake') ? 'The strong-shaking area is the USGS ShakeMap estimate of intensity VI or higher (damage possible), clipped to U.S. land.' : null,
    e.population != null ? 'Population is Census ACS county totals, scaled by the share of each county inside polygon footprints (approximate).' : 'Population unavailable for this event.',
    e.family === 'freeze' ? 'Freeze duration requires hourly temperature history (planned); minimum temperature is the current station reading.' : null,
    e.family === 'quake' && !e.footprints.some(f => f.kind === 'shake') ? 'No strong-shaking (VI+) area from ShakeMap, so counties are those around the epicenter only.' : null,
    !(W.dmg.ok && W.dmg.ok.lsr) && !e.demo ? 'Storm report feed currently unavailable; damage evidence could not be assessed.' : null
  ].filter(Boolean);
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
  for (const f of e.footprints.filter(x => x.kind !== 'evac')) F2.push({type:'Feature', geometry:f.geom, properties:Object.assign({feature:'footprint', footprint:f.label, basis:f.basis, footprint_class:FP_CLASS[f.kind] || f.basis,
    area_mi2:Math.round(f.areaMi*10)/10, counties:f.counties.size, population_est:f.pop != null ? Math.round(f.pop) : null, housing_units_est:f.hu != null ? Math.round(f.hu) : null}, base)});
  for (const m of e.alerts) if (m.geom) F2.push({type:'Feature', geometry:m.geom, properties:Object.assign({feature:'official warning area (not impact)', footprint_class:'Official warning polygon (not impact)', product:m.a.event,
    issued:iso(m.a.sent), expires:iso(m.a.expires)}, base)});
  for (const m of e.reports) F2.push({type:'Feature', geometry:{type:'Point', coordinates:[m.lon, m.lat]}, properties:Object.assign({feature:'public storm report',
    report_type:m.r.type, magnitude:m.r.mag, unit:m.r.unit, describes_damage:!!m.damage, city:m.r.city, state:m.r.state, time:iso(m.t1), remark:W.clip(m.r.remark, 400)}, base)});
  for (const m of e.surveys) F2.push({type:'Feature', geometry:m.geom, properties:Object.assign({feature:'NWS damage survey', footprint_class:'Officially surveyed footprint', rating:m.ef || '', date:iso(m.t0)}, base)});
  for (const m of e.evacZones || []) F2.push({type:'Feature', geometry:m.geom, properties:Object.assign({feature:'evacuation zone', footprint_class:'Official evacuation zone (not impact)',
    status:EVAC_NAME[m.z.status], zone:m.z.name, zone_id:m.z.id, county:m.z.county, city:m.z.city, hazard:m.z.type, updated:m.z.upd ? iso(m.z.upd) : '', source:m.z.src}, base)});
  for (const m of e.fcst) F2.push({type:'Feature', geometry:m.geom, properties:Object.assign({feature:'forecast area (SPC outlook)', footprint_class:'Forecast area', outlook_day:m.day, category:m.cat}, base)});
  for (const m of e.fires || []) F2.push({type:'Feature', geometry:{type:'Point', coordinates:[(m.bbox[0] + m.bbox[2])/2, (m.bbox[1] + m.bbox[3])/2]},
    properties:Object.assign({feature:'wildfire incident', fire:m.fire.name, acres:m.fire.acres, contained_pct:m.fire.contained}, base)});
  return F2;
}
function doExport(kind, e){
  if (kind === 'ev-img'){ openImagery(e); return; }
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
  } else if (kind === 'ev-kml' && e){
    download(`cat-event-${e.id}-${stamp()}.kml`, eventKml(e), 'application/vnd.google-earth.kml+xml');
  } else if (kind === 'ev-brief' && e){
    openEventBriefing(e);
  } else if (kind === 'ev-pdf' && e){
    download(`cat-event-${e.id}-${stamp()}.pdf`, eventPdf(e), 'application/pdf');
  } else if (kind === 'events-kml'){
    download(`cat-events-${tagName()}.kml`, listKml(list), 'application/vnd.google-earth.kml+xml');
  } else if (kind === 'brief-pdf'){
    const B=buildBriefing(); nationalImage().then(image=>download(`cat-briefing-${tagName()}.pdf`,briefingPdf(B,image),'application/pdf')).catch(err=>infoToast('Could not create PDF: '+err.message));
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
    <div class="k-exp"><button data-x="events-csv">Events (CSV)</button><button data-x="counties-csv">Counties of concern (CSV)</button><button data-x="events-geo">Events & footprints (GeoJSON)</button>
      <button data-x="events-kml">Events & footprints (KML)</button><button data-x="brief-pdf">Daily briefing (PDF)</button></div>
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
// Report dots carry both the parent event ID and the individual observation UID.
// Resolve the actual report before treating the tap as a broad event selection.
function stormReportsAt(map, area, live){
  const layers = ['cat-rep-dot'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  if (!layers.length) return [];
  const out = new Map();
  for (const f of map.queryRenderedFeatures(area, {layers})){
    const e = live.get(f.properties.eid);
    const report = e?.reports.find(r => r.uid === f.properties.uid);
    if (!report || report.src !== 'lsr') continue;
    if (!out.has(report.uid) || e.id === selId) out.set(report.uid, {m:report, e});
  }
  return [...out.values()];
}
function openMapStormReports(reports){
  const rows = reports.map(({m, e}) => {
    const r = m.r;
    return `<div class="k-rep" ${flyAttr(m, e)}><b>${esc(r.type)}${r.mag != null ? ' · ' + esc(r.mag) + (r.unit ? ' ' + esc(String(r.unit).toLowerCase()) : '') : ''}</b>
      ${m.damage ? '<span class="k-tag">Describes damage</span>' : '<span class="k-note">Storm observation</span>'}
      <div class="k-note">${esc(r.city || '')}${r.state ? ', ' + esc(r.state) : ''} · ${esc(when(m.t1))}${r.source ? ' · ' + esc(r.source) : ''}</div>
      <div>${r.remark ? esc(r.remark) : 'No additional description supplied by the report source.'}</div>
      <div class="k-note">${esc(e.name)} · ${esc(evidenceOf(r))}${e.id !== selId ? ` · <a href="#" data-report-event="${esc(e.id)}">Open event</a>` : ''}</div></div>`;
  }).join('');
  openModal(reports.length === 1 ? (reports[0].m.damage ? 'Damage report' : 'Storm report') : `Storm reports at this location (${reports.length})`,
    '<p class="k-note">Preliminary public storm reports. Tap a report to focus its marker on the map.</p>' + rows);
  wireFly($('#kMBody'), null, true);
  $$('#kMBody [data-report-event]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault(); closeModal(); select(a.dataset.reportEvent, true);
  }));
}
function onMapClick(ev){
  lastInteract = Date.now();
  const m = W.map, p = ev.point, pad = 10*W.S;
  const box = [[p.x - pad, p.y - pad], [p.x + pad, p.y + pad]];
  const live = new Map(EVENTS.map(e => [e.id,e]));
  if (!C.roadsOnly){
    const exact = stormReportsAt(m, p, live);
    if (exact.length){ openMapStormReports(exact); return; }
  }
  const rl = ['cat-road-pt', 'cat-road-line', 'cat-road-pline'].filter(id => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none');
  const rh = rl.length ? m.queryRenderedFeatures(box, {layers:rl}).find(f => f.properties.id) : null;
  if (rh){ openRoad(rh.properties.id); return; }
  if (C.roadsOnly) return;
  // Touch displays need a small hit area around each visible dot.
  const near = stormReportsAt(m, box, live);
  if (near.length){ openMapStormReports(near); return; }
  const layers = ['cat-rep-dot', 'cat-eq-dot', 'cat-trop-pt', 'cat-label', 'cat-label-elev', 'cat-label-mon', 'cat-obsfp-line', 'cat-obsfp-fill', 'cat-fp-tor', 'cat-fp-hail', 'cat-evac-fill', 'cat-mesh-fill', 'cat-fire-fill', 'cat-fp-wind', 'cat-shake-fill',
    'cat-warn-fill', 'cat-evcounty-fill', 'cat-trop-cone', 'cat-fcst-fill'].filter(id => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none');
  const at = point => [...new Set(m.queryRenderedFeatures(point, {layers})
    .map(f => f.properties.eid).filter(id => live.has(id)))];
  const hits = at(p);
  if (hits.length > 1 && hits.some(id => live.get(id).isFloodWatch)){
    openModal('Events at this location', hits.map(id => {
      const e = live.get(id);
      return `<p><button style="white-space:normal;max-width:100%" data-location-event="${esc(id)}">${esc(e.name)} · ${esc(e.status)} · ${e.counties.size} counties</button></p>`;
    }).join(''));
    $$('#kMBody [data-location-event]').forEach(b => b.onclick = () => { closeModal(); select(b.dataset.locationEvent, false); });
    return;
  }
  const id = hits[0] || at(box)[0];
  if (id){ select(id, false); return; }
  if (CO.ready){
    const c = countyAt(ev.lngLat.lng, ev.lngLat.lat);
    if (c) openCounty(c);
  }
}

// ---------------------------------------------------------------- modals
function openModal(title, html){ if (IMG && !/^Before \/ after/.test(title)) closeImagery(); $('#kMTitle').textContent = title; $('#kMBody').innerHTML = html; $('#kModal').hidden = false; $('#kMClose').focus(); }
function closeModal(){ closeImagery(); $('#kModal').hidden = true; }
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
    <p class="k-note">Footprints counted: NWS-surveyed tornado and damage paths, radar-estimated hail swaths of 1″ or more (NOAA MRMS MESH), hail swaths estimated from
    public hail reports (only where no radar swath is available), mapped wildfire perimeters, NHC tropical wind swaths (50 kt+) and USGS ShakeMap strong-shaking areas (VI+),
    each clipped to U.S. land.
    When no footprint exists the card shows N/A rather than an estimate.</p>
    ${M.impactBy ? `<table class="k-tbl"><thead><tr><th>Footprint type</th><th class="n">Area mi²</th><th class="n">Events</th></tr></thead><tbody>${Object.entries(M.impactBy).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${fmtMi(v.a)}</td><td class="n">${v.n}</td></tr>`).join('')}</tbody></table>` : ''}`);
}
function reportExport(title, items, note){
  if (!items.length) return;
  const generated = new Date().toLocaleString();
  const heading = (m) => [m.r.type, m.r.mag != null ? m.r.mag + ' ' + String(m.r.unit || '').toLowerCase() : ''].filter(Boolean).join(' · ');
  const detail = (m, e) => [m.r.city, m.r.state, when(m.t1), m.r.source, e?.name].filter(Boolean).join(' · ');
  const lines = items.map(({m,e}) => [heading(m), detail(m,e), m.r.remark || ''].filter(Boolean).join('\n'));
  const meta = (C.demo ? 'DEMONSTRATION DATA — not live. ' : '') + note + ' Reports are preliminary public information, not verified insured damage.';
  const txt = [title, 'Generated: ' + generated, meta, ...lines].join('\n\n');
  $('#kMBody').insertAdjacentHTML('beforeend', '<div class="k-exp" style="justify-content:flex-end"><button id="kDmgCopy">Copy report</button><button id="kDmgPdf" class="on">Save as PDF</button></div>');
  $('#kDmgCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(txt); infoToast('Damage report copied'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} ta.remove(); infoToast(ok ? 'Damage report copied' : 'Copying is not available here'); }
  });
  $('#kDmgPdf').addEventListener('click', () => {
    try {
      const P = new window.CATX.Pdf({title, footer:'CAT Assessment Wall · Preliminary public reports · ' + generated});
      P.h1(title); P.para('Generated: ' + generated); P.para(meta, {size:9});
      items.forEach(({m,e}) => { P.h2(heading(m)); P.para(detail(m,e), {size:9}); if (m.r.remark) P.para(m.r.remark); });
      download('damage-reports-' + tagName() + '.pdf', P.output(), 'application/pdf');
    } catch (err) { infoToast('Could not create PDF: ' + err.message); }
  });
}
function openReports(all){
  const M = CAT._metrics || {};
  if (M.damage == null){ openModal('Damage reports', '<p class="k-empty">The storm report feed is unavailable right now, so damage reports cannot be counted.</p>'); return; }
  const selEv = !all && selId && EVENTS.find(e => e.id === selId);
  if (selEv){         // 3.1: with an event open, the list shows that event's damage reports
    const rows = selEv.damageReports.slice().sort((a, b) => b.t1 - a.t1).map(m => `<div class="k-rep" ${flyAttr(m, selEv)}><b>${esc(m.r.type)}${m.r.mag != null ? ' · ' + esc(m.r.mag) + ' ' + esc(String(m.r.unit).toLowerCase()) : ''}</b>
      <span class="k-note">${esc(m.r.city)}${m.r.state ? ', ' + esc(m.r.state) : ''} · ${esc(when(m.t1))} · ${esc(m.r.source || '')}</span>
      ${m.r.remark ? `<div>${esc(W.clip(m.r.remark, 300))}</div>` : ''}</div>`).join('');
    openModal(`Damage reports: ${selEv.name} (${selEv.damageReports.length})`, `<p class="k-note">Public storm reports linked to this event whose type or description indicates actual damage.
      <a href="#" id="kRepAll">Show all events' damage reports (${M.damage})</a></p>${rows || '<p class="k-empty">No damage reports linked to this event.</p>'}`);
    $('#kRepAll').addEventListener('click', ev => { ev.preventDefault(); openReports(true); });
    wireFly($('#kMBody'), selEv, true);
    reportExport('Damage reports: ' + selEv.name + ' (' + selEv.damageReports.length + ')', selEv.damageReports.slice().sort((a,b)=>b.t1-a.t1).map(m=>({m,e:selEv})), 'Selected event · ' + periodLabel(C.period) + ' · current filters.');
    return;
  }
  const rows = M.damageList.slice().sort((a, b) => b.m.t1 - a.m.t1).map(({m, e}) => `<div class="k-rep" ${flyAttr(m, e)}><b>${esc(m.r.type)}${m.r.mag != null ? ' · ' + esc(m.r.mag) + ' ' + esc(String(m.r.unit).toLowerCase()) : ''}</b>
    <span class="k-note">${esc(m.r.city)}${m.r.state ? ', ' + esc(m.r.state) : ''} · ${esc(when(m.t1))} · ${esc(m.r.source || '')} · <a href="#" data-go="${esc(e.id)}">${esc(e.name)}</a></span>
    ${m.r.remark ? `<div>${esc(W.clip(m.r.remark, 300))}</div>` : ''}</div>`).join('');
  openModal(`Damage reports (${M.damageList.length})`, `<p class="k-note">Unique public storm reports whose type or description indicates actual damage (${esc(periodLabel(C.period).toLowerCase())}, current filters).
    Warnings and plain hail or wind measurements are not counted. Reports are preliminary. Tap a report to see it on the map.</p>${rows || '<p class="k-empty">No damage reports in this period.</p>'}`);
  wireFly($('#kMBody'), null, true);
  reportExport('Damage reports (' + M.damageList.length + ')', M.damageList.slice().sort((a,b)=>b.m.t1-a.m.t1), periodLabel(C.period) + ' · current filters.');
  $('#kMBody [data-go]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); closeModal(); select(a.dataset.go, true); }));
}
function openCounty(c){
  const evs = EVENTS.filter(e => e.counties.has(c.fips));
  openModal(`${c.name} County, ${c.st}`, `<dl class="k-kv"><dt>FIPS</dt><dd>${c.fips}</dd><dt>Area</dt><dd>${fmtN(c.area)} mi²</dd>
    <dt>Population</dt><dd>${popOf(c.fips) != null ? fmtN(popOf(c.fips)) + ` <span class="k-ev-tag">${CO.popInfo && (CO.popInfo.fallbackFips||[]).includes(c.fips) ? 'Census 2019 estimate' : 'Census ACS 2023'}</span>` : '<span class="k-note">Unavailable</span>'}</dd></dl>
    <h3>Events affecting this county</h3>${evs.length ? `<ul class="k-list2">${evs.map(e => `<li><a href="#" data-go="${esc(e.id)}">${esc(e.name)}</a> — ${esc(classInfo(e.pclass || 'na')[1])}${e.score != null ? ' ' + e.score : ''}</li>`).join('')}</ul>` : '<p class="k-note">None in the current period.</p>'}`);
  $$('#kMBody [data-go]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); closeModal(); select(a.dataset.go, true); }));
}
function openSources(){
  const rows = SOURCES.map(([k, n, host, mins, dm]) => {
    const s = W.SRC[k] || {}, st = srcStatus(k, mins, dm);
    return `<tr><td>${esc(n)}<div class="k-note">${esc(host)}</div></td><td class="k-stat ${st}">${st}</td><td>${esc(when(s.lastAttempt))}</td><td>${esc(when(s.lastSuccess))}</td>
      <td>${esc(when(s.dataTime))}</td><td>${st === 'Cached' ? 'Yes' : st === 'Current' || st === 'Delayed' ? 'No' : '—'}</td><td class="k-note">${esc(s.error || '')}</td></tr>`;
  }).join('');
  openModal('Data source status', `<div style="overflow:auto"><table class="k-tbl k-src"><thead><tr><th>Source</th><th>Status</th><th>Last attempt</th><th>Last success</th><th>Data time</th><th>Cached</th><th>Error</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="k-note">Current = refreshed on schedule · Delayed = older than expected · Cached = last refresh failed, showing earlier data · Unavailable = no data yet.
    A failed request is never treated as "no events".</p>
    <p class="k-note">Diagnostics: build ${BUILD} · ${W.IN_APP ? 'board app' : 'web browser'} · counties loaded: ${CO.ready ? CO.list.length : CO.failed ? 'failed' : 'loading'}
    · population: ${CO.pop ? Object.keys(CO.pop).length + ' counties' : 'not loaded'} · events: ${EVENTS.length} (${filtered().length} after filters)
    · counties of concern: ${CAT._metrics ? CAT._metrics.counties : '—'} · filters: ${esc(Object.entries(F).filter(([k, v]) => v !== 'all' && k !== 'sort' && k !== 'limit').map(([k, v]) => k + '=' + v).join(', ') || 'none')}
    · period: ${C.period} h · warnings archived: ${ARCH.size}</p>
    <div class="k-exp"><button id="kNoaaList">NOAA aerial flights (before / after)</button></div>`);
  $('#kNoaaList').addEventListener('click', openNoaaFlights);
}
function openMore(){
  openModal('Controls', `<div style="display:grid;gap:.6em">
    <p class="k-note">${esc($('#kRefreshed').textContent)} · ${esc($('#kStatusTxt').textContent)}</p>
    <button data-a="changes">What's Changed</button><button data-a="alerts">CAT alerts</button><button data-a="brief">Daily briefing</button><button data-a="hist">Event history</button>
    <button data-a="status">Data source status</button><button data-a="refresh">Refresh now</button><button data-a="export">Export events</button>
    <button data-a="noaa">NOAA aerial flights (before / after)</button><button data-a="present">Presentation mode</button><button data-a="settings">Settings</button></div>`);
  $$('#kMBody [data-a]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.a; closeModal();
    if (a === 'changes') openChanges(); else if (a === 'alerts') openAlerts(); else if (a === 'brief') openBriefing(); else if (a === 'hist') openHistory();
    else if (a === 'export') openExport(); else if (a === 'noaa') openNoaaFlights(); else if (a === 'status') openSources(); else if (a === 'refresh') refreshAll(false); else if (a === 'present') togglePresent(); else openSettings();
  }));
}
function openSettings(){
  const w = C.weights, t = C.thresholds;
  openModal('Settings', `<div class="k-form">
    <label class="full"><b>Start-up view</b></label>
    <span>Startup wall</span><span>Follows the launch address</span>
    <span>Appearance (map stays dark)</span><select id="sTheme"><option value="dark">Dark</option><option value="light">Light</option></select>
    <span>Show clock</span><input type="checkbox" id="sClock" ${C.clock ? 'checked' : ''}>
    <label class="full" style="margin-top:.6em"><b>Presentation mode</b></label>
    <span>Cycle through significant events</span><input type="checkbox" id="sCycle" ${C.cycle ? 'checked' : ''}>
    <span>Seconds per event</span><input type="number" id="sCycleSec" min="8" max="120" value="${C.cycleSec}">
    <span>Resume after inactivity (seconds)</span><input type="number" id="sResume" min="15" max="600" value="${C.resumeSec}">
    <span>Alert sounds, thresholds and quiet hours</span><button id="sAlerts" type="button">CAT alert settings</button>
    <span>Night dimming (10 PM – 6 AM)</span><input type="checkbox" id="sNight" ${C.night ? 'checked' : ''}>
    <label class="full" style="margin-top:.6em"><b>What's Changed</b></label>
    <span>Report an event when its priority score rises by at least (points; new Critical status, emergencies and evacuation orders always report)</span><input type="number" id="sChgMin" min="1" max="50" value="${C.chgMin}">
    <label class="full" style="margin-top:.6em"><b>Testing</b></label>
    <span>Show demonstration data (clearly labeled, replaces live events)</span><input type="checkbox" id="sDemo" ${C.demo ? 'checked' : ''}>
    <label class="full" style="margin-top:.6em"><b>Priority index</b> <span class="k-note">(authorized local adjustment)</span></label>
    <span>Unlock scoring settings</span><input type="checkbox" id="sUnlock">
    ${[['sev', 'Physical severity'], ['pop', 'Population & density'], ['ext', 'Geographic extent'], ['dmg', 'Damage evidence'], ['esc', 'Escalation potential']]
      .map(([k, n]) => `<span>${n} weight (%)</span><input type="number" class="sw8" data-w="${k}" min="0" max="100" value="${w[k]}" disabled>`).join('')}
    ${[['crit', 'Critical at or above'], ['high', 'High at or above'], ['elev', 'Elevated at or above']].map(([k, n]) => `<span>${n}</span><input type="number" class="sw8" data-t="${k}" min="1" max="100" value="${t[k]}" disabled>`).join('')}
    <span class="full"><button id="sReset" disabled>Reset scoring to defaults</button></span>
    <label class="full" style="margin-top:.6em"><b>Event history on this device</b></label>
    <span>Remove all recorded events, alerts and the review point from this device</span><button id="sClearHist" type="button">Clear history</button>
    <p class="full k-note">Location tools are for public geographic monitoring only. Do not enter confidential insured information. Pins stay on this device and are never included in CAT data.</p>
    <span class="full" style="display:flex;gap:.5em;justify-content:flex-end"><button id="sSave" class="on">Save</button></span></div>`);
  $('#sTheme').value = C.theme;
  $('#sAlerts').addEventListener('click', openAlertSettings);
  $('#sClearHist').addEventListener('click', () => {
    if (!confirmTwice($('#sClearHist'))) return;
    for (const k of [H_KEY, RV_KEY, AS_KEY, LOG_KEY]) try { localStorage.removeItem(k); } catch (e) {}
    HIST = null; alertLog = null; trackReady = false; closeModal(); infoToast('Event history cleared on this device'); rebuild();
  });
  $('#sUnlock').addEventListener('change', e => $$('#kMBody .sw8, #sReset').forEach(x => x.disabled = !e.target.checked));
  $('#sReset').addEventListener('click', () => { $$('#kMBody [data-w]').forEach(x => x.value = DEFAULTS.weights[x.dataset.w]); $$('#kMBody [data-t]').forEach(x => x.value = DEFAULTS.thresholds[x.dataset.t]); });
  $('#sSave').addEventListener('click', () => {
    C.theme = $('#sTheme').value; C.clock = $('#sClock').checked;
    C.cycle = $('#sCycle').checked; C.cycleSec = clamp(+$('#sCycleSec').value || 20, 8, 120); C.resumeSec = clamp(+$('#sResume').value || 60, 15, 600);
    C.night = $('#sNight').checked; C.chgMin = clamp(Math.round(+$('#sChgMin').value || 10), 1, 50);
    const demoWas = C.demo; C.demo = $('#sDemo').checked;
    if ($('#sUnlock').checked){
      $$('#kMBody [data-w]').forEach(x => C.weights[x.dataset.w] = clamp(+x.value || 0, 0, 100));
      const th = {}; $$('#kMBody [data-t]').forEach(x => th[x.dataset.t] = clamp(+x.value || 0, 1, 100));
      if (th.crit > th.high && th.high > th.elev) C.thresholds = th;
    }
    saveC(); applyTheme(); closeModal();
    if (demoWas !== C.demo){ selId = null; detailOpen = false; $('#kDetail').hidden = true; EVENTS = []; lastBuild = 0; trackReady = false; alertLog = null; }
    rebuild();
  });
}
// two-step confirmation without a browser dialog (dialogs block the board's WebView)
function confirmTwice(btn){
  if (btn.dataset.armed === '1') return true;
  btn.dataset.armed = '1'; const t = btn.textContent; btn.textContent = 'Tap again to confirm';
  setTimeout(() => { btn.dataset.armed = ''; btn.textContent = t; }, 4000);
  return false;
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
// ================================================================ Phase 3: monitoring automation and reporting
// Everything here is kept on this device (localStorage). Demonstration data is handled in memory only and never recorded.
const RANK = k => ['mon', 'elev', 'high', 'crit'].indexOf(k);
const PNAME = k => classInfo(k || 'na')[1];
const MEM = {};
const pstore = {
  get(k, d){ return C.demo ? (k in MEM ? MEM[k] : d) : store.get(k, d); },
  set(k, v){ if (C.demo) MEM[k] = v; else store.set(k, v); }
};
const quietNow = (on, from, to) => { if (!on) return false; const h = new Date().getHours(); return from > to ? (h >= from || h < to) : (h >= from && h < to); };
let periodChangedAt = 0;

// ---------------------------------------------------------------- historical event register (per device)
// One record per event, keyed by its Weather Wall reference. When regrouping gives an event a new reference (for example after
// new reports arrive), the new reference is linked to the existing record when the two overlap in place, time and peril.
const H_KEY = 'cat.hist.v1', H_MAX = 1500, H_DAYS = 400;
let HIST = null;
const HIST_DEMO = {v:1, since:Date.now(), ev:{}, al:{}};
function hist(){
  if (C.demo) return HIST_DEMO;
  if (!HIST){ HIST = store.get(H_KEY, null); if (!HIST || !HIST.ev) HIST = {v:1, since:Date.now(), ev:{}, al:{}}; if (!HIST.al) HIST.al = {}; }
  return HIST;
}
let histSaved = 0;
function saveHist(force){
  if (C.demo || !HIST) return;
  const now = Date.now();
  if (!force && now - histSaved < 60000) return;
  histSaved = now;
  const ev = HIST.ev;
  for (const [k, r] of Object.entries(ev)) if (now - r.last > H_DAYS*86400000) delete ev[k];
  const ids = Object.keys(ev);
  if (ids.length > H_MAX){
    ids.sort((a, b) => RANK(ev[a].peak.c) - RANK(ev[b].peak.c) || ev[a].last - ev[b].last);
    for (const k of ids.slice(0, ids.length - H_MAX)) delete ev[k];
  }
  for (const [a, r] of Object.entries(HIST.al)) if (!ev[r]) delete HIST.al[a];
  const tries = [
    () => {},
    () => { for (const r of Object.values(ev)) if (now - r.last > 30*86400000) delete r.fp; },
    () => { for (const r of Object.values(ev)) if (RANK(r.peak.c) < 2) delete r.fp; },
    () => { for (const r of Object.values(ev)){ delete r.fp; r.pts = r.pts.slice(-24); } },
    () => { for (const r of Object.values(ev)) r.co = (r.co || []).slice(0, 60); }
  ];
  for (const t of tries){
    t();
    try { localStorage.setItem(H_KEY, JSON.stringify(HIST)); HIST.bytes = null; return; } catch (e) {}
  }
}
const simpGeom = g => {          // small copy of a footprint for the register: 0.01° rounding, at most 80 points per ring
  const ring = r => { const k = Math.max(1, Math.ceil(r.length/80)), out = []; for (let i = 0; i < r.length; i += k) out.push([Math.round(r[i][0]*100)/100, Math.round(r[i][1]*100)/100]);
    const a = out[0], b = out[out.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) out.push(a.slice()); return out.length >= 4 ? out : null; };
  const polys = polysOf(g).slice(0, 12).map(p => [ring(p[0])]).filter(p => p[0]);
  if (polys.length) return {type:'MultiPolygon', coordinates:polys};
  if (g && /LineString/.test(g.type)){ const ls = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
    return {type:'MultiLineString', coordinates:ls.slice(0, 12).map(l => l.filter((_, i) => i % Math.max(1, Math.ceil(l.length/80)) === 0 || i === l.length - 1).map(c => [Math.round(c[0]*100)/100, Math.round(c[1]*100)/100]))}; }
  return null;
};
const FP_CLASS = {mesh:'Radar-estimated footprint', hail:'Estimated footprint (from public reports)', tornado:'Officially surveyed footprint', damage:'Officially surveyed footprint',
  fire:'Mapped perimeter (NIFC)', evac:'Official evacuation zone (not impact)', hwind50:'Estimated footprint (NHC wind swath)', hwind64:'Estimated footprint (NHC wind swath)', shake:'Estimated footprint (USGS ShakeMap)'};
function maxima(e){
  const S = e.sev, v = x => x && x.v != null && !isNaN(+x.v) ? +x.v : null;
  return {hail:S.hail && !/Warned/.test(S.hail.ev) ? v(S.hail) : null, mesh:v(S.mesh), gust:S.gust && !/Warned/.test(S.gust.ev) ? v(S.gust) : null,
    ef:S.ef ? (S.ef.v === 'EFU' ? 0 : +S.ef.v.slice(2)) : null, rain:v(S.rain), snow:v(S.snow), ice:v(S.ice), mag:S.mag ? +S.mag.v : null,
    mmi:S.mmi ? S.mmi.raw : null, kt:S.tcWind ? S.tcWind.kt : null};
}
function snapshotOf(e){
  return {s:e.score, c:e.pclass || null, n:e.counties.size, a:e.impactArea != null ? Math.round(e.impactArea) : null, d:e.damageReports.length, r:e.reports.length,
    em:e.sev.emergency || '', ac:e.fires && e.fires.length ? Math.round(e.fires.reduce((a, m) => a + m.fire.acres, 0)) : null, tc:e.storm ? e.storm.cat : null,
    st:e.status, mx:maxima(e), p:C.period, eo:e.evacOrders || 0};
}
const bboxIoU = (a, b) => {
  const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  const ar = x => Math.max(1e-4, (x[2] - x[0]))*Math.max(1e-4, (x[3] - x[1]));
  if (iw < 0 || ih < 0) return 0;
  return Math.max(1e-8, iw)*Math.max(1e-8, ih)/Math.min(ar(a), ar(b));    // overlap as a share of the smaller box
};
function matchRecord(Hh, e, used, now){
  let best = null, bs = 0;
  for (const r of Object.values(Hh.ev)){
    if (used.has(r.id) || r.family !== e.family || now - r.last > 72*3600000 || !r.bbox) continue;
    if (Math.abs(r.t0 - e.t0) > 36*3600000 && !(e.t0 <= r.last + 6*3600000 && r.t0 <= e.t1 + 6*3600000)) continue;
    const o = bboxIoU(r.bbox, e.bbox), gap = bboxGap(r.bbox, e.bbox);
    const point = (x) => x[2] - x[0] < 1e-6 && x[3] - x[1] < 1e-6;
    const sc = o > 0.01 ? o : (point(r.bbox) || point(e.bbox) || o > 0) && gap < 0.05 ? 0.5 : gap < 0.2 ? 0.2 - gap : 0;   // point events (a quake, a single report) match in place
    if (sc >= 0.3 && sc > bs){ bs = sc; best = r; }
  }
  return best ? best.id : null;
}
function escalationReasons(rec, snap, now){
  const why = [], cur = rec.cur;
  if (!cur || cur.p !== snap.p) return why;
  if (snap.c && cur.c && RANK(snap.c) > RANK(cur.c)) why.push(`Priority rose from ${PNAME(cur.c)} to ${PNAME(snap.c)}`);
  if (snap.em && !cur.em) why.push(snap.em === 'tornado' ? 'Tornado emergency or catastrophic tornado threat issued' : 'Flash flood emergency or catastrophic flood threat issued');
  if (snap.tc != null && cur.tc != null && snap.tc > cur.tc) why.push(`Hurricane strengthened to Category ${snap.tc}`);
  if (snap.eo > (cur.eo || 0)) why.push(`Evacuation orders issued (${snap.eo})`);
  const mx = snap.mx, om = cur.mx || {};
  if (mx.hail != null && (om.hail == null ? mx.hail >= 1.75 : mx.hail >= om.hail + 0.5)) why.push(`Larger hail reported: ${mx.hail}″`);
  if (mx.gust != null && (om.gust == null ? mx.gust >= 75 : mx.gust >= om.gust + 10)) why.push(`Stronger wind gust reported: ${mx.gust} mph`);
  if (mx.ef != null && (om.ef == null || mx.ef > om.ef)) why.push(`Tornado rated EF${mx.ef} by survey`);
  // gradual growth is measured against the state about three hours earlier (same monitoring period only)
  const ref = (rec.pts || []).find(p => p[0] >= now - 3*3600000 && p[7] === snap.p);
  if (ref && now - ref[0] > 15*60000){
    const mins = Math.round((now - ref[0])/60000), span = mins < 90 ? mins + ' min' : Math.round(mins/60) + ' h';
    if (snap.s != null && ref[1] != null && snap.s - ref[1] >= 10) why.push(`Score up ${snap.s - ref[1]} points in ${span}`);
    if (snap.a != null && (ref[4] == null ? snap.a >= 25 : snap.a >= ref[4]*1.25 && snap.a - ref[4] >= 20)) why.push(ref[4] == null ? `New estimated footprint (${fmtN(snap.a)} mi²)` : `Footprint grew ${Math.round((snap.a/ref[4] - 1)*100)}% to ${fmtN(snap.a)} mi²`);
    if (snap.n - ref[3] >= 3 && snap.n >= ref[3]*1.25) why.push(`${snap.n - ref[3]} more counties of concern`);
    if (snap.d - ref[5] >= 3) why.push(`${snap.d - ref[5]} new damage reports`);
    if (snap.ac != null && ref[6] != null && snap.ac >= ref[6]*1.2 && snap.ac - ref[6] >= 500) why.push(`Fire grew to ${fmtN(snap.ac)} acres`);
  }
  return why;
}
// The kind of an escalation reason, without its numbers ("8 new damage reports" and "5 new damage reports" are one kind)
const escKind = x => x.replace(/^Priority rose from .*/, 'Priority rose').replace(/ in [\d.]+ (min|h)$/, '').replace(/[\d.,″"]+/g, '#');
// Called after every engine run with the freshly assessed events
function trackEvents(evs, now, firstBuild){
  const Hh = hist(), used = new Set();
  let anyFresh = false;
  // the period just changed or a period's data is still loading: record a baseline only, never flag escalation
  const settle = now - periodChangedAt < 90000 || W.dmgLoading || W.dmgHours !== C.period;
  const order = evs.filter(e => e.family !== 'outlook').sort((a, b) => (Hh.ev[b.id] || Hh.al[b.id] ? 1 : 0) - (Hh.ev[a.id] || Hh.al[a.id] ? 1 : 0));
  for (const e of order){
    let rid = Hh.ev[e.id] ? e.id : Hh.al[e.id] && Hh.ev[Hh.al[e.id]] ? Hh.al[e.id] : null;
    if (rid && used.has(rid)) rid = null;
    if (!rid) rid = matchRecord(Hh, e, used, now);
    let rec = rid && Hh.ev[rid], fresh = false;
    if (!rec){ rid = e.id; rec = Hh.ev[rid] = {id:rid, first:now, t0:e.t0, pts:[], peak:{s:null, c:null, t:now}}; fresh = true; anyFresh = true; }
    else if (rid !== e.id) Hh.al[e.id] = rid;
    used.add(rid);
    const snap = snapshotOf(e);
    if (settle || firstBuild) snap.p = -1;              // a baseline that later states are never compared against
    if (!fresh && !settle && !firstBuild){
      const why = escalationReasons(rec, snap, now);
      if (why.length){       // newer reasons replace older ones of the same kind ("8 new damage reports" replaces "5 new damage reports")
        const seen = new Set(why.map(escKind));
        const older = rec.esc && now - rec.esc.t < 3*3600000 ? rec.esc.why.filter(x => !seen.has(escKind(x))) : [];
        rec.esc = {t:now, p:C.period, why:why.concat(rec.esc?.p === C.period ? older : []).slice(0, 6)};
      }
    }
    Object.assign(rec, {name:e.name, type:e.type, family:e.family, region:e.region, states:e.states.slice(0, 20),
      t0:rec.t0 && rec.t0 > e.t0 - 30*86400000 ? Math.min(rec.t0, e.t0) : e.t0, upd:e.upd, last:now,   // 3.1.1: drop start times from stale evacuation records
      status:e.status, stage:Math.max(rec.stage || 0, e.historical ? 0 : e.stage), bbox:rec.bbox ? bboxUnion(rec.bbox, e.bbox).map(v => Math.round(v*1000)/1000) : e.bbox.map(v => Math.round(v*1000)/1000),
      sevTxt:sevSummary(e), dmgChars:e.damageChars, co:[...new Set((rec.co || []).concat([...e.counties.keys()]))].slice(0, 400),
      area:e.impactArea != null ? Math.max(rec.area || 0, Math.round(e.impactArea)) : rec.area ?? null, pop:e.fpPop ?? e.population ?? rec.pop ?? null,
      dmg:Math.max(rec.dmg || 0, e.damageReports.length), rep:Math.max(rec.rep || 0, e.reports.length), warn:Math.max(rec.warn || 0, e.alerts.length),
      sources:[...new Set(e.members.map(m => m.src).concat(rec.sources || []))], cur:snap});
    if (e.score != null && (rec.peak.s == null || e.score > rec.peak.s)) rec.peak = {s:e.score, c:e.pclass, t:now};
    if (e.pclass && RANK(e.pclass) > RANK(rec.peak.c)) rec.peak.c = e.pclass;
    // timeline: [time, score, class rank, counties, impact area, damage reports, fire acres, period]
    const pt = [now, snap.s, RANK(snap.c), snap.n, snap.a, snap.d, snap.ac, snap.p], last = rec.pts[rec.pts.length - 1];
    if (!last || now - last[0] > 20*60000 || last.slice(1).join() !== pt.slice(1).join()){
      if (last && now - last[0] < 5*60000) rec.pts[rec.pts.length - 1] = pt; else rec.pts.push(pt);
      rec.pts = rec.pts.filter((p, i, a) => now - p[0] < 48*3600000 || i === a.length - 1 || Math.floor(p[0]/10800000) !== Math.floor((a[i + 1] || [0])[0]/10800000)).slice(-120);
    }
    const fpKey = e.footprints.map(f => f.key).join('|') + '#' + e.alerts.length;
    if (rec.fpKey !== fpKey){
      rec.fpKey = fpKey;
      rec.fp = e.footprints.map(f => ({k:f.kind, l:f.label, b:f.basis, g:simpGeom(f.geom)})).filter(f => f.g)
        .concat(e.alerts.filter(m => m.geom && m.kind === 'warning').slice(0, 8).map(m => ({k:'warning', l:m.a.event, b:'Official warning polygon (not impact)', g:simpGeom(m.geom)})).filter(f => f.g));
    }
    e.rec = rec; e.recId = rid;
    // A historical escalation can survive a report refresh, a period switch or regrouping.
    // Never present a stored damage gain as current if those reports aren't in the selected event.
    e.escWhy = rec.esc && now - rec.esc.t < 3*3600000
      ? rec.esc.why.filter(x => {
          const n = /^(\d+) new damage reports?$/.exec(x);
          return !n || (!settle && snap.p === C.period && snap.d >= +n[1] && rec.esc.p === C.period &&
            (C.demo || !!W.dmg.ok?.lsr));
        }) : [];
    e.escalated = e.escWhy.length > 0;
    e.isNew = !firstBuild && now - rec.first < 30*60000 || (fresh && !firstBuild);
  }
  saveHist(anyFresh);          // new events are saved at once; other updates at most once a minute
}

// ---------------------------------------------------------------- What's Changed (since the last review on this device)
const RV_KEY = 'cat.review.v2';
try { localStorage.removeItem('cat.review.v1'); } catch (e) {}   // 3.0.0 marked everything already on the map as reviewed on first use
function reviewEntry(e){
  return Object.assign(snapshotOf(e), {nm:e.name, al:e.alerts.filter(m => m.kind === 'warning').map(m => m.a.id).slice(0, 120), cf:[...e.counties.keys()].slice(0, 400)});
}
function ensureReview(){
  let R = pstore.get(RV_KEY, null);
  if (!R || !R.ev){
    if (!trackReady) return null;      // wait until every core feed has answered before setting the first baseline
    // No review yet on this device: start with an empty review so everything significant shows as unreviewed
    R = {t:Date.now(), first:true, ev:{}};
    pstore.set(RV_KEY, R);
  }
  return R;
}
const sigEvent = e => e.pclass === 'crit' || e.pclass === 'high' || e.pclass === 'elev' || e.alerts.some(m => m.kind === 'warning' && m.active);
function computeChanges(){
  const R = ensureReview(); if (!R) return null;
  const out = [], byRec = new Map(EVENTS.filter(e => e.recId).map(e => [e.recId, e]));
  const add = (kind, e, text, extra) => out.push(Object.assign({kind, rec:e ? e.recId : null, eid:e ? e.id : null, name:e ? e.name : '', cls:e ? e.pclass : null, text, t:e ? e.upd : Date.now()}, extra));
  const lbl = {hail:['Hail', '″'], mesh:['Radar-estimated hail', '″'], gust:['Wind gust', ' mph'], rain:['Rainfall', '″'], snow:['Snow', '″'], ice:['Ice', '″'], mag:['Magnitude', ''], kt:['Sustained wind', ' kt']};
  const T = clamp(+C.chgMin || 10, 1, 50);
  for (const e of EVENTS){
    if (!e.recId) continue;
    if (e.status === 'Ended' || e.status === 'Historical') continue;   // 3.4.1: finished events are not reported (they stay in Event history)
    const o = R.ev[e.recId];
    if (!o || o.gone){
      if (sigEvent(e) && (R.first || e.rec.first > R.t))
        add(R.first && e.rec.first <= R.t ? 'track' : 'new', e, `${PNAME(e.pclass)} ${e.type.toLowerCase()} event${e.score != null ? ' · score ' + e.score : ''} · ${e.status.toLowerCase()}`);
      continue;
    }
    const n = reviewEntry(e);
    // 3.4.1: an event already reviewed is reported only when it has escalated: its priority score rose by at least T points
    // (Settings → What's Changed, default 10), it became Critical, or a tornado / flash flood emergency or new evacuation orders
    // appeared. Smaller changes (a few counties, a report or two, a score drifting up or down) are left out.
    const rise = n.s != null && o.s != null ? n.s - o.s : null;
    const escalated = (rise != null && rise >= T) || (n.c === 'crit' && o.c !== 'crit') || (n.em && !o.em) || (n.eo || 0) > (o.eo || 0);
    if (!escalated) continue;
    const newWarn = e.alerts.filter(m => m.kind === 'warning' && !o.al.includes(m.a.id));
    if (newWarn.length) add('warn', e, `${newWarn.length} new warning${newWarn.length > 1 ? 's' : ''}: ${[...new Set(newWarn.map(m => m.a.event))].join(', ')}`);
    const sv = [];
    for (const [k, [name, u]] of Object.entries(lbl)){ const a = o.mx && o.mx[k], b = n.mx[k]; if (b != null && (a == null || b > a)) sv.push(`${name} ${a != null ? a + u + ' → ' : ''}${b}${u}`); }
    if (n.mx.ef != null && (o.mx.ef == null || n.mx.ef > o.mx.ef)) sv.push(`Tornado rated EF${n.mx.ef}`);
    if (n.em && !o.em) sv.unshift(n.em === 'tornado' ? 'Tornado emergency' : 'Flash flood emergency');
    if (sv.length) add('sev', e, 'Severity increased: ' + sv.join(' · '));
    if (n.a != null && (o.a == null ? n.a >= 5 : n.a >= o.a*1.1 && n.a - o.a >= 5)) add('area', e, `Footprint expanded: ${o.a != null ? fmtN(o.a) + ' → ' : ''}${fmtN(n.a)} mi²`);
    if ((n.eo || 0) > (o.eo || 0)) add('evac', e, `Evacuation orders: ${o.eo || 0} → ${n.eo}`);
    if (n.p === o.p && (C.demo || (!W.dmgLoading && W.dmgHours === C.period && W.dmg.ok?.lsr)) && n.d > o.d) add('dmg', e, `${n.d - o.d} new damage report${n.d - o.d > 1 ? 's' : ''} — ${n.d} total`);
    const newCo = n.cf.filter(f => !o.cf.includes(f));
    if (newCo.length) add('county', e, `${newCo.length} new count${newCo.length > 1 ? 'ies' : 'y'} of concern: ${newCo.slice(0, 6).map(f => { const c = CO.byFips.get(f); return c ? c.name + ' ' + c.st : f; }).join(', ')}${newCo.length > 6 ? ` and ${newCo.length - 6} more` : ''}`);
    if (n.c !== o.c || (rise != null && rise > 0))
      add('prio', e, `Priority ${o.c ? PNAME(o.c) + (o.s != null ? ' ' + o.s : '') : 'unscored'} → ${n.c ? PNAME(n.c) + (n.s != null ? ' ' + n.s : '') : 'unscored'}`, {up:RANK(n.c) > RANK(o.c) || (n.s || 0) > (o.s || 0)});
  }
  // 3.4.1: events that ended or left the feeds since the review, and events that began and ended between reviews, are no
  // longer reported here; they remain in Event history
  return {since:R.t, first:!!R.first, items:out, events:new Set(out.map(x => alertArea(x.name))).size};   // 3.2.5: counted by area and hazard
}
function markReviewed(rid){
  const R = ensureReview(); if (!R) return;
  if (rid == null){
    const N = {t:Date.now(), ev:{}};
    for (const e of EVENTS) if (e.recId) N.ev[e.recId] = reviewEntry(e);
    pstore.set(RV_KEY, N);
  } else {
    const e = EVENTS.find(x => x.recId === rid);
    R.ev[rid] = e ? reviewEntry(e) : Object.assign({}, R.ev[rid] || {}, {gone:true});
    pstore.set(RV_KEY, R);
  }
  renderBadges();
}
const CH_LABEL = {track:['Being tracked', '◉'], new:['New event', '✚'], evac:['Evacuations', '⇢'], warn:['New warnings', '⚠'], sev:['Severity up', '▲'], area:['Footprint expanded', '⬈'], dmg:['New damage reports', '✱'],
  county:['New counties', '⊕'], prio:['Priority change', '◆'], sub:['Subsided', '▽']};
function openChanges(){
  const ch = computeChanges();
  if (!ch){ openModal("What's Changed", '<p class="k-empty">Waiting for the first data refresh before setting a review baseline.</p>'); return; }
  // 3.2.5: one card per area and kind of hazard, like the Alerts screen: "Southeast — Flooding" and "Southeast — Flash flooding" are one card.
  // Live events come first within a card; identical lines from different events are shown once.
  const groups = new Map();
  for (const it of ch.items){ const a = alertArea(it.name); (groups.get(a) || groups.set(a, []).get(a)).push(it); }
  const order = [...groups.entries()].map(([area, items]) => {
    items.sort((p, q) => (q.eid ? 1 : 0) - (p.eid ? 1 : 0) || RANK(q.cls) - RANK(p.cls));
    return [area, items, items.reduce((c, y) => RANK(y.cls) > RANK(c) ? y.cls : c, items[0].cls)];
  }).sort((a, b) => RANK(b[2]) - RANK(a[2]) || b[1].length - a[1].length);
  const cardRecs = order.map(([, items]) => [...new Set(items.map(x => x.rec))]);
  const html = order.map(([area, items, cls], gi) => {
    const it0 = items.find(x => x.kind === 'dmg' && x.eid) || items[0], [k, , glyph] = classInfo(cls || 'na'), names = [...new Set(items.map(x => x.name))], many = new Set(items.map(x => x.eid)).size > 1;
    const seen = new Set(), lines = items.filter(x => { const key = x.eid + '|' + x.kind + '|' + x.text; return !seen.has(key) && seen.add(key); });
    const label = x => many ? `<span class="k-note">${esc(x.name.replace(/^.+? — /, ''))}${x.eid ? '' : ' (ended)'}:</span> ` : '';
    return `<div class="k-chg pc-${k}"><div class="hd"><span class="k-badge">${glyph} ${esc(PNAME(cls))}</span>
      ${it0.eid ? `<a href="#" data-go="${esc(it0.eid)}">${esc(area)}</a>` : `<a href="#" data-hist="${esc(it0.rec)}">${esc(area)}</a>`}
      <span class="sp"></span><button data-rv="${gi}">Mark reviewed</button></div>
      ${many ? `<p class="k-note">${new Set(items.map(x => x.eid)).size} events: ${esc(names.join(' · '))}</p>` : ''}
      <ul class="k-list2">${lines.map(x => `<li><span class="k-chk ${x.kind}${x.up ? ' up' : ''}">${CH_LABEL[x.kind][1]} ${esc(CH_LABEL[x.kind][0])}</span> ${label(x)}${x.kind === 'dmg' && x.eid ? `<a href="#" data-dmg-go="${esc(x.eid)}">${esc(x.text)} — view reports</a>` : esc(x.text)}</li>`).join('')}</ul></div>`;
  }).join('');
  const counts = Object.entries(CH_LABEL).map(([kk, [l]]) => [l, ch.items.filter(x => x.kind === kk).length]).filter(x => x[1]);
  openModal("What's Changed", `<p><b>${ch.first ? 'Not reviewed yet on this device' : 'Since your last review: ' + esc(when(ch.since))}</b> ${ch.first ? '' : `<span class="k-note">(${esc(ago(ch.since))})</span>`}</p>
    ${ch.first ? '<p class="k-note">You haven\'t marked a review on this device yet, so this lists every significant event being tracked. Mark them as reviewed, and from then on only new developments appear here.</p>' : ''}
    ${counts.length ? `<p class="k-note">${counts.map(([l, n]) => `${esc(l)}: <b>${n}</b>`).join(' · ')}</p>` : ''}
    ${html || '<p class="k-empty">No new developments since your last review.</p>'}
    <div class="k-exp" style="justify-content:flex-end"><button id="kRvAll" class="on">Mark all as reviewed</button></div>
    <p class="k-note">Listed: new active events, and events whose priority score rose by ${esc(String(C.chgMin))} points or more (Settings → What's Changed), became Critical, or gained an emergency or evacuation orders. Ended events are not listed; see Event history.
      Marking developments as reviewed only moves your review point; event history is kept. The review point is stored on this device.
    ${C.demo ? '<b>Demonstration mode: changes are tracked separately and are not saved.</b>' : ''}</p>`);
  $$('#kMBody [data-go]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); closeModal(); select(a.dataset.go, true); }));
  $$('#kMBody [data-hist]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); openHistRecord(a.dataset.hist); }));
  $$('#kMBody [data-dmg-go]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault(); closeModal(); select(a.dataset.dmgGo, true); openReports();
  }));
  $$('#kMBody [data-rv]').forEach(b => b.addEventListener('click', () => { for (const rid of cardRecs[+b.dataset.rv]) markReviewed(rid); openChanges(); }));
  $('#kRvAll').addEventListener('click', () => { markReviewed(null); closeModal(); infoToast('All developments marked as reviewed'); });
}

// ---------------------------------------------------------------- configurable CAT alerts
const AL_KEY = 'cat.alertcfg.v1', AS_KEY = 'cat.alertstate.v1', LOG_KEY = 'cat.alertlog.v1';
const AL_DEF = {enabled:true, sound:false, browser:false, quietOn:false, quietFrom:22, quietTo:6, gapMin:60, digest:3,
  rules:{critical:{on:true}, escalation:{on:true}, evac:{on:true}, tornado:{on:true}, hail:{on:true, v:1.5}, mesh:{on:true, v:2}, wind:{on:true, v:75}, metro:{on:true, v:250000},
    rain:{on:true, v:4}, freeze:{on:true, v:20}, fire:{on:true, v:1000, pop:1000}, snow:{on:true, v:12}, ice:{on:true, v:0.25}, quake:{on:true, v:5, mmi:6}},
  regions:{}};
const AL_RULES = [
  ['critical', 'New or escalated Critical event', null], ['escalation', 'Escalation of an existing event', null], ['evac', 'Evacuation orders or shelter-in-place issued', null], ['tornado', 'Tornado warnings, reported or surveyed tornadoes', null],
  ['hail', 'Reported hail at or above', 'in'], ['mesh', 'Radar-estimated hail (MESH) at or above', 'in'], ['wind', 'Reported wind gust at or above', 'mph'],
  ['metro', 'Severe weather over an area with at least', 'people'], ['rain', 'Reported rainfall at or above', 'in'],
  ['freeze', 'Hard freeze or extreme cold warning, lowest reading at or below', '°F'], ['fire', 'Wildfire at or above', 'acres'],
  ['snow', 'Reported snow at or above', 'in'], ['ice', 'Reported ice accumulation at or above', 'in'], ['quake', 'Earthquake magnitude at or above', 'M']];
let AL = (() => {
  const c = Object.assign({}, AL_DEF, store.get(AL_KEY, {}));
  c.rules = Object.assign({}, AL_DEF.rules, c.rules);
  for (const k of Object.keys(AL_DEF.rules)) c.rules[k] = Object.assign({}, AL_DEF.rules[k], c.rules[k]);
  c.regions = Object.assign({}, c.regions);
  if (C.chime && !store.get(AL_KEY, null)) c.sound = true;          // 2.x setting "Sound for new Critical events" carries over
  return c;
})();
const saveAL = () => store.set(AL_KEY, AL);
function alertHits(e){
  if (e.family === 'outlook' || e.status === 'Historical' || e.status === 'Ended') return [];
  const regs = e.regions.length ? e.regions : ['United States'];
  const mode = regs.map(r => AL.regions[r] || 'normal');
  if (mode.every(m => m === 'mute')) return [];
  const k = mode.includes('normal') ? 1 : 1.25;      // regional adjustment: "higher thresholds" raises every numeric threshold by 25%
  const R = AL.rules, S = e.sev, mx = maxima(e), hits = [];
  const on = r => R[r] && R[r].on;
  const pop = e.fpPop ?? e.population;
  if (on('critical') && e.pclass === 'crit') hits.push({rule:'critical', lvl:e.score || 80, text:`Critical priority${e.score != null ? ' (score ' + e.score + ')' : ''}`});
  if (on('escalation') && e.escalated) hits.push({rule:'escalation', lvl:e.rec.esc.t, text:'Escalating: ' + e.escWhy.slice(0, 2).join('; ')});
  if (on('evac') && (e.evacOrders || (S.evac && /shelter-in-place/.test(S.evac.v))))
    hits.push({rule:'evac', lvl:(e.evacOrders || 0) + 0.5, text:S.evac.v.charAt(0).toUpperCase() + S.evac.v.slice(1)});
  if (on('tornado')){
    if (mx.ef != null) hits.push({rule:'tornado', lvl:10 + mx.ef, text:`EF${mx.ef} tornado (officially surveyed)`});
    else if (S.torReports) hits.push({rule:'tornado', lvl:5 + Math.min(4, S.torReports.v), text:`${S.torReports.v} tornado report${S.torReports.v > 1 ? 's' : ''}`});
    else if (S.torWarn && e.alerts.some(m => m.active && m.a.event === 'Tornado Warning')) hits.push({rule:'tornado', lvl:1 + Math.min(3, S.torWarn.v), text:`Tornado warning${S.torWarn.v > 1 ? 's' : ''} in effect`});
  }
  if (on('hail') && mx.hail != null && mx.hail >= R.hail.v*k) hits.push({rule:'hail', lvl:mx.hail, text:`Hail ${mx.hail}″ reported`});
  if (on('mesh') && mx.mesh != null && mx.mesh >= R.mesh.v*k) hits.push({rule:'mesh', lvl:mx.mesh, text:`Radar-estimated hail ${mx.mesh}″ (MESH)`});
  if (on('wind')){
    const g = Math.max(mx.gust || 0, S.tcWind ? S.tcWind.v : 0);
    if (g && g >= R.wind.v*k) hits.push({rule:'wind', lvl:g, text:mx.gust >= R.wind.v*k ? `Wind gust ${mx.gust} mph reported` : `Sustained hurricane winds ${S.tcWind.v} mph`});
  }
  if (on('metro') && ['severe', 'highwind', 'tropical'].includes(e.family) && e.stage >= 2 && pop != null && pop >= R.metro.v*k)
    hits.push({rule:'metro', lvl:Math.round(pop/1000), text:`Severe weather over about ${fmtN(pop)} people`});
  if (on('rain') && mx.rain != null && mx.rain >= R.rain.v*k) hits.push({rule:'rain', lvl:mx.rain, text:`Rainfall ${mx.rain}″ reported`});
  if (on('freeze') && e.family === 'freeze' && e.alertTypes.some(t => /Hard Freeze Warning|Extreme Cold Warning|Freeze Warning/.test(t))){
    const lo = S.minTemp ? S.minTemp.v : null, th = R.freeze.v - (k > 1 ? 5 : 0);
    if (lo == null || lo <= th) hits.push({rule:'freeze', lvl:lo == null ? 1 : 100 - lo, text:`Hard freeze warning${lo != null ? `, lowest reading ${lo}°F` : ''}`});
  }
  if (on('fire') && e.fires && e.fires.length){
    const ac = e.fires.reduce((a, m) => a + m.fire.acres, 0), near = pop != null && pop >= R.fire.pop;
    if (ac >= R.fire.v*k && (near || e.alertTypes.includes('Fire Warning'))) hits.push({rule:'fire', lvl:ac, text:`Wildfire ${fmtN(ac)} acres${pop != null ? ` near about ${fmtN(pop)} people` : ''}`});
  }
  if (on('snow') && mx.snow != null && mx.snow >= R.snow.v*k) hits.push({rule:'snow', lvl:mx.snow, text:`Snow ${mx.snow}″ reported`});
  if (on('ice') && ((mx.ice != null && mx.ice >= R.ice.v*k) || e.alertTypes.includes('Ice Storm Warning')))
    hits.push({rule:'ice', lvl:mx.ice || 0.01, text:mx.ice != null ? `Ice ${mx.ice}″ reported` : 'Ice Storm Warning'});
  if (on('quake') && e.quake && (e.quake.mag >= R.quake.v*(k > 1 ? 1.05 : 1) || (mx.mmi && mx.mmi >= R.quake.mmi)))
    hits.push({rule:'quake', lvl:e.quake.mag, text:`M${e.quake.mag.toFixed(1)} earthquake${mx.mmi ? ', shaking ' + W.ROMAN[W.mmiK(mx.mmi) - 1] : ''}`});
  return hits;
}
let alertLog = null;
const getLog = () => alertLog || (alertLog = pstore.get(LOG_KEY, []));
const saveLog = () => { alertLog = getLog().slice(-300); pstore.set(LOG_KEY, alertLog); };
const STALE = 24*3600000;
const ackAlert = (x, now) => { if (!x.ack){ x.ack = true; x.ackT = now || Date.now(); } };
// 3.2.3: clears the Alerts screen the way What's Changed does. Acknowledged alerts leave at once (each alert is already saved in its
// event's history); alerts for events no longer on the map leave 24 hours after they last fired.
const alertRecs = x => x.recs || [x.rec];
// 3.2.4: alerts are combined by area and kind of hazard, not exact event name: "Rockies — Winter storm" and "Rockies — Blizzard"
// are one row, as are "Flooding", "Flash flooding" and "River flooding forecast" in one region. Named storms, fires, quakes and
// evacuations keep their own rows.
const AREA_GROUP = [[/^(Winter storm|Blizzard|Ice storm)$/, 'Winter weather'], [/flood/i, 'Flooding'], [/^(Hard freeze|Extreme cold)$/, 'Freeze & extreme cold'],
  [/^(Tornadoes & severe storms|Severe hail|Damaging winds|Radar-estimated hail|Severe storm risk)$/, 'Severe storms'], [/^(High winds)$/, 'High winds'], [/^(Extreme heat)$/, 'Extreme heat']];
function alertArea(name){
  const m = /^(.+?) — (.+)$/.exec(name || '');
  if (!m || !REGIONS.includes(m[1]) || m[2] === 'Flood watch') return name;
  for (const [re, g] of AREA_GROUP) if (re.test(m[2])) return m[1] + ' — ' + g;
  return name;
}
function pruneLog(now){
  const log = getLog(), live = new Set(EVENTS.filter(e => e.status !== 'Ended' && e.status !== 'Historical').map(e => e.recId));
  const keep = log.filter(x => !x.ack && (alertRecs(x).some(r => live.has(r)) || now - x.t < STALE));
  if (keep.length !== log.length){ alertLog = keep; saveLog(); }
}
// 3.2.2: every alert is also written to the event's history record, which keeps it after it leaves the Alerts screen
function recordAlertInHistory(f){
  const r = hist().ev[f.rec]; if (!r) return;
  r.alerts = (r.alerts || []).concat({t:f.t, rule:f.rule, text:f.text}).slice(-60);
}
function evaluateAlerts(evs, now){
  pruneLog(now);
  if (!AL.enabled) return;
  const state = pstore.get(AS_KEY, null), firstEver = !state, st = state || {};
  const fired = [];
  for (const e of evs){
    if (!e.recId) continue;
    e.alertHits = alertHits(e);
    for (const h of e.alertHits){
      const key = e.recId + '|' + h.rule, prev = st[key];
      if (h.rule === 'escalation'){
        // 3.2.2: escalation alerts only for a new kind of reason. Before, the escalation time stamp changed on every refresh
        // while an event kept growing, so the same "Escalating" alert repeated every hour all day.
        const kinds = e.escWhy.map(escKind), had = prev && now - prev.t < 12*3600000 ? prev.kinds || [] : [];
        const added = e.escWhy.filter(x => !had.includes(escKind(x)));
        if (!added.length) continue;
        if (prev && now - prev.t < AL.gapMin*60000) continue;
        st[key] = {lvl:h.lvl, t:now, kinds:[...new Set(had.concat(kinds))]};
        h.text = 'Escalating: ' + added.slice(0, 2).join('; ');
      } else {
        const worse = !prev || h.lvl > prev.lvl*1.1 + 0.001;
        if (!worse) continue;
        if (prev && now - prev.t < AL.gapMin*60000) continue;     // 3.2.2: Critical no longer skips the repeat limit
        st[key] = {lvl:h.lvl, t:now};
      }
      fired.push({id:hash(key + now), t:now, rec:e.recId, eid:e.id, rule:h.rule, text:h.text, name:e.name, cls:e.pclass, ack:false, demo:!!e.demo});
    }
  }
  for (const k of Object.keys(st)) if (now - st[k].t > 14*86400000) delete st[k];
  pstore.set(AS_KEY, st);
  if (!fired.length) return;
  // 3.2.3: a newer alert of the same type for the same event, or for another event with the same name (one storm reported by several
  // NWS offices), updates the unacknowledged row instead of adding another
  const log = getLog();
  for (const f of fired){
    recordAlertInHistory(f);
    const old = log.find(x => !x.ack && x.rule === f.rule && !!x.demo === !!f.demo && alertArea(x.name) === alertArea(f.name));
    if (old) Object.assign(old, {t:f.t, text:f.text, eid:f.eid, rec:f.rec, recs:[...new Set(alertRecs(old).concat(f.rec))], name:f.name,
      cls:RANK(f.cls) > RANK(old.cls) ? f.cls : old.cls, n:(old.n || 1) + 1, names:[...new Set((old.names || [old.name]).concat(f.name))]});
    else log.push(f);
  }
  saveLog(); saveHist(true);
  const quiet = quietNow(AL.quietOn, AL.quietFrom, AL.quietTo);
  if (quiet) return;
  if (firstEver){ alertToast([], `${new Set(fired.map(f => alertArea(f.name))).size} events meet your CAT alert thresholds. Open Alerts to review them.`); return; }
  const byEv = [...new Map(fired.map(f => [alertArea(f.name), fired.filter(g => alertArea(g.name) === alertArea(f.name))])).values()];
  alertToast(byEv.length <= AL.digest ? byEv : [], byEv.length > AL.digest ? `${byEv.length} events triggered CAT alerts. Open Alerts to review them.` : '');
  if (AL.sound) chime(fired.some(f => f.cls === 'crit') ? 2 : 1);
  if (AL.browser && !W.IN_APP && 'Notification' in window && Notification.permission === 'granted' && document.hidden){
    try { new Notification('CAT Assessment Wall', {body:byEv.slice(0, 3).map(g => g[0].name + ': ' + g.map(x => x.text).join('; ')).join('\n'), tag:'cat-alert'}); } catch (err) {}
  }
}
function chime(n){
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < n; i++){ const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = i ? 660 : 880; g.gain.value = .09;
      o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + i*.45); o.stop(ac.currentTime + i*.45 + .32); }
    setTimeout(() => ac.close && ac.close(), 2000);
  } catch (err) {}
}
let alertToastTimer = null;
function alertToast(groups, summary){
  let t = $('#kAlertToast');
  if (!t){ t = document.createElement('div'); t.id = 'kAlertToast'; t.className = 'k-atoast'; t.setAttribute('role', 'alert'); document.body.appendChild(t); }
  t.innerHTML = `<div class="hd"><b>CAT alert</b><span class="k-note">${esc(new Date().toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}))} · supplements official warnings</span></div>` +
    (summary ? `<p>${esc(summary)}</p>` : groups.map(g => `<p class="pc-${g[0].cls || 'na'}"><b>${esc(alertArea(g[0].name))}</b><br>${g.map(x => esc(x.text)).join('<br>')}</p>`).join('')) +
    '<div class="bt"><button data-t="ack">Acknowledge</button><button data-t="view">View alerts</button></div>';
  t.hidden = false;
  $$('[data-t]', t).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.t === 'ack'){ const now = Date.now(); for (const x of getLog()) ackAlert(x, now); pruneLog(now); saveLog(); } else openAlerts();
    t.hidden = true; renderBadges(); render();
  }));
  clearTimeout(alertToastTimer); alertToastTimer = setTimeout(() => { t.hidden = true; }, 90000);
}
const unackedFor = rid => getLog().some(x => !x.ack && alertRecs(x).includes(rid) && !!x.demo === !!C.demo);
// 3.2.3: open alerts grouped by event name, newest first: one row per storm however many alerts or records it has
function alertGroups(){
  const g = new Map();
  for (const x of getLog()) if (!x.ack && !!x.demo === !!C.demo){ const k = alertArea(x.name); (g.get(k) || g.set(k, []).get(k)).push(x); }
  return [...g.values()].map(a => a.sort((p, q) => q.t - p.t)).sort((p, q) => q[0].t - p[0].t);
}
function openAlerts(){
  pruneLog(Date.now());
  const groups = alertGroups(), ruleName = k => (AL_RULES.find(r => r[0] === k) || [0, k])[1];
  const rows = groups.slice(0, 120).map(a => {
    const x = a[0], cls = a.reduce((c, y) => RANK(y.cls) > RANK(c) ? y.cls : c, x.cls), n = a.reduce((k, y) => k + (y.n || 1), 0);
    const entries = a.map(y => {
      const live = EVENTS.find(e => e.recId === y.rec && alertArea(e.name) === alertArea(y.name));
      const n = /\b(\d+) new damage reports?\b/.exec(y.text);
      const count = live && (C.demo || W.dmg.ok?.lsr) && !W.dmgLoading && W.dmgHours === C.period ? live.damageReports.length : C.demo && live ? live.damageReports.length : null;
      const text = n ? (count == null ? y.text + ' (recorded earlier; current damage count unavailable)' :
        y.text.replace(n[0], n[0] + ' — ' + count + ' total currently linked') + ' (increase recorded earlier)') : y.text;
      return {y, live, text, damage:!!n};
    });
    const area = alertArea(x.name), names = [...new Set(a.flatMap(y => y.names || [y.name]))];
    return `<div class="k-rep"><b class="pc-${cls || 'na'}" style="color:var(--pi)">● ${esc(area)}</b>
    ${names.length > 1 || names[0] !== area ? `<span class="k-note">${esc(names.join(' · '))}</span><br>` : ''}
    <span class="k-note">${esc(when(x.t))} · ${esc([...new Set(a.map(y => ruleName(y.rule)))].join(', '))}${n > 1 ? ` · ${n} alerts` : ''}</span>
    <div>${entries.map(({y,live,text,damage}) => `<div>${esc(text)} · ${live ? `<a href="#" data-go="${esc(live.id)}">Open event</a>${damage && live.damageReports.length ? ` · <a href="#" data-dmg-go="${esc(live.id)}">View reports</a>` : ''}` : `<a href="#" data-hist="${esc(y.rec)}">History</a>`}</div>`).join('')}</div>
    <div>
    <button data-ackn="${esc(area)}" style="margin-left:.5em">Acknowledge</button></div></div>`;
  }).join('');
  const quiet = quietNow(AL.quietOn, AL.quietFrom, AL.quietTo);
  openModal(`CAT alerts${groups.length ? ' (' + groups.length + ')' : ''}`, `<p class="k-note">${AL.enabled ? 'Alerts are on.' : '<b>Alerts are off.</b>'} ${quiet ? 'Quiet hours now: alerts are recorded silently.' : ''}
    Alerts are checked each time data refreshes while this page is open. They are not delivered when the app or browser is closed.
    Alerts for the same kind of hazard in the same area are combined into one row. Acknowledged alerts leave this list and stay in each event's history.
    <b>CAT alerts supplement, and do not replace, official emergency warnings.</b></p>
    <div class="k-exp"><button id="kAckAll" ${groups.length ? '' : 'disabled'}>Acknowledge all</button><button id="kAlCfg">Alert settings</button></div>
    ${rows || '<p class="k-empty">No alerts waiting. Past alerts are in each event\'s history.</p>'}`);
  // 3.2.5: Acknowledge all, or acknowledging the last row, closes the window (as Mark all as reviewed does in What's Changed)
  const done = all => { pruneLog(Date.now()); saveLog(); renderBadges(); render();
    if (all || !alertGroups().length){ closeModal(); infoToast('All CAT alerts acknowledged'); } else openAlerts(); };
  $('#kAckAll').addEventListener('click', () => { const now = Date.now(); for (const x of getLog()) if (!!x.demo === !!C.demo) ackAlert(x, now); done(true); });
  $('#kAlCfg').addEventListener('click', openAlertSettings);
  $$('#kMBody [data-ackn]').forEach(b => b.addEventListener('click', () => { const now = Date.now();
    for (const x of getLog()) if (alertArea(x.name) === b.dataset.ackn && !!x.demo === !!C.demo) ackAlert(x, now); done(); }));
  $$('#kMBody [data-go]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); closeModal(); select(a.dataset.go, true); }));
  $$('#kMBody [data-dmg-go]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault(); closeModal(); select(a.dataset.dmgGo, true); openReports();
  }));
  $$('#kMBody [data-hist]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); openHistRecord(a.dataset.hist); }));
}
function openAlertSettings(){
  const R = AL.rules;
  const ruleRow = ([k, label, unit]) => `<span><label><input type="checkbox" data-ar="${k}" ${R[k].on ? 'checked' : ''}> ${esc(label)}</label></span>
    <span>${unit ? `<input type="number" step="any" min="0" data-av="${k}" value="${R[k].v}" aria-label="${esc(label)}"> ${esc(unit)}` : ''}
    ${k === 'fire' ? `<br><span class="k-note">near at least</span> <input type="number" min="0" data-ap="fire" value="${R.fire.pop}"> people` : ''}
    ${k === 'quake' ? `<br><span class="k-note">or shaking intensity</span> <input type="number" min="3" max="10" data-ap="quake" value="${R.quake.mmi}">` : ''}</span>`;
  const notify = typeof Notification !== 'undefined' && !W.IN_APP;
  openModal('CAT alert settings', `<div class="k-form k-alform">
    <span><b>CAT alerts on</b></span><input type="checkbox" id="aOn" ${AL.enabled ? 'checked' : ''}>
    <span>Alert sound${W.IN_APP ? ' (SMART Board speaker)' : ''}</span><input type="checkbox" id="aSound" ${AL.sound ? 'checked' : ''}>
    <span>Browser notifications while this page is open in another tab${notify ? '' : ' <span class="k-note">(not available here)</span>'}</span><input type="checkbox" id="aBrowser" ${AL.browser ? 'checked' : ''} ${notify ? '' : 'disabled'}>
    <span>Quiet hours (no sound or pop-ups; alerts are still recorded)</span><input type="checkbox" id="aQuiet" ${AL.quietOn ? 'checked' : ''}>
    <span>Quiet from / until (hour, 0–23)</span><span><input type="number" min="0" max="23" id="aQf" value="${AL.quietFrom}"> – <input type="number" min="0" max="23" id="aQt" value="${AL.quietTo}"></span>
    <span>Repeat an alert for the same event no sooner than (minutes, unless it gets worse past the threshold again)</span><input type="number" min="5" max="1440" id="aGap" value="${AL.gapMin}">
    <span>Show events individually up to (more become one summary)</span><input type="number" min="1" max="8" id="aDig" value="${AL.digest}">
    <label class="full" style="margin-top:.6em"><b>Screening thresholds</b> <span class="k-note">(suggested defaults from the specification; all adjustable)</span></label>
    ${AL_RULES.map(ruleRow).join('')}
    <p class="full k-note">Freeze duration (for example below 20°F for 12 hours) is not measured yet: the freeze alert uses NWS hard freeze and extreme cold warnings, whose criteria include duration, plus the lowest current station reading.
    Rainfall uses public rain reports. Radar-estimated hail (MESH) often runs larger than hail on the ground, so its default threshold is higher.</p>
    <label class="full" style="margin-top:.6em"><b>Regional adjustments</b></label>
    ${REGIONS.map(r => `<span>${esc(r)}</span><select data-reg="${esc(r)}"><option value="normal">Normal thresholds</option><option value="higher">Higher thresholds (+25%)</option><option value="mute">Muted</option></select>`).join('')}
    <p class="full k-note">On the website, browser notifications need your permission (the browser will ask). Nothing is sent when the page is closed: there is no background service.
    CAT alerts supplement, and do not replace, official emergency warning systems.</p>
    <span class="full" style="display:flex;gap:.5em;justify-content:flex-end"><button id="aTest">Test sound</button><button id="aReset">Restore defaults</button><button id="aSave" class="on">Save</button></span></div>`);
  $$('#kMBody [data-reg]').forEach(s2 => { s2.value = AL.regions[s2.dataset.reg] || 'normal'; });
  $('#aTest').addEventListener('click', () => chime(2));
  $('#aReset').addEventListener('click', () => { AL = JSON.parse(JSON.stringify(AL_DEF)); saveAL(); openAlertSettings(); });
  $('#aSave').addEventListener('click', async () => {
    AL.enabled = $('#aOn').checked; AL.sound = $('#aSound').checked; AL.quietOn = $('#aQuiet').checked;
    AL.quietFrom = clamp(Math.round(+$('#aQf').value || 0), 0, 23); AL.quietTo = clamp(Math.round(+$('#aQt').value || 0), 0, 23);
    AL.gapMin = clamp(+$('#aGap').value || 60, 5, 1440); AL.digest = clamp(Math.round(+$('#aDig').value || 3), 1, 8);
    $$('#kMBody [data-ar]').forEach(x => { AL.rules[x.dataset.ar].on = x.checked; });
    $$('#kMBody [data-av]').forEach(x => { const v = +x.value; if (v > 0 || (x.dataset.av === 'freeze' && !isNaN(v))) AL.rules[x.dataset.av].v = v; });
    $$('#kMBody [data-ap]').forEach(x => { const v = +x.value; if (!isNaN(v)) AL.rules[x.dataset.ap][x.dataset.ap === 'quake' ? 'mmi' : 'pop'] = v; });
    $$('#kMBody [data-reg]').forEach(s2 => { if (s2.value === 'normal') delete AL.regions[s2.dataset.reg]; else AL.regions[s2.dataset.reg] = s2.value; });
    const wantBrowser = $('#aBrowser').checked;
    if (wantBrowser && typeof Notification !== 'undefined' && Notification.permission !== 'granted'){
      try { await Notification.requestPermission(); } catch (e) {}
      if (Notification.permission !== 'granted'){ AL.browser = false; saveAL(); infoToast('The browser did not allow notifications. In-page alerts still work.'); closeModal(); return; }
    }
    AL.browser = wantBrowser; saveAL(); closeModal(); infoToast('Alert settings saved'); rebuild();
  });
}

// ---------------------------------------------------------------- header badges
function renderBadges(){
  if (!built) return;
  const ch = computeChanges(), n = ch ? ch.events : 0;
  const b = $('#kChanges'); if (b){ b.classList.toggle('hot', n > 0); $('.bdg', b).textContent = n ? String(n) : ''; $('.bdg', b).hidden = !n;
    b.setAttribute('aria-label', `What's Changed: ${n} event${n === 1 ? '' : 's'} with new developments`); }
  const un = alertGroups().length, a = $('#kAlerts');
  if (a){ a.classList.toggle('hot', un > 0); $('.bdg', a).textContent = un ? String(un) : ''; $('.bdg', a).hidden = !un; a.setAttribute('aria-label', `CAT alerts: ${un} not acknowledged`); }
}

// ---------------------------------------------------------------- escalation & priority history (event detail)
function histChart(rec){
  const pts = (rec && rec.pts || []).filter(p => p[1] != null);
  if (pts.length < 2) return '<p class="k-note">Priority history appears after the event has been tracked through a few refreshes.</p>';
  const Wd = 560, Ht = 190, L = 46, Rr = 14, T = 14, B = 34, t0 = pts[0][0], t1 = Math.max(pts[pts.length - 1][0], t0 + 60000);
  const X = t => L + (t - t0)/(t1 - t0)*(Wd - L - Rr), Y = s => T + (1 - s/100)*(Ht - T - B);
  const th = C.thresholds;
  const band = (lo, hi, col) => `<rect x="${L}" y="${Y(hi)}" width="${Wd - L - Rr}" height="${Y(lo) - Y(hi)}" fill="${col}" opacity=".13"/>`;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const fmtT = t => new Date(t).toLocaleString([], {month:'numeric', day:'numeric', hour:'numeric'});
  return `<svg class="k-hchart" viewBox="0 0 ${Wd} ${Ht}" role="img" aria-label="Priority score over time, from ${esc(fmtT(t0))} to ${esc(fmtT(t1))}">
    ${band(th.crit, 100, PCOLOR.crit)}${band(th.high, th.crit, PCOLOR.high)}${band(th.elev, th.high, PCOLOR.elev)}${band(0, th.elev, PCOLOR.mon)}
    ${[0, th.elev, th.high, th.crit, 100].map(v => `<text x="${L - 6}" y="${Y(v) + 5}" text-anchor="end">${v}</text>`).join('')}
    <path d="${path}" fill="none" stroke="currentColor" stroke-width="3"/>
    ${pts.map(p => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="3.5" fill="${PCOLOR[['mon', 'elev', 'high', 'crit'][p[2]] || 'na']}"/>`).join('')}
    <text x="${L}" y="${Ht - 8}">${esc(fmtT(t0))}</text><text x="${Wd - Rr}" y="${Ht - 8}" text-anchor="end">${esc(fmtT(t1))}</text></svg>`;
}
function escalationHtml(e){
  const r = e.rec; if (!r) return '';
  const pts = r.pts || [], last = pts[pts.length - 1] || [];
  return `<h3>Escalation monitoring & priority history</h3>
    ${e.escalated ? `<div class="k-reco" style="border-color:var(--p-high)"><b>▲ Escalating</b> (detected ${esc(ago(r.esc.t))})<ul class="k-list2">${escalationTexts(e).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`
      : '<p class="k-note">No escalation in the last 3 hours.</p>'}
    ${histChart(r)}
    <dl class="k-kv">${[['First recorded on this device', when(r.first)], ['Peak priority', `${PNAME(r.peak.c)}${r.peak.s != null ? ' ' + r.peak.s : ''} (${when(r.peak.t)})`],
      ['Counties of concern', `${last[3] ?? '—'} now · ${(r.co || []).length} over the event's life`], ['Damage reports', `${e.damageReports.length} now · ${r.dmg} peak`]]
      .map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
    <p class="k-note">Escalation compares the event with its state about three hours earlier: priority class, score (+10), footprint (+25%), counties (+3), damage reports (+3),
    larger hail or stronger gusts, surveyed EF rating, hurricane category, fire growth and new emergencies.</p>`;
}

// ---------------------------------------------------------------- historical event register (UI)
const HP = {period:'7d', from:'', to:'', q:'', state:'all', fam:'all', pri:'all'};
function histRange(){
  const now = Date.now(), day = 86400000;
  if (HP.period === 'custom'){
    const a = Date.parse(HP.from + 'T00:00'), b = Date.parse(HP.to + 'T23:59:59');
    return [isNaN(a) ? 0 : a, isNaN(b) ? now : b];
  }
  if (HP.period === 'ytd') return [new Date(new Date().getFullYear(), 0, 1).getTime(), now];
  return [now - ({'24h':1, '3d':3, '7d':7, '30d':30}[HP.period] || 7)*day, now];
}
function histRows(){
  const [a, b] = histRange(), q = HP.q.trim().toLowerCase();
  const live = new Map(EVENTS.filter(e => e.recId).map(e => [e.recId, e]));
  return Object.values(hist().ev).filter(r => {
    if (r.last < a || r.t0 > b) return false;
    if (HP.state !== 'all' && !(r.states || []).includes(HP.state)) return false;
    if (HP.fam !== 'all' && r.family !== HP.fam) return false;
    if (HP.pri !== 'all' && (HP.pri === 'ch' ? RANK(r.peak.c) < 2 : r.peak.c !== HP.pri)) return false;
    if (q){
      const hay = [r.id, r.name, r.type, (r.states || []).join(' '), Object.keys(hist().al).filter(k => hist().al[k] === r.id).join(' ')].join(' ').toLowerCase();
      const coHit = (r.co || []).some(f => f.includes(q) || ((CO.byFips.get(f) || {}).name || '').toLowerCase().includes(q));
      if (!hay.includes(q) && !coHit) return false;
    }
    return true;
  }).sort((x, y) => RANK(y.peak.c) - RANK(x.peak.c) || (y.peak.s ?? -1) - (x.peak.s ?? -1) || y.last - x.last).map(r => ({r, live:live.get(r.id)}));
}
function openHistory(){
  const Hh = hist(), n = Object.keys(Hh.ev).length;
  const sts = [...new Set(Object.values(Hh.ev).flatMap(r => r.states || []))].sort();
  const rows = histRows();
  const per = [['24h', '24 hours'], ['3d', '3 days'], ['7d', '7 days'], ['30d', '30 days'], ['ytd', 'Year to date'], ['custom', 'Custom']];
  let bytes = 0; try { bytes = (localStorage.getItem(H_KEY) || '').length; } catch (e) {}
  openModal('Event history', `<p class="k-note">${C.demo ? '<b>Demonstration mode: demonstration events are never recorded; showing this session only.</b> ' : ''}
    Kept by this device (Weather Wall records) since <b>${esc(when(Hh.since))}</b>: ${n} event${n === 1 ? '' : 's'}${bytes ? `, ${Math.round(bytes/1024)} KB` : ''}.
    Events are recorded only while CAT Assessment Wall is open on this device. There is no external archive yet, so earlier events, and events that happened while this
    device was off, are not included. A shared archive across devices is planned for Phase 4.</p>
    <div class="k-chips" id="hPer">${per.map(([k, l]) => `<button data-hp="${k}" class="${HP.period === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="k-hfil" ${HP.period === 'custom' ? '' : 'hidden'} id="hCustom"><label>From <input type="date" id="hFrom" value="${esc(HP.from)}"></label><label>To <input type="date" id="hTo" value="${esc(HP.to)}"></label></div>
    <div class="k-hfil"><input type="search" id="hQ" placeholder="Search name, reference, county or FIPS" value="${esc(HP.q)}" aria-label="Search history">
      <select id="hSt" aria-label="State"><option value="all">All states</option>${sts.map(s2 => `<option ${HP.state === s2 ? 'selected' : ''}>${s2}</option>`).join('')}</select>
      <select id="hFam" aria-label="Event type"><option value="all">All types</option>${Object.entries(FAMILY).filter(([k]) => k !== 'outlook').map(([k, v]) => `<option value="${k}" ${HP.fam === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
      <select id="hPri" aria-label="Peak priority"><option value="all">Any peak priority</option><option value="ch" ${HP.pri === 'ch' ? 'selected' : ''}>Critical + High</option>
        ${PCLASS.map(([k, l]) => `<option value="${k}" ${HP.pri === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <p class="k-note">${rows.length} event${rows.length === 1 ? '' : 's'} match. <a href="#" id="hCsv">Export these (CSV)</a></p>
    <div style="overflow:auto"><table class="k-tbl"><thead><tr><th>Started</th><th>Event</th><th>Peak</th><th>States</th><th class="n">Counties</th><th>Last seen</th></tr></thead><tbody>
    ${rows.slice(0, 300).map(({r, live}) => `<tr><td>${esc(when(r.t0))}</td><td><a href="#" data-hr="${esc(r.id)}">${esc(r.name)}</a><div class="k-note">${esc(r.id)} · ${esc(r.type || '')}</div></td>
      <td class="pc-${r.peak.c || 'na'}"><b style="color:var(--pi)">${esc(PNAME(r.peak.c))}${r.peak.s != null ? ' ' + r.peak.s : ''}</b></td><td>${esc((r.states || []).join(', '))}</td>
      <td class="n">${(r.co || []).length}</td><td>${live ? '<span class="k-tag new">Live</span>' : esc(ago(r.last))}</td></tr>`).join('')}</tbody></table></div>
    ${rows.length > 300 ? '<p class="k-note">Showing the first 300. Narrow the search to see others.</p>' : ''}`);
  const re = () => openHistory();
  $$('#kMBody [data-hp]').forEach(b => b.addEventListener('click', () => { HP.period = b.dataset.hp; re(); }));
  const deb = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { const pos = $('#hQ').selectionStart; HP.q = $('#hQ').value; re(); const q2 = $('#hQ'); q2.focus(); try { q2.setSelectionRange(pos, pos); } catch (e) {} }, 350); }; })();
  $('#hQ').addEventListener('input', deb);
  for (const [id, k] of [['#hSt', 'state'], ['#hFam', 'fam'], ['#hPri', 'pri']]) $(id).addEventListener('change', ev => { HP[k] = ev.target.value; re(); });
  for (const [id, k] of [['#hFrom', 'from'], ['#hTo', 'to']]) $(id).addEventListener('change', ev => { HP[k] = ev.target.value; re(); });
  $$('#kMBody [data-hr]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); const live = EVENTS.find(e => e.recId === a.dataset.hr);
    if (live){ closeModal(); select(live.id, true); } else openHistRecord(a.dataset.hr); }));
  $('#hCsv').addEventListener('click', ev => { ev.preventDefault(); exportHistory(rows.map(x => x.r)); });
}
function openHistRecord(rid){
  const r = hist().ev[rid];
  if (!r){ openModal('Event history', '<p class="k-empty">This event is not in this device\'s history.</p>'); return; }
  const live = EVENTS.find(e => e.recId === rid);
  const co = (r.co || []).map(f => CO.byFips.get(f)).filter(Boolean).sort((a, b) => a.st.localeCompare(b.st) || a.name.localeCompare(b.name));
  openModal(r.name, `<p class="k-note">Historical record kept by this device (Weather Wall), not an external archive. Source records came from:
    ${esc((r.sources || []).map(x => SRC_NAME[x] || x).join(', '))}.</p>
    <dl class="k-kv">${[['Reference', r.id], ['Type', r.type], ['Started', when(r.t0)], ['Last update', when(r.upd)], ['Last seen', when(r.last)],
      ['Status when last seen', r.status], ['Peak priority', `${PNAME(r.peak.c)}${r.peak.s != null ? ' ' + r.peak.s : ''} (${when(r.peak.t)})`],
      ['States', (r.states || []).join(', ')], ['Counties of concern', `${co.length}`], ['Largest impact area', r.area != null ? fmtN(r.area) + ' mi²' : 'N/A'],
      ['Damage reports (peak)', r.dmg], ['Measurements', r.sevTxt || '—'],
      ['Potential damage', (r.dmgChars || []).map(p => DAMAGE[p] ? DAMAGE[p].label : p).join(', ')]].map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(String(b ?? '—'))}</dd>`).join('')}</dl>
    ${r.alerts && r.alerts.length ? `<h3>CAT alerts</h3>${r.alerts.slice().reverse().map(a => `<div class="k-rep"><span class="k-note">${esc(when(a.t))} · ${esc((AL_RULES.find(x => x[0] === a.rule) || [0, a.rule])[1])}</span><div>${esc(a.text)}</div></div>`).join('')}` : ''}
    ${r.esc ? `<p class="k-note"><b>Last escalation (${esc(when(r.esc.t))}):</b> ${esc(r.esc.why.join('; '))}</p>` : ''}
    <h3>Priority history</h3>${histChart(r)}
    ${co.length ? `<h3>Counties</h3><p class="k-note">${co.slice(0, 80).map(c => esc(c.name + ' ' + c.st + ' (' + c.fips + ')')).join(', ')}${co.length > 80 ? ` and ${co.length - 80} more` : ''}</p>` : ''}
    <div class="k-exp">${live ? '<button id="hrLive" class="on">Open live event</button>' : ''}<button data-hx="csv">Counties (CSV)</button><button data-hx="geo">GeoJSON</button><button data-hx="kml">KML</button></div>
    <p class="k-note">Stored footprints are simplified copies (about 1 km precision) of the event's footprints and warning polygons. Public information only.</p>`);
  if (live) $('#hrLive').addEventListener('click', () => { closeModal(); select(live.id, true); });
  $$('#kMBody [data-hx]').forEach(b => b.addEventListener('click', () => exportHistRecord(r, b.dataset.hx)));
}
const SRC_NAME = {alert:'NWS warnings and watches', lsr:'NWS storm reports', survey:'NWS damage surveys', river:'NWS river gauges', quake:'USGS earthquakes', spc:'SPC outlooks',
  nhc:'National Hurricane Center', fire:'NIFC wildfire perimeters', rivfc:'NWS river forecasts', mesh:'NOAA MRMS MESH radar'};
function exportHistory(recs){
  const rows = recs.map(r => [r.id, r.name, r.type, FAMILY[r.family] ? FAMILY[r.family].label : r.family, PNAME(r.peak.c), r.peak.s, iso(r.t0), iso(r.upd), iso(r.last), r.status,
    (r.states || []).join(' '), (r.co || []).length, (r.co || []).join(' '), r.area, r.pop != null ? Math.round(r.pop) : null, r.dmg, r.rep, r.sevTxt,
    (r.dmgChars || []).map(p => DAMAGE[p] ? DAMAGE[p].label : p).join('; '), 'Weather Wall records on this device']);
  download(`cat-history-${stamp()}.csv`, toCSV(['event_id', 'event_name', 'type', 'family', 'peak_priority', 'peak_score', 'started_utc', 'updated_utc', 'last_seen_utc', 'status',
    'states', 'counties', 'county_fips', 'max_impact_area_mi2', 'population_est', 'damage_reports', 'storm_reports', 'measurements', 'potential_damage', 'record_source'], rows), 'text/csv');
}
function histFeatures(r){
  const base = {event_id:r.id, event_name:r.name, record_source:'Weather Wall records on this device (simplified geometry)'};
  return (r.fp || []).map(f => ({type:'Feature', geometry:f.g, properties:Object.assign({feature:f.k === 'warning' ? 'official warning area (not impact)' : 'footprint', footprint:f.l,
    basis:f.b, footprint_class:f.k === 'warning' ? 'Official warning polygon (not impact)' : FP_CLASS[f.k] || f.b}, base)}))
    .concat([{type:'Feature', geometry:{type:'Point', coordinates:[(r.bbox[0] + r.bbox[2])/2, (r.bbox[1] + r.bbox[3])/2]}, properties:Object.assign({feature:'event summary',
      type:r.type, peak_priority:PNAME(r.peak.c), peak_score:r.peak.s, started:iso(r.t0), last_seen:iso(r.last), states:(r.states || []).join(' '), counties:(r.co || []).length,
      measurements:r.sevTxt}, base)}]);
}
function exportHistRecord(r, kind){
  if (kind === 'csv'){
    const rows = (r.co || []).map(f => { const c = CO.byFips.get(f); return [r.id, r.name, f, c ? c.name : '', c ? c.st : STATE_FIPS[f.slice(0, 2)] || '', popOf(f), huOf(f), PNAME(r.peak.c), r.peak.s, 'Weather Wall records on this device']; });
    download(`cat-history-${r.id}-counties-${stamp()}.csv`, toCSV(['event_id', 'event_name', 'county_fips', 'county', 'state', 'county_population', 'county_housing_units', 'peak_priority', 'peak_score', 'record_source'], rows), 'text/csv');
  } else if (kind === 'geo'){
    download(`cat-history-${r.id}-${stamp()}.geojson`, JSON.stringify({type:'FeatureCollection', name:r.name, generated:new Date().toISOString(), notice:NOTICE, features:histFeatures(r)}), 'application/geo+json');
  } else {
    const feats = histFeatures(r);
    download(`cat-history-${r.id}-${stamp()}.kml`, window.CATX.kml({name:r.name + ' (history)', description:NOTICE + ' Simplified geometry from records kept on this device.', styles:KML_STYLES,
      folders:[{name:'Event', features:feats.map(f => ({name:f.properties.footprint || f.properties.event_name, geom:f.geometry, style:kmlStyleOf(f.properties.footprint_class || 'summary'),
        description:f.properties.basis || '', data:f.properties}))}]}), 'application/vnd.google-earth.kml+xml');
  }
}

// ---------------------------------------------------------------- KML exports
const KML_STYLES = {
  radar:{color:'#be4bdb', fillOpacity:.4}, est:{color:'#4dabf7', fillOpacity:.35}, survey:{color:'#8c6e4e', fillOpacity:.6, width:3}, fire:{color:'#ff6b35', fillOpacity:.45},
  warning:{color:'#ff6b76', fillOpacity:.12, width:2}, evac:{color:'#ff4d6d', fillOpacity:.2, width:3}, forecast:{color:'#f9c74f', fillOpacity:.08, width:2}, county:{color:'#f9c74f', fillOpacity:.05, width:1},
  report:{color:'#1c7ed6', scale:.7, label:0}, damage:{color:'#e03131', scale:.8, label:0}, summary:{color:'#ffffff', scale:1.1, label:1}, user:{color:'#9fd3ff', fillOpacity:.15}
};
const kmlStyleOf = cls => /evacuation/i.test(cls) ? 'evac' : /^Radar/.test(cls) ? 'radar' : /surveyed/i.test(cls) ? 'survey' : /perimeter/i.test(cls) ? 'fire' : /^Estimated/.test(cls) ? 'est'
  : /warning/i.test(cls) ? 'warning' : /Forecast/.test(cls) ? 'forecast' : 'summary';
function eventKmlFolders(e, withCounties){
  const base = {event_id:e.id, event_name:e.name, priority:PNAME(e.pclass), score:e.score, demonstration:e.demo ? 'yes' : 'no'};
  const cx = (e.bbox[0] + e.bbox[2])/2, cy = (e.bbox[1] + e.bbox[3])/2;
  const folders = [];
  folders.push({name:'Event summary', features:[{name:e.name, style:'summary', geom:{type:'Point', coordinates:[cx, cy]},
    description:`${e.type}. ${PNAME(e.pclass)}${e.score != null ? ' ' + e.score + '/100' : ''}. ${sevSummary(e)}`,
    data:Object.assign({type:e.type, status:e.status, confidence:e.confidence, started_utc:iso(e.t0), updated_utc:iso(e.upd), states:e.states.join(' '), counties:e.counties.size,
      impact_area_mi2:e.impactArea != null ? Math.round(e.impactArea*10)/10 : '', potential_damage:e.damageChars.map(p => DAMAGE[p].label).join('; '), recommended_action:recommend(e).join(' ')}, base)}]});
  folders.push({name:'Footprints', description:'Radar-estimated, estimated, officially surveyed and mapped footprints. Estimates are not verified damage boundaries.',
    features:e.footprints.filter(f => f.kind !== 'evac').map(f => { const cls = FP_CLASS[f.kind] || f.basis; return {name:f.label, style:kmlStyleOf(cls), geom:f.geom, description:`${cls}. ${f.basis}.`,
      data:Object.assign({footprint_class:cls, basis:f.basis, area_mi2:Math.round((f.areaMi || 0)*10)/10, counties:f.counties ? f.counties.size : '',
        population_est:f.pop != null ? Math.round(f.pop) : '', housing_units_est:f.hu != null ? Math.round(f.hu) : ''}, base)}; })
      .concat(e.surveys.filter(m => /LineString/.test(m.geom.type)).map(m => ({name:(m.ef || 'Tornado') + ' surveyed track', style:'survey', geom:m.geom,
        description:'Officially surveyed footprint (NWS Damage Assessment Toolkit).', data:Object.assign({footprint_class:'Officially surveyed footprint', rating:m.ef || '', date_utc:iso(m.t0)}, base)})))});
  if ((e.evacZones || []).length || (e.evacAlerts || []).length) folders.push({name:'Evacuations (official, not impact)', description:'Issued by local officials. Not damage areas.',
    features:(e.evacZones || []).map(m => ({name:`${EVAC_NAME[m.z.status]}: ${m.z.name}`, style:'evac', geom:m.geom, description:`${m.z.raw}. ${m.z.county}. ${m.z.info || ''}`,
      data:Object.assign({footprint_class:'Official evacuation zone (not impact)', status:EVAC_NAME[m.z.status], zone:m.z.name, zone_id:m.z.id, county:m.z.county, city:m.z.city,
        hazard:m.z.type, updated_utc:m.z.upd ? iso(m.z.upd) : '', source:m.z.src}, base)}))
      .concat((e.evacAlerts || []).filter(m => m.geom).map(m => ({name:m.a.event, style:'evac', geom:m.geom, description:`${m.a.sender}. ${m.a.headline}`,
        data:Object.assign({footprint_class:'Official evacuation zone (not impact)', product:m.a.event, issued_utc:iso(m.a.sent)}, base)})))});
  folders.push({name:'Official warning areas (not impact)', description:'Where hazards were expected. Not where damage occurred.',
    features:e.alerts.filter(m => m.geom).map(m => ({name:m.a.event, style:'warning', geom:m.geom, description:`Official warning polygon (not impact). ${m.a.sender}. Issued ${when(m.a.sent)}.`,
      data:Object.assign({footprint_class:'Official warning polygon (not impact)', product:m.a.event, issued_utc:iso(m.a.sent), expires_utc:iso(m.a.expires)}, base)}))});
  folders.push({name:'Forecast areas', features:e.fcst.map(m => ({name:'SPC Day ' + m.day + ' outlook (' + m.cat + ')', style:'forecast', geom:m.geom,
    description:'Forecast area (SPC categorical outlook). Not an impact area.', data:Object.assign({footprint_class:'Forecast area', outlook_day:m.day, category:m.cat}, base)}))});
  folders.push({name:'Public storm reports', features:e.reports.map(m => ({name:m.r.type + (m.r.mag != null ? ' ' + m.r.mag + ' ' + String(m.r.unit).toLowerCase() : ''),
    style:m.damage ? 'damage' : 'report', geom:{type:'Point', coordinates:[m.lon, m.lat]}, description:W.clip(m.r.remark || '', 400),
    data:Object.assign({report_type:m.r.type, magnitude:m.r.mag, unit:m.r.unit, describes_damage:m.damage ? 'yes' : 'no', evidence:evidenceOf(m.r), city:m.r.city, state:m.r.state, time_utc:iso(m.t1)}, base)}))});
  if (withCounties && CO.ready) folders.push({name:'Counties of concern', description:'Geographic intersection only, not verified damage.',
    features:[...e.counties.values()].map(x => ({name:`${x.c.name}, ${x.c.st} (${x.c.fips})`, style:'county', geom:x.c.geom,
      data:Object.assign({county_fips:x.c.fips, county:x.c.name, state:x.c.st, intersect_area_mi2:x.area != null ? Math.round(Math.min(x.area, x.c.area)*10)/10 : '', basis:x.basis, county_population:popOf(x.c.fips)}, base)}))});
  return folders;
}
function eventKml(e){
  return window.CATX.kml({name:`${e.demo ? 'DEMO ' : ''}${e.name} (${e.id})`, description:NOTICE, styles:KML_STYLES, folders:eventKmlFolders(e, true)});
}
function listKml(list){
  return window.CATX.kml({name:`CAT Assessment Wall events${C.demo ? ' (DEMO)' : ''}`, description:`${NOTICE} ${periodLabel(C.period)}. Filters: ${activeFilters().join(', ') || 'none'}.`,
    styles:KML_STYLES, folders:list.filter(e => e.family !== 'outlook' || list.length < 40).map(e => {
      const fs = eventKmlFolders(e, false);
      return {name:`${PNAME(e.pclass)}${e.score != null ? ' ' + e.score : ''} · ${e.name}`, features:fs.flatMap(F2 => F2.name === 'Public storm reports' && fs.length > 30 ? [] : F2.features)};
    })});
}

// ---------------------------------------------------------------- PDF event report
function pdfMapLayers(e){
  const L = [];
  const st = (window.US_STATES && window.US_STATES.features) || [];
  L.push({geoms:st.map(f => f.geometry), fill:'#ffffff', alpha:1, stroke:'#9aa7b4', width:.6});
  if (CO.ready){
    const co = [...e.counties.values()].map(x => x.c.geom);
    L.push({geoms:co, fill:'#f9c74f', alpha:.22, stroke:'#c99a1d', width:.35});
  }
  L.push({geoms:st.map(f => f.geometry), stroke:'#6b7785', width:.8});
  L.push({geoms:e.fcst.map(m => m.geom), stroke:'#d9a400', width:1, dash:[4, 3]});
  L.push({geoms:e.alerts.filter(m => m.geom).map(m => m.geom), fill:'#e03131', alpha:.1, stroke:'#c92a2a', width:.9, dash:[1.5, 2]});
  for (const f of e.footprints.filter(x => x.kind !== 'evac')) L.push({geoms:[f.geom], fill:f.color, alpha:.45, stroke:f.color, width:.8});
  for (const st of ['advisory', 'warning', 'shelter', 'order']){
    const gs = (e.evacZones || []).filter(m => m.z.status === st).map(m => m.geom).concat(st === 'order' ? (e.evacAlerts || []).filter(m => m.geom && m.peril === 'evac').map(m => m.geom) : []);
    if (gs.length) L.push({geoms:gs, fill:EVAC_COLOR[st], alpha:.22, stroke:EVAC_COLOR[st], width:1.4, dash:st === 'order' ? null : [3, 2]});
  }
  L.push({geoms:e.surveys.map(m => m.geom), stroke:'#5c3d1e', width:1.6});
  if (e.reports.length) L.push({points:e.reports.filter(m => !m.damage).map(m => [m.lon, m.lat]), color:REPORT_BLUE.general, stroke:'#0d1620', r:2.2});
  if (e.damageReports.length) L.push({points:e.damageReports.map(m => [m.lon, m.lat]), color:REPORT_BLUE.damage, stroke:'#ffffff', r:2.8});
  if (e.quake) L.push({points:[[e.quake.lon, e.quake.lat]], color:'#c92a2a', r:4});
  return L;
}
function eventPdf(e){
  const P = new window.CATX.Pdf({title:`CAT event report ${e.id}`, footer:`CAT Assessment Wall · ${e.id} · generated ${new Date().toLocaleString()} · Public information only. Not an insured-loss estimate or coverage determination.`});
  if (e.demo) P.para('DEMONSTRATION EVENT: simulated data for testing. Not live.', {size:12, bold:true, color:'#b3001b'});
  P.para('CAT Assessment Wall · National Catastrophe Intelligence', {size:9, color:'#5a6672', gap:0});
  P.h1(e.name);
  P.para(`${PNAME(e.pclass)}${e.score != null ? ' priority, ' + e.score + '/100' : ' (unscored)'} · ${e.status} · ${(STAGES[e.historical ? 6 : e.stage] || ['', ''])[0]} · Confidence: ${e.confidence}`, {size:11, bold:true, color:PCOLOR[e.pclass || 'na']});
  P.h2('Event overview');
  P.kv([['Reference', `${e.id} (Weather Wall reference, not an industry catastrophe number)`], ['Type', e.type], ['Perils', [...e.perils].map(p => DAMAGE[p] ? DAMAGE[p].label : p).join(', ')],
    ['Started', when(e.t0)], ['Last update', when(e.upd)], ['States', e.states.join(', ')], ['Counties of concern', String(e.counties.size)],
    ['Estimated impact area', e.impactArea != null ? fmtMi(e.impactArea) + ' mi² (estimated/surveyed footprints only)' : 'N/A (no estimated or surveyed footprint)'],
    ['Population in impact area', e.fpPop != null ? fmtN(e.fpPop) + ' (Census ACS, approximate)' : '—'], ['Report generated', new Date().toLocaleString()]]);
  const b = e.bbox, padX = Math.max(.35, (b[2] - b[0])*.25), padY = Math.max(.25, (b[3] - b[1])*.25);
  P.h2('Event map');
  P.map([b[0] - padX, b[1] - padY, b[2] + padX, b[3] + padY], pdfMapLayers(e), {height:290,
    caption:'Shaded yellow: counties of concern. Red dotted: official warning areas (not impact). Colored fills: estimated or surveyed footprints. Dashed: forecast areas. Light blue dots: storm reports with no damage described. Royal blue dots: reports describing damage. Boundaries: U.S. Census.'});
  P.h2('Priority classification');
  P.table([{h:'Factor', w:.3}, {h:'Weight', w:.12, right:true}, {h:'Score', w:.12, right:true}, {h:'Basis', w:.46}],
    [['sev', 'Physical severity'], ['pop', 'Population & density'], ['ext', 'Geographic extent'], ['dmg', 'Damage evidence'], ['esc', 'Escalation potential']]
      .map(([k, n]) => [n, C.weights[k] + '%', e.factors[k] == null ? 'missing' : String(Math.round(e.factors[k]*100)), e.why[k] || '']));
  if (e.overrides.length) P.para('Override applied: ' + e.overrides.join('; '), {size:9});
  P.para('Priority reflects public catastrophe monitoring, not predicted insured losses.', {size:9, color:'#5a6672'});
  if (e.escalated) P.para('Escalating: ' + escalationTexts(e).join('; '), {size:10, bold:true, color:'#c2410c'});
  P.h2('Severity measurements');
  const sv = Object.values(e.sev).filter(v => v && typeof v === 'object' && v.label);
  if (sv.length) P.table([{h:'Measurement', w:.38}, {h:'Value', w:.27}, {h:'Evidence', w:.35}], sv.map(v => [v.label, v.v == null ? 'Unavailable' : String(v.v) + (v.unit ? ' ' + v.unit : ''), v.ev || '']));
  else P.para('None available yet.');
  P.h2('Potential damage characteristics');
  for (const p of e.damageChars) P.bullet(`${DAMAGE[p].label}: potential ${dmgText(p)}.`);
  const ops = [...new Set(e.damageChars.flatMap(p => DAMAGE[p].ops))];
  if (ops.length) P.para('Possible operational impact: ' + ops.join(', ').toLowerCase() + '.', {size:9});
  P.para('Typical damage for these perils. Not verified damage unless a public report below describes it.', {size:9, color:'#5a6672'});
  P.h2('Recommended action');
  for (const r of recommend(e)) P.bullet(r);
  P.para('Public monitoring guidance only. Does not determine coverage, insured losses or claim eligibility.', {size:9, color:'#5a6672'});
  P.h2(`Counties of concern (${e.counties.size})`);
  const cos = [...e.counties.values()].sort((a, b2) => (b2.area || 0) - (a.area || 0) || a.c.name.localeCompare(b2.c.name));
  if (cos.length) P.table([{h:'County', w:.28}, {h:'State', w:.08}, {h:'FIPS', w:.1}, {h:'Area mi²', w:.13, right:true}, {h:'% of county', w:.13, right:true}, {h:'Population', w:.14, right:true}, {h:'Basis', w:.14}],
    cos.slice(0, 150).map(x => [x.c.name, x.c.st, x.c.fips, x.area != null ? fmtN(Math.min(x.area, x.c.area)) : '—', x.area != null ? Math.max(1, Math.round(Math.min(100, x.area/x.c.area*100))) + '%' : '—',
      popOf(x.c.fips) != null ? fmtN(popOf(x.c.fips)) : '—', x.basis]));
  if (cos.length > 150) P.para(`Showing 150 of ${cos.length} counties. The CSV export lists all of them.`, {size:9});
  P.h2(`Public damage reports (${e.damageReports.length} of ${e.reports.length} storm reports)`);
  const reps = e.damageReports.slice().sort((a, b2) => b2.t1 - a.t1).slice(0, 40);
  if (reps.length) for (const m of reps) P.bullet(`${m.r.type}${m.r.mag != null ? ' ' + m.r.mag + ' ' + String(m.r.unit).toLowerCase() : ''} · ${m.r.city}${m.r.state ? ', ' + m.r.state : ''} · ${when(m.t1)} · ${evidenceOf(m.r)}${m.r.remark ? ': ' + W.clip(m.r.remark, 220) : ''}`, {size:9});
  else P.para('No public reports describing damage are linked to this event.', {size:10});
  if (e.surveys.length){ P.h2('Official damage surveys'); for (const m of e.surveys){ const p = m.f.properties || {}; P.bullet(`${m.ef || p.efscale || 'Damage'} · ${p.length ? (+p.length).toFixed(1) + ' mi long' : ''}${p.width ? ' · ' + Math.round(p.width) + ' yd wide' : ''} · ${when(m.t0)}`, {size:9}); } }
  P.h2('Data sources');
  const srcs = [...new Set(e.members.concat(e.related).map(m => SRC_NAME[m.src]).filter(Boolean))];
  P.para(srcs.join(' · ') + '. Population and housing: U.S. Census Bureau ACS 2019–2023 5-year. County boundaries: U.S. Census (us-atlas).', {size:9});
  const ts = SOURCES.filter(([kk]) => W.SRC[kk] && W.SRC[kk].lastSuccess).map(([kk, n]) => `${n}: ${when(W.SRC[kk].lastSuccess)}`);
  if (ts.length) P.para('Last successful refresh: ' + ts.join(' · '), {size:8, color:'#5a6672'});
  P.h2('Limitations');
  for (const x of eventLimits(e)) P.bullet(x, {size:9});
  P.bullet(NOTICE, {size:9});
  return P.output();
}

// ---------------------------------------------------------------- daily CAT intelligence briefing (deterministic templates)
function outlookStates(geom){
  if (!CO.ready || !geom) return [];
  const st = new Map();
  for (const [x, y, a] of sampleGeom(geom, 0.25)){ const c = countyAt(x, y); if (c) st.set(c.st, (st.get(c.st) || 0) + a); }
  return [...st.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function spcThreat(day){
  const j = W.spc[day]; if (!j || j.failed) return {day, txt:`SPC Day ${day} outlook unavailable.`, cat:null};
  const order = ['TSTM', 'MRGL', 'SLGT', 'ENH', 'MDT', 'HIGH'], name = {MRGL:'Marginal', SLGT:'Slight', ENH:'Enhanced', MDT:'Moderate', HIGH:'High'};
  const fs = (j.features || []).filter(f => f.geometry && order.indexOf(f.properties && f.properties.LABEL) >= 1);
  if (!fs.length) return {day, txt:`SPC Day ${day}: no severe-weather risk areas (thunderstorms only or none).`, cat:null};
  const top = fs.reduce((a, f) => order.indexOf(f.properties.LABEL) > order.indexOf(a.properties.LABEL) ? f : a);
  const sts = outlookStates(top.geometry), slg = fs.filter(f => order.indexOf(f.properties.LABEL) >= 2);
  const slgSt = [...new Set(slg.flatMap(f => outlookStates(f.geometry)))];
  return {day, cat:top.properties.LABEL, txt:`SPC Day ${day}: highest risk ${name[top.properties.LABEL]}${sts.length ? ' over ' + sts.slice(0, 6).join(', ') : ''}.` +
    (slgSt.length && top.properties.LABEL !== 'MRGL' ? ` Slight risk or higher across ${slgSt.slice(0, 12).join(', ')}${slgSt.length > 12 ? ' and others' : ''}.` : '')};
}
function buildBriefing(){
  const now = Date.now(), evs = EVENTS.filter(e => e.family !== 'outlook'), Hh = hist();
  const cnt = k => evs.filter(e => e.pclass === k).length;
  const top = evs.filter(e => e.score != null).sort(sorters.priority);
  const M = metrics(EVENTS), per = periodLabel(C.period).toLowerCase();
  const lsrOK = (W.dmg.ok && W.dmg.ok.lsr) || C.demo;
  const S = [];
  // executive summary
  const ex = [`As of ${new Date(now).toLocaleString([], {weekday:'long', month:'long', day:'numeric', hour:'numeric', minute:'2-digit'})}, CAT Assessment Wall is tracking ` +
    `${evs.length} event${evs.length === 1 ? '' : 's'} in the ${per}: ${cnt('crit')} Critical, ${cnt('high')} High, ${cnt('elev')} Elevated and ${cnt('mon')} Monitor.`];
  if (top[0]) ex.push(`The highest-priority event is ${top[0].name} (${PNAME(top[0].pclass)} ${top[0].score}${top[0].escalated ? ', escalating' : ''}).`);
  ex.push(`${M.counties != null ? M.counties + ' counties of concern' : 'Counties of concern unavailable'}; ${lsrOK ? (M.damage || 0) + ' public damage report' + (M.damage === 1 ? '' : 's') : 'damage reports unavailable (storm report feed down)'}; ` +
    `estimated impact area ${M.impact != null ? fmtN(M.impact) + ' mi²' : 'N/A'}.`);
  const d1 = spcThreat(1); if (d1.cat) ex.push(d1.txt);
  const ch = computeChanges(); if (ch && ch.items.length) ex.push(`${ch.events} event${ch.events === 1 ? ' has' : 's have'} new developments since the last review (${when(ch.since)}).`);
  S.push({h:'Executive summary', p:ex});
  // overnight / previous 24 hours (current events and events recorded on this device)
  const live = new Map(evs.filter(e => e.recId).map(e => [e.recId, e]));
  const over = Object.values(Hh.ev).filter(r => r.last >= now - 24*3600000 && RANK(r.peak.c) >= 1 && !(C.demo && !r.id.startsWith('DEMO')))
    .sort((a, b) => RANK(b.peak.c) - RANK(a.peak.c) || (b.peak.s ?? -1) - (a.peak.s ?? -1)).slice(0, 15);
  S.push({h:'Overnight events (previous 24 hours)', b:over.length ? over.map(r => { const e = live.get(r.id);
    return `${r.name}: peak ${PNAME(r.peak.c)}${r.peak.s != null ? ' ' + r.peak.s : ''}. ${r.type}${r.states && r.states.length ? ' · ' + r.states.slice(0, 6).join(', ') : ''}${r.sevTxt ? ' · ' + r.sevTxt.split('; ').slice(0, 2).join('; ') : ''}. Now ${e ? e.status.toLowerCase() + (e.pclass ? ', ' + PNAME(e.pclass) + (e.score != null ? ' ' + e.score : '') : '') : 'no longer listed'}.`; })
    : ['No Elevated, High or Critical events recorded on this device in the previous 24 hours.'],
    note:`Based on events recorded on this device since ${when(Hh.since)}.`});
  // events requiring attention
  const att = top.filter(e => e.pclass === 'crit' || e.pclass === 'high');
  S.push({h:'Events requiring attention (Critical and High)', b:att.length ? att.slice(0, 12).map(e => `${e.name}: ${PNAME(e.pclass)} ${e.score}${e.escalated ? ' (escalating: ' + escalationText(e, e.escWhy[0]) + ')' : ''}. ${e.type}. ${sevLine(e) || 'Severity measurements pending'}. ` +
    `${e.counties.size} count${e.counties.size === 1 ? 'y' : 'ies'} of concern${e.impactArea != null ? ', ' + fmtMi(e.impactArea) + ' mi² footprint' : ''}. ` +
    `${(t => t ? t + ' ' : '')(powerText(e, e.pclass === 'crit'))}${recommend(e)[0]}`) : ['No Critical or High priority events at this time.']});
  // potential damage
  const pd = new Map();
  for (const e of top.filter(e => RANK(e.pclass) >= 1)) for (const p of e.damageChars) (pd.get(p) || pd.set(p, []).get(p)).push(e);
  S.push({h:'Potential damage', b:pd.size ? [...pd.entries()].sort((a, b) => b[1].length - a[1].length).map(([p, list]) =>
    `${DAMAGE[p].label} (${list.length} event${list.length > 1 ? 's' : ''}: ${list.slice(0, 3).map(e => e.region).join(', ')}${list.length > 3 ? '…' : ''}): potential ${dmgText(p)}.`)
    : ['No Elevated or higher events, so no damage characteristics to summarize.'], note:'Typical damage for these perils, not verified damage.'});
  // geographic concerns
  const sig = top.filter(e => RANK(e.pclass) >= 1), stc = new Map(), coSet = new Map(), metros = new Set();
  for (const e of sig){ for (const s2 of e.states) stc.set(s2, (stc.get(s2) || 0) + 1); for (const x of e.counties.values()) coSet.set(x.c.fips, x.c); }
  if (CO.ready) for (const [n, lat, lon] of W.CITIES){ const c = countyAt(lon, lat); if (c && coSet.has(c.fips)) metros.add(n); }
  const bigCo = [...coSet.values()].filter(c => popOf(c.fips) != null).sort((a, b) => popOf(b.fips) - popOf(a.fips)).slice(0, 12);
  S.push({h:'Geographic concerns', b:sig.length ? [
    `States: ${[...stc.entries()].sort((a, b) => b[1] - a[1]).map(([s2, n]) => s2 + (n > 1 ? ' (' + n + ')' : '')).join(', ') || '—'}.`,
    `Counties of concern in Elevated or higher events: ${coSet.size}. Most populous: ${bigCo.map(c => `${c.name} ${c.st} (${fmtN(popOf(c.fips))})`).join(', ') || '—'}.`,
    `Metropolitan areas within counties of concern: ${[...metros].join(', ') || 'none of the tracked major cities'}.`]
    .concat(evs.filter(e => e.evacOrders).length ? [`Evacuation orders in effect: ${evs.filter(e => e.evacOrders).map(e => `${e.name} (${e.evacOrders})`).join('; ')}.`] : []) : ['No Elevated or higher events.'],
    note:'Geographic intersection only. It does not mean property was damaged.'});
  // Match the forecast cards, rather than repeating the current-event list.
  S.push(threatOutlookSection(threatShortlist(now),now));
  // recommended actions
  const ra = [];
  for (const e of att.slice(0, 8)) ra.push(`${e.name}: ${recommend(e).slice(0, 2).join(' ')}`);
  if (ch && ch.items.length) ra.push(`Review What's Changed (${ch.events} event${ch.events === 1 ? '' : 's'} with new developments).`);
  if (d1.cat && ['ENH', 'MDT', 'HIGH'].includes(d1.cat)) ra.push('Review the developing severe-storm threat in the SPC Day 1 risk area.');
  if (!ra.length) ra.push('Continue monitoring.');
  S.push({h:'Recommended actions', b:ra, note:'Neutral monitoring guidance only. Does not determine coverage, insured losses or claim eligibility.'});
  const src = SOURCES.map(([k, n, , m, dm]) => [n, srcStatus(k, m, dm)]).filter(x => x[1] !== 'Pending' && x[1] !== 'Current');
  return {title:'Daily CAT Intelligence Briefing', when:now, demo:C.demo, period:per, sections:S,
    limits:[NOTICE, 'CAT alerts and this briefing supplement, and do not replace, official emergency warnings.',
      src.length ? 'Data sources not current at generation time: ' + src.map(x => `${x[0]} (${x[1]})`).join('; ') + '.' : 'All monitored data sources were current at generation time.']};
}
// 3.1: intelligence briefing for one event (deterministic templates from the event, its history and current feeds)
function buildEventBriefing(e){
  const now = Date.now(), S = e.sev, r = e.rec;
  const sevTxt = Object.values(S).filter(v => v && typeof v === 'object' && v.label && v.v != null).map(v => `${v.label}: ${v.v}${v.unit ? ' ' + v.unit : ''}${v.ev ? ' (' + v.ev + ')' : ''}`);
  const st = STAGES[e.historical ? 6 : e.stage];
  const sum = [`${e.name} is a ${PNAME(e.pclass).toLowerCase()}-priority ${e.type.toLowerCase()} event${e.score != null ? ` (score ${e.score}/100)` : ''}, ${e.status.toLowerCase()}, ` +
    `in ${e.states.join(', ') || e.region}. Lifecycle: ${st[0].toLowerCase()}. Confidence: ${e.confidence.toLowerCase()}.`,
    `It began ${when(e.t0)} and was last updated ${when(e.upd)} (${ago(e.upd)}). ${e.counties.size} count${e.counties.size === 1 ? 'y is' : 'ies are'} of concern` +
    `${e.impactArea != null ? `, with an estimated impact area of ${fmtMi(e.impactArea)} mi²` : ''}${e.fpPop != null ? ` covering about ${fmtN(e.fpPop)} people` : ''}.`];
  if (e.escalated) sum.push(`Escalating: ${escalationTexts(e).join('; ')}.`);
  if (e.evacOrders) sum.push(`Evacuation orders are in effect (${e.evacOrders}).`);
  const pw = powerText(e, e.pclass === 'crit');
  if (pw) sum.push(pw);
  if (r && r.peak && r.peak.s != null && r.peak.s > (e.score || 0)) sum.push(`Peak priority so far: ${PNAME(r.peak.c)} ${r.peak.s} (${when(r.peak.t)}).`);
  // timeline
  const T = [];
  const firstOf = (arr, f) => arr.slice().sort((a, b) => f(a) - f(b))[0];
  for (const t of [...new Set(e.alerts.map(m => m.a.event))]){ const m = firstOf(e.alerts.filter(x => x.a.event === t), x => x.a.sent); T.push([m.a.sent, `First ${t} issued (${m.a.sender})${e.alerts.filter(x => x.a.event === t).length > 1 ? `; ${e.alerts.filter(x => x.a.event === t).length} in total` : ''}`]); }
  if (e.reports.length){ const m = firstOf(e.reports, x => x.t1); T.push([m.t1, `First public storm report: ${m.r.type}${m.r.mag != null ? ' ' + m.r.mag + ' ' + String(m.r.unit).toLowerCase() : ''}, ${m.r.city} ${m.r.state || ''}`]); }
  if (e.damageReports.length){ const m = firstOf(e.damageReports, x => x.t1); T.push([m.t1, `First report describing damage: ${m.r.type}, ${m.r.city} ${m.r.state || ''}`]); }
  const big = e.reports.filter(m => m.r.mag != null).sort((a, b) => b.r.mag - a.r.mag)[0];
  if (big && e.reports.length > 1) T.push([big.t1, `Largest measured report: ${big.r.type} ${big.r.mag} ${String(big.r.unit).toLowerCase()}, ${big.r.city} ${big.r.state || ''}`]);
  for (const m of e.surveys) T.push([m.t0, `NWS damage survey: ${m.ef || 'damage path'}`]);
  if (e.mesh && e.mesh.length) T.push([e.mesh[0].t1, `Radar-estimated hail swath (MESH) up to ${S.mesh ? S.mesh.v + '″' : '—'}`]);
  if (e.quake) T.push([e.quake.time, `M${e.quake.mag.toFixed(1)} earthquake: ${e.quake.place || ''}`]);
  for (const m of e.fires || []) if (m.fire.discovered) T.push([m.fire.discovered, `${m.fire.name} discovered`]);
  for (const m of e.evacAlerts || []) T.push([m.a.sent, `${m.a.event} issued (${m.a.sender})`]);
  const zl = (e.evacZones || []).filter(m => !m.stale), zt = zl.slice().sort((a, b) => a.t0 - b.t0)[0];
  if (zt) T.push([zt.t0, `Evacuation zones first seen by CAT Assessment Wall (${zl.length} zone${zl.length > 1 ? 's' : ''}, ${zl.filter(m => m.z.status === 'order').length} order${zl.filter(m => m.z.status === 'order').length === 1 ? '' : 's'})`]);
  if (r){ T.push([r.first, 'First recorded by CAT Assessment Wall on this device']); if (r.esc) T.push([r.esc.t, 'Escalation detected: ' + r.esc.why.join('; ')]);
    if (r.peak && r.peak.s != null) T.push([r.peak.t, `Peak priority ${PNAME(r.peak.c)} ${r.peak.s}`]); }
  T.sort((a, b) => a[0] - b[0]);
  // geography
  const cos = [...e.counties.values()];
  const topCo = cos.filter(x => popOf(x.c.fips) != null).sort((a, b) => popOf(b.c.fips) - popOf(a.c.fips)).slice(0, 10);
  const cities = citiesIn(e);
  const geo = [`States: ${e.states.join(', ') || '—'}.`, `Counties of concern (${cos.length}): ${topCo.map(x => `${x.c.name} ${x.c.st} (${fmtN(popOf(x.c.fips))})`).join(', ') || '—'}${cos.length > topCo.length ? ', and others' : ''}.`,
    cities.length ? `Cities and communities: ${cities.slice(0, 15).join(', ')}${cities.length > 15 ? ` and ${cities.length - 15} more` : ''}.` : null,
    e.fpPop != null ? `About ${fmtN(e.fpPop)} people${e.fpHu != null ? ` and ${fmtN(e.fpHu)} housing units` : ''} are inside the estimated footprint (Census ACS, approximate).` : null,
    e.population != null ? `About ${fmtN(e.population)} people live in the event area (all counties of concern, scaled).` : null].filter(Boolean);
  // outlook
  const out = [];
  const act = e.alerts.filter(m => m.active);
  if (act.length) out.push(`${act.length} warning${act.length > 1 ? 's' : ''} or watch${act.length > 1 ? 'es' : ''} still in effect; latest expiry ${when(Math.max(...act.map(m => m.a.expires)))}.`);
  else if (e.alerts.length) out.push('All warnings for this event have expired.');
  for (const d of [1, 2]){ const j = W.spc[d]; if (!j || j.failed) continue;
    const c = [(e.bbox[0] + e.bbox[2])/2, (e.bbox[1] + e.bbox[3])/2], order = ['TSTM', 'MRGL', 'SLGT', 'ENH', 'MDT', 'HIGH'];
    const hit = (j.features || []).filter(f => f.geometry && order.indexOf(f.properties && f.properties.LABEL) >= 1 && inGeom(c, f.geometry)).sort((a, b) => order.indexOf(b.properties.LABEL) - order.indexOf(a.properties.LABEL))[0];
    if (hit) out.push(`SPC Day ${d}: ${({MRGL:'Marginal', SLGT:'Slight', ENH:'Enhanced', MDT:'Moderate', HIGH:'High'})[hit.properties.LABEL]} severe-storm risk over the event area.`); }
  if (e.storm) out.push(`${e.storm.kind} ${e.storm.name}: follow each NHC advisory; the forecast cone is shown on the map.`);
  if (e.rivfc && e.rivfc.length) out.push(`River flooding is forecast at ${e.rivfc.length} gauge${e.rivfc.length > 1 ? 's' : ''} in the area.`);
  if (S.contained) out.push(`Fire containment: ${S.contained.v}%.`);
  if (e.quake) out.push('Aftershocks are possible; check the USGS event page for the aftershock forecast.');
  if (!out.length) out.push('No active warnings or forecast threats are linked to this event.');
  const dm = e.damageReports.slice().sort((a, b) => b.t1 - a.t1).slice(0, 10).map(m => `${m.r.type}${m.r.mag != null ? ' ' + m.r.mag + ' ' + String(m.r.unit).toLowerCase() : ''} · ${m.r.city}${m.r.state ? ', ' + m.r.state : ''} · ${when(m.t1)}${m.r.remark ? ': ' + W.clip(m.r.remark, 160) : ''}`);
  const ops = [...new Set(e.damageChars.flatMap(p => DAMAGE[p].ops))];
  const Sx = [
    {h:'Situation summary', p:sum},
    {h:'Timeline', b:T.slice(-18).map(([t, x]) => `${when(t)}: ${x}`), note:'Times are when each public product was issued or reported.'},
    {h:'Severity and evidence', b:sevTxt.length ? sevTxt : ['No severity measurements available yet.']},
    {h:'Geographic impact', b:geo, note:'Geographic intersection only. It does not mean property was damaged.'}];
  if (pw){ const p = powerFor(e);
    Sx.push({h:'Power outages', b:[pw].concat(p.ok && p.total > 0 ? p.outs.slice(0, 10).map(x => `${x.c.name} ${x.c.st}: ${fmtN(x.o.out)} customers out` +
      (x.o.served ? ` of ${fmtN(x.o.served)} served by the reporting utilit${(x.o.utils || []).length > 1 ? 'ies' : 'y'}` : '')) : [],
      p.ok && p.covNames.length ? [`Utilities sharing outage data for these counties: ${p.covNames.slice(0, 8).map(titleCase).join(', ')}${p.covNames.length > 8 ? ` and ${p.covNames.length - 8} more` : ''}.`] : []),
      note:P2.power?.backup ? 'Power Out Map (https://poweroutmap.com/). Unlisted counties have unknown status.' : 'Utility-reported counts through ODIN (Oak Ridge National Laboratory). Only some utilities share data; counties they do not serve have no outage data.'}); }
  if ((e.evacZones || []).length || (e.evacAlerts || []).length) Sx.push({h:'Evacuations', b:[S.evac ? S.evac.v.charAt(0).toUpperCase() + S.evac.v.slice(1) + '.' : '',
    e.evacPop != null ? `About ${fmtN(e.evacPop)} people live in the evacuation zones (Census ACS, approximate).` : '']
    .concat((e.evacZones || []).filter(m => m.z.status === 'order').slice(0, 10).map(m => `Order: ${m.z.name}${m.z.city ? ', ' + m.z.city : ''} (${m.z.county})`),
      (e.evacAlerts || []).map(m => `${m.a.event}: ${W.clip(m.a.headline || m.a.area, 160)}`)).filter(Boolean),
    note:'Issued by local officials. Confirm with the local authority.'});
  Sx.push({h:'Potential damage and operational impact', b:e.damageChars.map(p => `${DAMAGE[p].label}: potential ${dmgText(p)}.`).concat(ops.length ? [`Possible operational impact: ${ops.join(', ').toLowerCase()}.`] : [])
    .concat(e.damageChars.length ? [] : ['No physical damage characteristics for this event type.']), note:'Typical damage for these perils, not verified damage.'},
    {h:`Damage evidence (${e.damageReports.length} of ${e.reports.length} public reports)`, b:dm.length ? dm : ['No public reports describing damage are linked to this event.']},
    {h:'Outlook', b:out},
    {h:'Recommended actions', b:recommend(e), note:'Neutral monitoring guidance only. Does not determine coverage, insured losses or claim eligibility.'});
  return {title:`Event Intelligence Briefing: ${e.name}`, when:now, demo:!!e.demo, period:`event ${e.id}`, event:e, sections:Sx, limits:eventLimits(e).concat([NOTICE])};
}
function openEventBriefing(e){ openBriefing(buildEventBriefing(e)); }
function briefingHtml(B){
  const list = a => `<ul class="k-list2">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return `<div class="k-brief">${B.demo ? '<div class="k-demo">DEMONSTRATION DATA — not live</div>' : ''}
    <p class="k-note">Generated ${esc(new Date(B.when).toLocaleString())} · ${B.event ? 'event ' + esc(B.event.id) : 'monitoring period: ' + esc(B.period)} · built from structured public data (no AI)</p>
    ${B.sections.map(s2 => `<h3>${esc(s2.h)}</h3>${s2.p ? s2.p.map(x => `<p>${esc(x)}</p>`).join('') : ''}${s2.b ? list(s2.b) : ''}
      ${s2.sub ? s2.sub.map(([h, a]) => `<p><b>${esc(h)}</b></p>${list(a)}`).join('') : ''}${s2.note ? `<p class="k-note">${esc(s2.note)}</p>` : ''}`).join('')}
    <h3>Limitations</h3>${list(B.limits)}</div>`;
}
function briefingText(B){
  const L = [`${B.title.toUpperCase()}${B.demo ? ' (DEMONSTRATION DATA)' : ''}`, `Generated ${new Date(B.when).toLocaleString()} · ${B.period}`, ''];
  for (const s2 of B.sections){
    L.push(s2.h.toUpperCase());
    (s2.p || []).forEach(x => L.push(x)); (s2.b || []).forEach(x => L.push('- ' + x));
    (s2.sub || []).forEach(([h, a]) => { L.push(h + ':'); a.forEach(x => L.push('  - ' + x)); });
    if (s2.note) L.push('(' + s2.note + ')');
    L.push('');
  }
  L.push('LIMITATIONS'); B.limits.forEach(x => L.push('- ' + x));
  return L.join('\n');
}
function briefingPdf(B,image){
  const P = new window.CATX.Pdf({title:B.title, footer:`CAT Assessment Wall · ${B.event ? 'Event briefing ' + B.event.id : 'Daily briefing'} · ${new Date(B.when).toLocaleString()} · Public information only.`});
  if (B.demo) P.para('DEMONSTRATION DATA: simulated events for testing. Not live.', {size:12, bold:true, color:'#b3001b'});
  P.para('CAT Assessment Wall · National Catastrophe Intelligence', {size:9, color:'#5a6672', gap:0});
  P.h1(B.title);
  P.para(`Generated ${new Date(B.when).toLocaleString()} · ${B.event ? 'event ' + B.event.id : 'monitoring period: ' + B.period}`, {size:10, color:'#3a4654'});
  if (B.event){
    const e = B.event, b = e.bbox, px = Math.max(.35, (b[2] - b[0])*.25), py = Math.max(.25, (b[3] - b[1])*.25);
    P.map([b[0] - px, b[1] - py, b[2] + px, b[3] + py], pdfMapLayers(e), {height:270,
      caption:'Yellow: counties of concern. Red dotted: warning areas (not impact). Fills: estimated or surveyed footprints. Rose/yellow outlines: evacuation zones. Light blue dots: storm reports with no damage described. Royal blue dots: reports describing damage.'});
  } else {
    if (!image) throw Error('Lower 48 map capture required.');
    P.jpeg(image,{caption:'Lower 48 CAT Assessment Wall · Natural Earth · Mapzen / AWS · OpenFreeMap · OpenMapTiles · OpenStreetMap contributors · NOAA / NWS · IEM · USGS'});
  }
  for (const s2 of B.sections){
    P.h2(s2.h);
    (s2.p || []).forEach(x => P.para(x));
    (s2.b || []).forEach(x => P.bullet(x));
    (s2.sub || []).forEach(([h, a]) => { P.para(h, {bold:true, gap:1}); a.forEach(x => P.bullet(x)); });
    if (s2.note) P.para(s2.note, {size:8.5, color:'#5a6672'});
  }
  P.h2('Limitations'); B.limits.forEach(x => P.bullet(x, {size:9}));
  return P.output();
}
// Capture the live MapLibre frame, including the CAT layers and basemap labels.
// Optional email region and legend callback; the no-argument PDF capture remains national.
async function nationalImage({bounds=null,onLegend=null}={}){
  const extent=bounds || [AREAS.us[0][0],AREAS.us[0][1],AREAS.us[1][0],AREAS.us[1][1]];
  if(extent.length!==4 || !extent.every(Number.isFinite) || extent[0]>=extent[2] || extent[1]>=extent[3])
    throw Error('Briefing map region is unavailable. Reopen the briefing.');
  const m=W.map;
  if(!m || !CAT.active || !m.getLayer('cat-rep-dot')) throw Error('Wait for the CAT map to load and try again.');
  const captureVersion = viewVersion;
  const camera={center:m.getCenter(),zoom:m.getZoom(),bearing:m.getBearing(),pitch:m.getPitch(),padding:m.getPadding()};
  const hidden=(bounds?['pin-dot','pin-label']:['pin-dot','pin-label','cat-focus-line','cat-focus-pt']).filter(id=>m.getLayer(id))
    .map(id=>[id,m.getLayoutProperty(id,'visibility') || 'visible']);
  try {
    for(const [id] of hidden)m.setLayoutProperty(id,'visibility','none');
    m.fitBounds([[extent[0],extent[1]],[extent[2],extent[3]]],{duration:0,padding:24,bearing:0,pitch:0,retainPadding:false,...(bounds?{maxZoom:7}:{})});
    return await new Promise((resolve,reject)=>{
      let done=false;
      function finish(error,value){
        if(done)return;
        done=true;
        clearTimeout(timer);
        m.off('idle',ready);
        m.off('render',capture);
        if(error)reject(error);else resolve(value);
      }
      function capture(){
        try{
          if(!CAT.active || (onLegend && captureVersion!==viewVersion) || hidden.some(([id])=>m.getLayoutProperty(id,'visibility')!=='none'))
            throw Error('Map changed. Reopen the briefing.');
          const src=m.getCanvas(), scale=src.width/src.clientWidth;
          const nw=m.project([extent[0],extent[3]]),se=m.project([extent[2],extent[1]]);
          if(nw.x<0 || nw.y<0 || se.x>src.clientWidth || se.y>src.clientHeight)
            throw Error(bounds?'Regional extent is not visible. Reopen the briefing and try again.':'Select Lower 48 and try again.');
          const w=Math.min(src.width,Math.round((se.x-nw.x+46)*scale));
          const h=Math.min(src.height,Math.round((se.y-nw.y+46)*scale));
          const canvas=document.createElement('canvas');
          canvas.width=Math.min(w,1800);canvas.height=Math.round(h*canvas.width/w);
          canvas.getContext('2d').drawImage(src,Math.max(0,nw.x-23)*scale,Math.max(0,nw.y-23)*scale,w,h,0,0,canvas.width,canvas.height);
          if(onLegend){
            updateKeyFromView([[Math.max(0,nw.x-23),Math.max(0,nw.y-23)],[Math.min(src.clientWidth,se.x+23),Math.min(src.clientHeight,se.y+23)]]);
            onLegend(briefingLegendHtml(!!bounds));
          }
          finish(null,canvas.toDataURL('image/jpeg',.94).split(',')[1]);
        }catch(err){finish(err)}
      }
      function ready(){m.once('render',capture);m.triggerRepaint()}
      const timer=setTimeout(()=>finish(Error('Map still loading. Try again when it is ready.')),20000);
      m.once('idle',ready);
      m.triggerRepaint();
    });
  } finally {
    for(const [id,v] of hidden)if(m.getLayer(id))m.setLayoutProperty(id,'visibility',v);
    if (CAT.active && captureVersion === viewVersion) m.jumpTo(camera);
  }
}
// Email clients do not load the wall stylesheet: put the current map key's swatches inline.
function briefingLegendHtml(regional){
  const key=$('#kLegend');
  const rows=key ? [...key.querySelectorAll('.row')].map(row=>{
    const copy=row.cloneNode(true);
    copy.style.cssText='margin:3px 0;line-height:1.5';
    const source=[...row.querySelectorAll('span')], target=[...copy.querySelectorAll('span')];
    source.forEach((el,i)=>{
      const t=target[i], c=getComputedStyle(el);
      if(el.classList.contains('it')) t.style.cssText='display:inline-block;margin-right:12px;white-space:normal';
      else if(el.matches('.lg-sw,.lg-ln,.lg-dot,.lg-road,.lg-ramp,.lg-ramp span')){
        for(const name of ['background','border','border-radius','outline','color','width','height','min-width','padding','font-weight','font-size','text-align','line-height'])
          t.style.setProperty(name,c.getPropertyValue(name));
        t.style.display='inline-block'; t.style.verticalAlign='middle'; t.style.marginRight=el.closest('.lg-ramp')?'0':'4px';
        if(el.matches('.lg-sw,.lg-dot,.lg-ln')&&!t.textContent) t.innerHTML='&nbsp;';
        if(el.matches('.lg-ln')){t.style.height='0';t.style.lineHeight='0';t.style.fontSize='0';}
      }
    });
    return copy.outerHTML;
  }).join('') : '';
  const outline=regional?'<div style="margin:3px 0"><span style="display:inline-block;width:18px;border-top:3px solid #22d3ee;vertical-align:middle;margin-right:5px"></span>Selected forecast footprint (where shown)</div>':'';
  return '<div style="background:#101820;color:#e7edf3;padding:10px;font:12px/1.5 Arial,sans-serif"><strong>Map key</strong>'+outline+(rows||'<div>No CAT layers in this view.</div>')+'</div>';
}
async function briefingDraft(B,fname){
  let legend='';
  const regional=!!B.emailRegion;
  if(regional&&!B.emailBounds) throw Error('Regional briefing map is unavailable. Reopen the briefing.');
  const image=await nationalImage({bounds:regional?B.emailBounds:null,onLegend:html=>{legend=html}});
  // Keep the existing PDF attachment map and standalone PDF exports unchanged.
  const pdfImage=regional?await nationalImage():image;
  const mapLabel=regional?B.emailRegion+' CAT Assessment Wall':'Lower 48 CAT Assessment Wall';
  const outlook=B.sections.find(s=>s.h==='Developing threats');
  const body=[(B.demo?'DEMO — ':'')+B.title+' · '+new Date(B.when).toLocaleString(),
    ...outlook.sub.map(([label,lines])=>label+'\r\n'+lines.join('\r\n')),
    outlook.note,B.limits.at(-1)].join('\r\n\r\n');
  const boundary='cat-'+B.when;
  function base64(bytes){
    let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
  }
  const alt=boundary+'-alt',related=boundary+'-related',cid=(regional?'regional-':'lower48-')+B.when+'@nicolaro.com';
  const html=`<!doctype html><html><body style="font:15px/1.5 Arial,sans-serif;color:#19344b">
    <div style="max-width:720px"><h2 style="margin-bottom:4px">${B.demo?'DEMO — ':''}${esc(B.title)}</h2>
    <p style="margin-top:0">${esc(new Date(B.when).toLocaleString())}</p>
    <h2>Developing threats</h2>
    ${outlook.sub.map(([label,lines])=>`<p style="font-size:17px;color:#075981;margin:18px 0 4px"><strong>${esc(label)}</strong></p>${lines.map(line=>`<p style="margin:4px 0">${esc(line)}</p>`).join('')}`).join('')}
    <p style="font-size:13px">${esc(outlook.note||'')}</p><p style="font-size:13px">${esc(B.limits.at(-1)||'')}</p>
    <img width="720" style="display:block;width:100%;max-width:720px;height:auto" src="cid:${cid}" alt="${esc(mapLabel)}">
    ${legend}
    <div style="font-size:11px;color:#536576">Natural Earth · Mapzen / AWS · © OpenFreeMap © OpenMapTiles © OpenStreetMap contributors · NOAA / NWS · IEM · USGS</div>
    </div></body></html>`;
  const encode=text=>base64(new TextEncoder().encode(text));
  const part=(sep,type,data,disposition,id)=>['--'+sep,'Content-Type: '+type,
    ...(id?['Content-ID: <'+id+'>']:[]),'Content-Disposition: '+disposition,
    'Content-Transfer-Encoding: base64','',data.match(/.{1,76}/g).join('\r\n')].join('\r\n');
  const eml=['X-Unsent: 1','Subject: '+(B.demo?'[DEMO] ':'')+B.title+' - '+new Date(B.when).toLocaleDateString('en-US'),
    'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+boundary+'"','',
    '--'+boundary,'Content-Type: multipart/alternative; boundary="'+alt+'"','',
    part(alt,'text/plain; charset=UTF-8',encode(body),'inline'),
    '--'+alt,'Content-Type: multipart/related; type="text/html"; boundary="'+related+'"','',
    part(related,'text/html; charset=UTF-8',encode(html),'inline'),
    part(related,'image/jpeg',image,'inline',cid),
    '--'+related+'--','--'+alt+'--',
    part(boundary,'application/pdf',base64(briefingPdf(B,pdfImage)),'attachment; filename="'+fname+'"'),
    '--'+boundary+'--',''].join('\r\n');
  download(fname.replace(/\.pdf$/,'.eml'),eml,'message/rfc822');
}
function openBriefing(B){
  B = B && B.sections ? B : buildBriefing();
  const fname = B.event ? `cat-event-briefing-${B.event.id}-${stamp()}.pdf` : B.forecast ? `cat-forecast-briefing-${stamp()}.pdf` : `cat-briefing-${tagName()}.pdf`;
  openModal(B.title, (B.forecast?'<div class="k-exp"><button data-b="map">View map</button></div>':'') + briefingHtml(B) + (B.forecastSources||[]).map(([url,name])=>'<p><a target="_blank" rel="noopener" href="'+esc(url)+'">'+esc(name)+'</a></p>').join('') + (B.event?'':'<p><button data-b="email">Download email draft (.eml)</button> Includes the '+(B.emailRegion?'regional':'Lower 48')+' map and outlook in the message, with the full PDF attached. Open in a compatible mail app to address and send.</p>') + `<div class="k-exp" style="justify-content:flex-end"><button data-b="copy">Copy text</button><button data-b="print">Print</button><button data-b="pdf" class="on">Download PDF</button></div>`);
  $$('#kMBody [data-b]').forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.b;
    if(k==='map'){closeModal();return;}
    if(k==='email'){
      const label=b.textContent;
      b.disabled=true;b.textContent=B.emailRegion?'Preparing regional map…':'Preparing Lower 48 map…';
      try{await briefingDraft(B,fname)}catch(err){infoToast('Could not create draft: '+err.message)}
      finally{b.disabled=false;b.textContent=label}
      return;
    }
    if (k === 'copy'){
      const txt = briefingText(B);
      try { await navigator.clipboard.writeText(txt); infoToast('Briefing copied as text'); }
      catch (e) { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
        let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} ta.remove(); infoToast(ok ? 'Briefing copied as text' : 'Copying is not available here'); }
    } else if (k === 'print'){
      if (W.IN_APP){ infoToast('Printing is not available in the board app. Use the website, or Download PDF there.'); return; }
      document.body.classList.add('cat-printing'); setTimeout(() => { window.print(); setTimeout(() => document.body.classList.remove('cat-printing'), 500); }, 50);
    } else {
      const label=b.textContent;
      b.disabled=true; b.textContent='Preparing map…';
      try { download(fname, briefingPdf(B,B.event?null:await nationalImage()), 'application/pdf'); }
      catch(err){infoToast('Could not create PDF: '+err.message)}
      finally{b.disabled=false;b.textContent=label}
    }
  }));
}

// ---------------------------------------------------------------- view switching
const CAT = window.CAT = {resumeFeeds: () => refreshAll(true), active:false, busy:false, onMapClick, show, hide, rebuild, get events(){ return EVENTS; }};
let weatherView = null, prevMode = 'radar', timers = [];
const AREAS = {us:[[-124.9, 24.3], [-66.9, 49.4]], ak:[[-170, 51], [-129.5, 71.5]], hi:[[-160.6, 18.8], [-154.6, 22.4]], pr:[[-67.4, 17.8], [-64.5, 18.6]]};
let viewVersion = 0;
function fitArea(a, duration=900){
  viewVersion++;
  $$('#cat [data-area]').forEach(b => b.classList.toggle('on', b.dataset.area === a));
  const m = W.map;
  if (!m) return;
  m.stop();
  m.fitBounds(AREAS[a] || AREAS.us, {padding:{top:60, bottom:40, left:30, right:30}, bearing:0, pitch:0, duration, retainPadding:false});
}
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
  // Phase 5 (3.4.0): count each wall shown once per switch in Google Analytics (wwTrack is defined in the page; absent in the board app)
  if (window.wwTrack && setUrl.tracked !== view){ setUrl.tracked = view; try { window.wwTrack(view); } catch (e) {} }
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
  if (W.mode !== 'cat') weatherView = {c:m.getCenter(), z:m.getZoom()};
  clearEventSelection();
  if (W.mode !== 'cat') prevMode = W.mode;
  W.setMode('cat');
  addLayers(); darkMap(true); applyLayers();
  m.resize();
  fitArea('us',0);
  loadCounties().then(() => { setCountySource(); rebuild(); }); loadPopulation().then(() => { setCountySource(); rebuild(); });
  startTimers(); refreshAll(true); rebuild(); render();
}
function hide(){
  pendingShow = false;   // 3.2.3: Weather Wall chosen before the map finished starting: don't bring CAT back when it does
  if (!CAT.active) return;
  const m = W.map;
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
  C.period = h; saveC(); periodChangedAt = Date.now();
  W.loadDamage(h);
  W.loadQuakes(h <= 24 ? 'day' : h <= 168 ? 'week' : 'month');
  rebuild();
}
let refreshing = false;
async function refreshAll(quiet){
  if (!quiet && CAT.active) closeDetail();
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
  if (!quiet || stale(P2.evac && P2.evac.time, 5) || (W.SRC.evac && W.SRC.evac.ok === false && stale(W.SRC.evac.lastAttempt, 5))) jobs.push(loadEvac().then(rebuild));
  if (!quiet || stale(P2.mesh && P2.mesh.time, 10) || (W.SRC.mesh && W.SRC.mesh.ok === false && stale(W.SRC.mesh.lastAttempt, 10))) jobs.push(loadMesh().then(rebuild));
  if (!quiet || stale(P2.roads && P2.roads.time, 5) || (W.SRC.roads && W.SRC.roads.ok === false && stale(W.SRC.roads.lastAttempt, 5))) jobs.push(loadRoads().then(() => { renderRoads(); keyFromView(); }));
  if (!quiet || stale(P2.power && P2.power.time, 5) || (W.SRC.power && W.SRC.power.ok === false && stale(W.SRC.power.lastAttempt, 5))) jobs.push(loadPower().then(() => { setCountySource(); renderQuickLayers(); if (detailOpen) renderDetail(); if (layersOpen) renderLayers(); renderLegend(); keyFromView(); }));
  if (!C.demo && !quiet) jobs.push(loadNoaaImagery().then(() => { if (detailOpen) renderDetail(); }));   // 3.3.3: decides the imagery button's label
  if (!quiet || !W.spcTime[3] || Date.now() - W.spcTime[3] > 60*60000) jobs.push(W.loadSpc(3));   // day 3 is used by the daily briefing
  jobs.push(loadThreatForecasts(!quiet));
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
// A manual app reload selects the active wall for this navigation only.
const reloadURL = new URL(location.href);
const reloadView = reloadURL.searchParams.get('reloadWall');
const manualReload = reloadView === 'weather' || reloadView === 'cat';
if (manualReload) {
  reloadURL.searchParams.delete('reloadWall');
  reloadURL.searchParams.delete('reloadAt');
  try { history.replaceState(history.state, '', reloadURL.href); } catch(e) {}
}
function reloadWall(){
  if (navigator.onLine === false) { alert('Offline. Reconnect before reloading the wall.'); return; }
  const u = new URL(location.href);
  const view = CAT.active ? 'cat' : 'weather';
  if (/^https?:$/.test(u.protocol) && APP_ROOT) u.pathname = APP_ROOT + (CAT.active ? 'cat/' : '');
  u.searchParams.set('reloadWall', view);
  u.searchParams.set('reloadAt', String(Date.now()));
  location.replace(u.href);
}
const reloadMarkup = '<button type="button" class="wall-reload" title="Reload App" aria-label="Reload App">' + ICON.refresh + '<span class="lg">Reload App</span></button>';
document.getElementById('wwNav').insertAdjacentHTML('beforeend',reloadMarkup);
document.addEventListener('click', e => {
  if (e.target.closest('.wall-reload')) reloadWall();
});
const wantCat = manualReload ? reloadView === 'cat' : window.WW_START_VIEW === 'cat';
document.querySelectorAll('#wwNav [data-view]').forEach(b => b.addEventListener('click', () => { if (b.dataset.view === 'cat') show(); }));
if (wantCat) show(); else setUrl('weather');
})();
