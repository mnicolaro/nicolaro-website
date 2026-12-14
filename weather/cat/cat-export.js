/* CAT Assessment Wall: export helpers (Phase 3)
 * window.CATX = { polylabel, kml, Pdf }
 * No third-party code and no network access. Every output contains public information only.
 *
 *  polylabel(rings, precision) → [x, y]   the "pole of inaccessibility": the interior point farthest from the polygon edge
 *  kml({name, description, folders:[{name, features:[{name, description, geom, style, data}]}], styles}) → KML text
 *  new Pdf() → a small PDF writer (US Letter, standard Helvetica fonts, vector graphics, translucent fills)
 */
(() => {
'use strict';

// ---------------------------------------------------------------- pole of inaccessibility (after Mapbox polylabel, ISC)
function polylabel(rings, precision = 0.01){
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of rings[0]){ if (p[0] < minX) minX = p[0]; if (p[1] < minY) minY = p[1]; if (p[0] > maxX) maxX = p[0]; if (p[1] > maxY) maxY = p[1]; }
  const w = maxX - minX, h = maxY - minY, size = Math.min(w, h);
  if (!(size > 0)) return [minX, minY];
  const segDist = (px, py, a, b) => {
    let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
    if (dx || dy){ const t = ((px - x)*dx + (py - y)*dy)/(dx*dx + dy*dy); if (t > 1){ x = b[0]; y = b[1]; } else if (t > 0){ x += dx*t; y += dy*t; } }
    dx = px - x; dy = py - y; return dx*dx + dy*dy;
  };
  const dist = (x, y) => {           // signed distance to the outline (positive inside)
    let inside = false, d = Infinity;
    for (const ring of rings) for (let i = 0, len = ring.length, j = len - 1; i < len; j = i++){
      const a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0])*(y - a[1])/(b[1] - a[1]) + a[0]) inside = !inside;
      d = Math.min(d, segDist(x, y, a, b));
    }
    return (inside ? 1 : -1)*Math.sqrt(d);
  };
  const cell = (x, y, hh) => { const d = dist(x, y); return {x, y, h:hh, d, max:d + hh*Math.SQRT2}; };
  const queue = [];
  const push = c => { queue.push(c); };
  const pop = () => { let bi = 0; for (let i = 1; i < queue.length; i++) if (queue[i].max > queue[bi].max) bi = i; return queue.splice(bi, 1)[0]; };
  const h0 = size/2;
  for (let x = minX; x < maxX; x += size) for (let y = minY; y < maxY; y += size) push(cell(x + h0, y + h0, h0));
  // start from the area centroid
  let area = 0, cx = 0, cy = 0; const r0 = rings[0];
  for (let i = 0, len = r0.length, j = len - 1; i < len; j = i++){ const a = r0[i], b = r0[j], f = a[0]*b[1] - b[0]*a[1]; cx += (a[0] + b[0])*f; cy += (a[1] + b[1])*f; area += f*3; }
  let best = area ? cell(cx/area, cy/area, 0) : cell(minX + w/2, minY + h/2, 0);
  const bb = cell(minX + w/2, minY + h/2, 0); if (bb.d > best.d) best = bb;
  let guard = 0;
  while (queue.length && guard++ < 20000){
    const c = pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    const hh = c.h/2;
    push(cell(c.x - hh, c.y - hh, hh)); push(cell(c.x + hh, c.y - hh, hh)); push(cell(c.x - hh, c.y + hh, hh)); push(cell(c.x + hh, c.y + hh, hh));
  }
  return [best.x, best.y, best.d];
}

// ---------------------------------------------------------------- KML 2.2
const xml = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// #rrggbb + opacity → KML aabbggrr
const kcol = (hex, a = 1) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')) || [0, '888888'];
  const h = m[1], aa = Math.round(Math.max(0, Math.min(1, a))*255).toString(16).padStart(2, '0');
  return aa + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2);
};
const kc = c => c.map(p => (+p[0]).toFixed(5) + ',' + (+p[1]).toFixed(5)).join(' ');
function kgeom(g){
  if (!g) return '';
  const ring = r => { const c = r.slice(); const a = c[0], b = c[c.length - 1]; if (a && b && (a[0] !== b[0] || a[1] !== b[1])) c.push(a); return c; };
  const poly = p => `<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${kc(ring(p[0]))}</coordinates></LinearRing></outerBoundaryIs>` +
    p.slice(1).map(h => `<innerBoundaryIs><LinearRing><coordinates>${kc(ring(h))}</coordinates></LinearRing></innerBoundaryIs>`).join('') + '</Polygon>';
  switch (g.type){
    case 'Point': return `<Point><coordinates>${kc([g.coordinates])}</coordinates></Point>`;
    case 'LineString': return `<LineString><tessellate>1</tessellate><coordinates>${kc(g.coordinates)}</coordinates></LineString>`;
    case 'MultiLineString': return '<MultiGeometry>' + g.coordinates.map(l => `<LineString><tessellate>1</tessellate><coordinates>${kc(l)}</coordinates></LineString>`).join('') + '</MultiGeometry>';
    case 'Polygon': return poly(g.coordinates);
    case 'MultiPolygon': return '<MultiGeometry>' + g.coordinates.map(poly).join('') + '</MultiGeometry>';
    case 'GeometryCollection': return '<MultiGeometry>' + g.geometries.map(kgeom).join('') + '</MultiGeometry>';
  }
  return '';
}
function kml(doc){
  const styles = Object.entries(doc.styles || {}).map(([id, s]) => `<Style id="${xml(id)}">` +
    `<LineStyle><color>${kcol(s.line || s.color, s.lineOpacity ?? 1)}</color><width>${s.width || 2}</width></LineStyle>` +
    `<PolyStyle><color>${kcol(s.fill || s.color, s.fillOpacity ?? .35)}</color><fill>${s.noFill ? 0 : 1}</fill><outline>1</outline></PolyStyle>` +
    `<IconStyle><color>${kcol(s.color, 1)}</color><scale>${s.scale || .9}</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle>` +
    `<LabelStyle><scale>${s.label ?? .8}</scale></LabelStyle></Style>`).join('\n');
  const data = d => !d ? '' : '<ExtendedData>' + Object.entries(d).filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(v)}</value></Data>`).join('') + '</ExtendedData>';
  const pm = f => `<Placemark><name>${xml(f.name)}</name>${f.description ? `<description>${xml(f.description)}</description>` : ''}` +
    (f.style ? `<styleUrl>#${xml(f.style)}</styleUrl>` : '') + data(f.data) + kgeom(f.geom) + '</Placemark>';
  const folder = F => `<Folder><name>${xml(F.name)}</name>${F.description ? `<description>${xml(F.description)}</description>` : ''}\n${F.features.filter(f => f.geom).map(pm).join('\n')}\n</Folder>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document><name>${xml(doc.name)}</name>` +
    `<description>${xml(doc.description || '')}</description>\n${styles}\n${(doc.folders || []).filter(F => F.features.length).map(folder).join('\n')}\n</Document>\n</kml>\n`;
}

// ---------------------------------------------------------------- PDF writer
// Standard 14 fonts (no embedding) with WinAnsiEncoding. Glyph widths from the Adobe AFM files (per 1000 em).
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,
  975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,
  333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
// Unicode → WinAnsi (cp1252) for the characters this app writes; anything else falls back to a close ASCII form
const WIN = {'—':0x97, '–':0x96, '•':0x95, '…':0x85, '‘':0x91, '’':0x92, '“':0x93, '”':0x94, '°':0xB0,
  '²':0xB2, '·':0xB7, '×':0xD7, 'é':0xE9, 'ñ':0xF1, '½':0xBD, '¼':0xBC, '¾':0xBE, ' ':0x20, '™':0x99};
const SUB = {'″':'"', '′':"'", '≥':'>=', '≤':'<=', '→':'->', '▲':'^', '◆':'*', '●':'*', '○':'o', '◌':'o',
  '⚠':'!', '◉':'o', '✱':'*', '✔':'+', '⌛':'', '✕':'x', '▾':'', '﻿':''};
function winAnsi(s){
  let out = '';
  // "mi²" → "sq mi": the superscript is missing from some PDF viewers' substitute fonts
  for (const ch of String(s == null ? '' : s).replace(/mi\u00B2/g, 'sq mi')){
    const c = ch.charCodeAt(0);
    if (c >= 32 && c < 127) out += ch;
    else if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
    else if (ch in SUB) out += SUB[ch];
    else if (c >= 0x80 && c <= 0xFF) out += ch;     // already WinAnsi (keeps encoding idempotent)
    else if (ch === '\n' || ch === '\t') out += ' ';
    else out += '?';
  }
  return out;
}
const wOf = (code, bold) => {
  if (code >= 32 && code <= 126) return (bold ? HELVB : HELV)[code - 32];
  return {0x97:1000, 0x96:556, 0x95:350, 0x85:1000, 0xB0:400, 0xB2:333, 0xB7:278, 0xD7:584}[code] || 556;
};
const pdfStr = s => '(' + s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
const n2 = v => (Math.round(v*100)/100).toString();
const rgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') || [0, '000000']; const h = m[1]; return [0, 2, 4].map(i => n2(parseInt(h.slice(i, i + 2), 16)/255)).join(' '); };

class Pdf {
  constructor(opts = {}){
    this.W = 612; this.H = 792; this.M = opts.margin || 44;
    this.pages = []; this.footer = opts.footer || ''; this.title = opts.title || 'CAT Assessment Wall';
    this.alphas = new Set(); this.images = [];
    this.newPage();
  }
  newPage(){ this.cur = []; this.pages.push(this.cur); this.y = this.H - this.M; return this; }
  op(s){ this.cur.push(s); return this; }
  width(text, size, bold){ const t = winAnsi(text); let w = 0; for (let i = 0; i < t.length; i++) w += wOf(t.charCodeAt(i), bold); return w*size/1000; }
  ensure(h){ if (this.y - h < this.M + 18) this.newPage(); return this; }
  text(x, y, s, size = 10, bold = false, color = '#1b2430'){
    return this.op(`BT ${rgb(color)} rg /${bold ? 'F2' : 'F1'} ${n2(size)} Tf ${n2(x)} ${n2(y)} Td ${pdfStr(winAnsi(s))} Tj ET`);
  }
  wrap(s, size, bold, maxW){
    const words = winAnsi(s).split(/\s+/).filter(Boolean), lines = []; let line = '';
    for (const w of words){
      const t = line ? line + ' ' + w : w;
      if (this.width(t, size, bold) <= maxW || !line) line = t; else { lines.push(line); line = w; }
      while (this.width(line, size, bold) > maxW && line.length > 1){   // one very long word
        let k = line.length - 1; while (k > 1 && this.width(line.slice(0, k), size, bold) > maxW) k--;
        lines.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    if (line) lines.push(line);
    return lines;
  }
  // flowing paragraph at the current position
  para(s, {size = 10, bold = false, color = '#1b2430', indent = 0, gap = 4, lh = 1.3} = {}){
    const maxW = this.W - 2*this.M - indent;
    for (const l of this.wrap(s, size, bold, maxW)){ this.ensure(size*lh); this.y -= size*lh; this.text(this.M + indent, this.y + size*.25, l, size, bold, color); }
    this.y -= gap; return this;
  }
  h1(s){ this.ensure(30); this.y -= 22; this.text(this.M, this.y, s, 18, true, '#0d1620'); this.y -= 8; return this; }
  h2(s){ this.ensure(34); this.y -= 18; this.text(this.M, this.y, s, 13, true, '#0d1620');
    this.y -= 5; this.op(`${rgb('#c3ccd6')} RG 0.8 w ${this.M} ${n2(this.y)} m ${this.W - this.M} ${n2(this.y)} l S`); this.y -= 4; return this; }
  bullet(s, opt = {}){
    const size = opt.size || 10, maxW = this.W - 2*this.M - 14, lines = this.wrap(s, size, false, maxW);
    lines.forEach((l, i) => { this.ensure(size*1.3); this.y -= size*1.3; if (!i) this.text(this.M + 3, this.y + size*.25, '•', size, false, opt.color || '#1b2430');
      this.text(this.M + 14, this.y + size*.25, l, size, false, opt.color || '#1b2430'); });
    this.y -= 2; return this;
  }
  // two-column key/value rows
  kv(rows, {size = 10, keyW = 170} = {}){
    for (const [k, v] of rows){
      const lines = this.wrap(v == null || v === '' ? '—' : String(v), size, false, this.W - 2*this.M - keyW);
      lines.forEach((l, i) => { this.ensure(size*1.35); this.y -= size*1.35; if (!i) this.text(this.M, this.y + size*.25, k, size, true, '#3a4654'); this.text(this.M + keyW, this.y + size*.25, l, size); });
      this.y -= 2;
    }
    this.y -= 4; return this;
  }
  // table: cols = [{h, w (fraction), right}], rows = arrays of strings
  table(cols, rows, {size = 9} = {}){
    const full = this.W - 2*this.M, xs = []; let x = this.M;
    for (const c of cols){ xs.push(x); x += c.w*full; }
    const cellLines = (txt, i, bold) => this.wrap(String(txt == null ? '—' : txt), size, bold, cols[i].w*full - 6);
    const drawRow = (r, bold, shade) => {
      const L = r.map((t, i) => cellLines(t, i, bold)), n = Math.max(...L.map(l => l.length)), hh = n*size*1.25 + 4;
      this.ensure(hh);
      if (shade) this.op(`${rgb(shade)} rg ${this.M} ${n2(this.y - hh)} ${full} ${n2(hh)} re f`);
      L.forEach((lines, i) => lines.forEach((l, j) => {
        const tx = cols[i].right ? xs[i] + cols[i].w*full - 4 - this.width(l, size, bold) : xs[i] + 2;
        this.text(tx, this.y - (j + 1)*size*1.25 + 1, l, size, bold, bold ? '#0d1620' : '#1b2430');
      }));
      this.y -= hh;
    };
    this.ensure(size*2.6 + 10);                     // never leave a header alone at the bottom of a page
    drawRow(cols.map(c => c.h), true, '#e6ebf0');
    rows.forEach((r, i) => drawRow(r, false, i % 2 ? '#f5f7f9' : null));
    this.y -= 8; return this;
  }
  alpha(a){ const k = Math.round(a*100); this.alphas.add(k); return this.op(`/GA${k} gs`); }
  // Vector map. bbox [w,s,e,n] in degrees; layers drawn in order:
  //   {geoms:[GeoJSON geometry], fill, stroke, alpha, width, dash:[on,off]} · {points:[[lon,lat]], color, r}
  map(bbox, layers, {height = 300, caption = ''} = {}){
    const full = this.W - 2*this.M;
    this.ensure(height + 26);
    const top = this.y - 4, bottom = top - height, left = this.M;
    const merc = lat => Math.log(Math.tan(Math.PI/4 + Math.max(-85, Math.min(85, lat))*Math.PI/360));
    let [w, s, e, n] = bbox;
    // keep the map's aspect: expand the box to fit the frame
    const ky = (merc(n) - merc(s))*180/Math.PI, kx = e - w;
    const want = full/height;
    if (kx/ky < want){ const add = (ky*want - kx)/2; w -= add; e += add; }
    else { const need = kx/want, mid = (merc(n) + merc(s))/2*180/Math.PI, half = need/2;
      const inv = v => Math.atan(Math.sinh(v*Math.PI/180))*180/Math.PI; s = inv(mid - half); n = inv(mid + half); }
    const X = lon => left + (lon - w)/(e - w)*full;
    const Y0 = merc(s), Y1 = merc(n), Y = lat => bottom + (merc(lat) - Y0)/(Y1 - Y0)*height;
    this.op('q');
    this.op(`${rgb('#eef2f5')} rg ${left} ${n2(bottom)} ${full} ${height} re f`);
    this.op(`${left} ${n2(bottom)} ${full} ${height} re W n`);
    const ringPath = r => r.map((p, i) => `${n2(X(p[0]))} ${n2(Y(p[1]))} ${i ? 'l' : 'm'}`).join(' ') + ' h';
    const linePath = l => l.map((p, i) => `${n2(X(p[0]))} ${n2(Y(p[1]))} ${i ? 'l' : 'm'}`).join(' ');
    const pathOf = g => {
      if (!g) return '';
      switch (g.type){
        case 'Polygon': return g.coordinates.map(ringPath).join(' ');
        case 'MultiPolygon': return g.coordinates.map(p => p.map(ringPath).join(' ')).join(' ');
        case 'LineString': return linePath(g.coordinates);
        case 'MultiLineString': return g.coordinates.map(linePath).join(' ');
      }
      return '';
    };
    const isLine = g => g && /LineString/.test(g.type);
    for (const L of layers){
      if (L.points){
        this.op(`${rgb(L.color || '#1c7ed6')} rg ${rgb(L.stroke || '#ffffff')} RG 0.6 w`);
        const r = L.r || 2.6;
        for (const [lon, lat] of L.points){ const cx = X(lon), cy = Y(lat), k = r*0.5523;
          this.op(`${n2(cx + r)} ${n2(cy)} m ${n2(cx + r)} ${n2(cy + k)} ${n2(cx + k)} ${n2(cy + r)} ${n2(cx)} ${n2(cy + r)} c ${n2(cx - k)} ${n2(cy + r)} ${n2(cx - r)} ${n2(cy + k)} ${n2(cx - r)} ${n2(cy)} c ` +
            `${n2(cx - r)} ${n2(cy - k)} ${n2(cx - k)} ${n2(cy - r)} ${n2(cx)} ${n2(cy - r)} c ${n2(cx + k)} ${n2(cy - r)} ${n2(cx + r)} ${n2(cy - k)} ${n2(cx + r)} ${n2(cy)} c B`); }
        continue;
      }
      for (const g of L.geoms || []){
        const p = pathOf(g); if (!p) continue;
        if (L.fill && !isLine(g)){ this.op('q'); if (L.alpha != null) this.alpha(L.alpha); this.op(`${rgb(L.fill)} rg ${p} f*`); this.op('Q'); }
        if (L.stroke){ this.op(`q ${rgb(L.stroke)} RG ${n2(L.width || .6)} w ${L.dash ? `[${L.dash.join(' ')}] 0 d` : '[] 0 d'} 1 j ${p} S Q`); }
      }
    }
    this.op('Q');
    this.op(`${rgb('#8a97a5')} RG 0.8 w ${left} ${n2(bottom)} ${full} ${height} re S`);
    this.y = bottom - 4;
    if (caption) this.para(caption, {size:8, color:'#5a6672', gap:6});
    return this;
  }
  // Embed the original JPEG bytes, preserving the email map exactly.
  jpeg(base64, {caption = ''} = {}){
    const data = atob(base64);
    if (data.charCodeAt(0) !== 255 || data.charCodeAt(1) !== 216) throw Error('Invalid map JPEG');
    let w=0,h=0;
    for(let i=2;i+8<data.length;){
      if(data.charCodeAt(i++)!==255) break;
      while(data.charCodeAt(i)===255)i++;
      const marker=data.charCodeAt(i++), len=data.charCodeAt(i)*256+data.charCodeAt(i+1);
      if(marker===0xc0 || marker===0xc1 || marker===0xc2){
        h=data.charCodeAt(i+3)*256+data.charCodeAt(i+4);
        w=data.charCodeAt(i+5)*256+data.charCodeAt(i+6); break;
      }
      if(len<2)break; i+=len;
    }
    if(!w||!h)throw Error('Map JPEG dimensions unavailable');
    const full=this.W-2*this.M, width=Math.min(full,340*w/h), height=width*h/w;
    this.ensure(height+42);
    const name='Im'+(this.images.length+1);
    this.images.push({name,w,h,data});
    this.y-=height+4;
    this.op(`q ${n2(width)} 0 0 ${n2(height)} ${n2(this.M+(full-width)/2)} ${n2(this.y)} cm /${name} Do Q`);
    this.y-=4;
    if(caption)this.para(caption,{size:8,color:'#5a6672',gap:6});
    return this;
  }
  // build the file
  output(){
    const total = this.pages.length;
    // footer with page numbers
    this.pages.forEach((ops, i) => {
      const s = 7.5, pn = `Page ${i + 1} of ${total}`, room = this.W - 2*this.M - this.width(pn, s) - 16;
      let t = winAnsi(this.footer);
      while (t.length > 8 && this.width(t, s) > room) t = t.slice(0, -2);
      if (t !== winAnsi(this.footer)) t = t.replace(/\s*\S*$/, '') + '\u0085';
      ops.push(`BT ${rgb('#6b7785')} rg /F1 ${s} Tf ${this.M} 24 Td ${pdfStr(t)} Tj ET`);
      ops.push(`BT ${rgb('#6b7785')} rg /F1 ${s} Tf ${n2(this.W - this.M - this.width(pn, s))} 24 Td ${pdfStr(pn)} Tj ET`);
    });
    const objs = [];
    const add = s => { objs.push(s); return objs.length; };
    const catalog = add(null), pagesId = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const gs = [...this.alphas].map(k => `/GA${k} ${add(`<< /Type /ExtGState /ca ${n2(k/100)} /CA ${n2(Math.min(1, k/100 + .3))} >>`)} 0 R`).join(' ');
    const images=this.images.map(({name,w,h,data})=>`/${name} ${add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n${data}\nendstream`)} 0 R`).join(' ');
    const kids = [];
    for (const ops of this.pages){
      const body = ops.join('\n');
      const c = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Contents ${c} 0 R ` +
        `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${gs ? ` /ExtGState << ${gs} >>` : ''}${images ? ` /XObject << ${images} >>` : ''} >> >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
    const info = add(`<< /Title ${pdfStr(winAnsi(this.title))} /Producer (Weather Wall CAT Assessment Wall) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
    let out = '%PDF-1.4\n%âãÏÓ\n';
    const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }
}

window.CATX = {polylabel, kml, Pdf, winAnsi, xml};
})();
