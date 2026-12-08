#!/usr/bin/env python3
"""NOAA emergency-response aerial imagery catalog for the CAT Assessment Wall (www.nicolaro.com/weather/cat/).

Run every 6 hours by .github/workflows/noaa-imagery.yml. Free public source, no key:
  NOAA National Geodetic Survey (NGS) Emergency Response Imagery, https://storms.ngs.noaa.gov/
  NOAA flies aircraft over major disasters (mostly hurricanes, some floods, fires, tornadoes and winter storms) and publishes
  the photos as map tiles. Each flight day is one WMTS layer with a coverage box and a tile URL. NGS has no single list of
  flights, so this script reads:
    * the index page, for each event's folder (storms/<slug>/index.html) and title
    * each event's WMTS capabilities (storms/<slug>/services/WMTSCapabilities.xml), where published
    * the shared tile servers (storms/tiles<a..z>/services/tileserver.php/wmts) that older events use

Writes one JSON file:
  layers  [{d: 'YYYY-MM-DD', b: [west, south, east, north], u: 'https://.../{z}/{x}/{y}', ev: 'Hurricane Melissa (2025)' or null}]
  cors    whether the tile server answered with Access-Control-Allow-Origin (the wall needs it to draw tiles)
"""
import argparse, json, re, string, sys, time, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

UA = 'nicolaro.com CAT Assessment Wall imagery catalog (+https://www.nicolaro.com/weather/cat/)'
BASE = 'https://storms.ngs.noaa.gov/'
MIN_YEAR = 2016
NS = {'w': 'http://www.opengis.net/wmts/1.0', 'ows': 'http://www.opengis.net/ows/1.1'}


def get(url, timeout=60, tries=2, head=False):
    err = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Origin': 'https://www.nicolaro.com'}, method='HEAD' if head else 'GET')
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.headers if head else r.read()
        except Exception as e:
            err = e
            if getattr(e, 'code', 0) in (400, 401, 403, 404, 410):
                break
            time.sleep(3 * (i + 1))
    raise RuntimeError(f'{type(err).__name__}: {err}'[:200])


def events_from_index(html):
    """{slug: [{t, lat, lon}]} from the index page's links to storms/<slug>/index.html (lat/lon from the link's map position)"""
    titles = {}
    for m in re.finditer(r'href="([^"]*?storms/([A-Za-z0-9_\-]+)/index\.html[^"]*)"[^>]*>(.*?)</a>', html, re.S | re.I):
        slug = m.group(2)
        title = re.sub(r'<[^>]+>', ' ', m.group(3))
        title = re.sub(r'\s+', ' ', title).strip()
        # the link's map position (#zoom/lat/lon) says where that disaster is; shared folders hold several disasters
        h = re.search(r'#[\d.]+/(-?[\d.]+)/(-?[\d.]+)', m.group(1))
        if not slug.startswith('tiles'):
            titles.setdefault(slug, []).append({'t': title or slug, 'lat': float(h.group(1)) if h else None, 'lon': float(h.group(2)) if h else None})
    return titles


def parse_wmts(xml_bytes, event=None):
    """WMTS capabilities → catalog layers. Date from the layer identifier (e.g. 20180906a-rgb)."""
    root = ET.fromstring(xml_bytes)
    out = []
    for lay in root.iter('{%s}Layer' % NS['w']):
        ident = (lay.findtext('ows:Identifier', default='', namespaces=NS) or '').strip()
        m = re.match(r'(\d{4})(\d{2})(\d{2})', ident)
        if not m or int(m.group(1)) < MIN_YEAR:
            continue
        bb = lay.find('ows:WGS84BoundingBox', NS)
        if bb is None:
            continue
        try:
            w, s = map(float, bb.findtext('ows:LowerCorner', namespaces=NS).split())
            e, n = map(float, bb.findtext('ows:UpperCorner', namespaces=NS).split())
        except Exception:
            continue
        if not (-180 <= w < e <= 180 and -90 <= s < n <= 90):
            continue
        tpl = None
        for ru in lay.findall('w:ResourceURL', NS):
            if ru.get('resourceType', 'tile') == 'tile' and ru.get('template'):
                tpl = ru.get('template')
                break
        if not tpl:
            continue
        u = (tpl.replace('{TileMatrix}', '{z}').replace('{TileCol}', '{x}').replace('{TileRow}', '{y}')
                .replace('{Style}', 'default').replace('{TileMatrixSet}', 'GoogleMapsCompatible'))
        if not u.startswith('https://') or '{z}' not in u:
            continue
        out.append({'d': f'{m.group(1)}-{m.group(2)}-{m.group(3)}', 'b': [round(w, 4), round(s, 4), round(e, 4), round(n, 4)], 'u': u, 'ev': event})
    return out


def tile_xy(lon, lat, z):
    import math
    n = 2 ** z
    r = math.radians(lat)
    return int((lon + 180) / 360 * n), int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--out', required=True)
    a = a.parse_args()
    layers, notes = {}, []
    try:
        evs = events_from_index(get(BASE).decode('utf-8', 'replace'))
    except Exception as e:
        evs = {}
        notes.append(f'index: {e}')
    for slug, ts in evs.items():
        # one disaster per folder with no map position: its name goes on every layer. Shared folders (several disasters, each
        # with a position) leave naming to the wall, which matches flights to the nearest listed disaster.
        title = ts[0]['t'] if len({x['t'] for x in ts}) == 1 and ts[0]['lat'] is None else None
        try:
            got = parse_wmts(get(f'{BASE}storms/{slug}/services/WMTSCapabilities.xml'), title)
        except Exception:
            continue
        for L in got:
            L['slug'] = slug
            layers.setdefault(L['u'], L)
    for ch in string.ascii_lowercase:
        try:
            got = parse_wmts(get(f'{BASE}storms/tiles{ch}/services/tileserver.php/wmts'))
        except Exception:
            continue
        for L in got:
            layers.setdefault(L['u'], L)          # event-named entries win
    out = sorted(layers.values(), key=lambda L: L['d'], reverse=True)
    cors = None
    if out:
        try:
            w, s_, e, n = out[0]['b']
            x, y = tile_xy((w + e) / 2, (s_ + n) / 2, 14)
            h = get(out[0]['u'].replace('{z}', '14').replace('{x}', str(x)).replace('{y}', str(y)), head=True, tries=1)
            cors = h.get('Access-Control-Allow-Origin') is not None
        except Exception as e:
            cors = None
            notes.append(f'cors check: {e}')
    if not out:
        print('No imagery layers found; keeping the previous file', file=sys.stderr)
        sys.exit(1)
    doc = {'product': 'noaa-imagery', 'generated': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'source': 'NOAA NGS Emergency Response Imagery, ' + BASE, 'events': len(evs), 'cors': cors, 'notes': notes, 'layers': out,
           'disasters': [{'slug': k, 't': x['t'], 'lat': x['lat'], 'lon': x['lon']} for k, ts in evs.items() for x in ts]}
    with open(a.out, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    print(f'{len(out)} imagery layers from {len(evs)} events; newest {out[0]["d"]}; CORS {cors}')


if __name__ == '__main__':
    main()
