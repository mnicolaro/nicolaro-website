#!/usr/bin/env python3
"""Fishing layers for the Marine & Fishing Wall (www.nicolaro.com/weather/marine/).

Writes, into --out (published on the data-marine branch):
  sst.png        sea surface temperature, NASA JPL MUR (daily, ~1 km), via NOAA CoastWatch ERDDAP
  chl.png        chlorophyll-a, newest valid value from the last 7 daily Sentinel-3 OLCI passes
                 (NOAA CoastWatch); falls back to the NOAA-20 VIIRS weekly composite
  depth.png      depth (ETOPO), used for the depth readout only
  isotherms.geojson   SST contours every 2 deg F (temperature breaks)
  depth-contours.geojson  depth contours in fathoms (rebuilt only when missing)
  currents.json  surface currents, NOAA CoastWatch blended altimetry (daily, 0.25 deg)
  fishing.json   dates, sources, image bounds and value encodings

Every PNG is in Web Mercator over BOUNDS and stores values, not colours, so the page can colour it
and read exact values where the user taps:
  sst.png    R,G = round((degF - 20) * 100) as 16 bits (R high byte); A = 255 data, 0 none
  chl.png    R = 1 + round((log10(mg/m3) + 2) / 3.8 * 254), 0.01 to 63 mg/m3; A as above
  depth.png  R,G = depth in metres as 16 bits (0 at or above sea level); A as above
Free public data; no keys.
"""
import argparse, json, math, os, sys, time, urllib.parse, urllib.request, datetime as dt, tempfile

import numpy as np
from PIL import Image
import contourpy
from netCDF4 import Dataset
from shapely.geometry import LineString

BOUNDS = (-83.0, 22.5, -60.0, 48.5)  # west, south, east, north
UA = {'User-Agent': 'nicolaro.com Marine & Fishing Wall (github.com/mnicolaro/nicolaro-website)'}


def log(*a):
    print(*a, flush=True)


def get(url, timeout=240, tries=3):
    last = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:  # network hiccups and ERDDAP 5xx are common
            last = e
            log(f'  retry {i + 1}: {e}')
            time.sleep(10 * (i + 1))
    raise RuntimeError(f'{url}: {last}')


# ---------------------------------------------------------------- ERDDAP helpers
def info(server, ds):
    rows = json.loads(get(f'{server}/info/{ds}/index.json'))['table']['rows']
    dims, vars_ = [], {}
    attrs = {}
    for kind, name, attr, _typ, value in rows:
        if kind == 'dimension':
            dims.append(name)
        elif kind == 'variable':
            vars_[name] = [d.strip() for d in value.split(',')]
        elif kind == 'attribute' and attr in ('units', 'time_coverage_end'):
            attrs[(name, attr)] = value
    return dims, vars_, attrs


def axis(server, ds, name):
    t = json.loads(get(f'{server}/griddap/{ds}.json?{name}'))['table']
    return np.array([r[0] for r in t['rows']], dtype=float)


def index_range(values, lo, hi):
    """First and last index of values within [lo, hi], in the axis' own order."""
    idx = np.where((values >= lo) & (values <= hi))[0]
    if not len(idx):
        raise RuntimeError(f'no axis values in {lo}..{hi}')
    return int(idx.min()), int(idx.max())


def fetch_grid(server, ds, var, step_deg, time_sel='last'):
    """Return (data[t?, lat, lon] float32, lats, lons, times) for the region, lat ascending."""
    dims, vars_, attrs = info(server, ds)
    vdims = vars_[var]
    lats, lons = axis(server, ds, 'latitude'), axis(server, ds, 'longitude')
    w, s, e, n = BOUNDS
    lon_off = 0.0
    if lons.min() >= 0 and lons.max() > 180:  # true 0..360 datasets (a -180..180 axis can end just past 180)
        lon_off = 360.0
    i0, i1 = index_range(lats, s, n)
    j0, j1 = index_range(lons, w + lon_off, e + lon_off)
    dlat = abs(np.median(np.diff(lats)))
    stride = max(1, int(round(step_deg / dlat)))
    parts = []
    for d in vdims:
        if d == 'time':
            parts.append(f'[{time_sel}]')
        elif d == 'latitude':
            parts.append(f'[{i0}:{stride}:{i1}]')
        elif d == 'longitude':
            parts.append(f'[{j0}:{stride}:{j1}]')
        else:  # altitude / depth / zlev
            parts.append('[0]')
    query = var + ''.join(parts)
    url = f'{server}/griddap/{ds}.nc?' + urllib.parse.quote(query, safe='[]:,')
    log(f'  {ds}: {url}')
    raw = get(url, timeout=600)
    with tempfile.NamedTemporaryFile(suffix='.nc', delete=False) as f:
        f.write(raw)
        path = f.name
    try:
        with Dataset(path) as nc:
            v = nc.variables[var]
            v.set_auto_maskandscale(True)
            data = np.ma.filled(v[:].astype('float32'), np.nan)
            la = np.array(nc.variables['latitude'][:], dtype=float)
            lo = np.array(nc.variables['longitude'][:], dtype=float) - lon_off
            tm = None
            if 'time' in nc.variables:
                tv = nc.variables['time']
                tm = [dt.datetime.fromtimestamp(float(x), dt.timezone.utc) for x in np.atleast_1d(tv[:])]
            units = getattr(v, 'units', '')
    finally:
        os.unlink(path)
    # drop singleton non-time axes, keep (time?, lat, lon)
    keep = [i for i, d in enumerate(vdims) if d in ('time', 'latitude', 'longitude')]
    data = data.reshape([data.shape[i] for i in keep]) if data.ndim != len(keep) else data
    if la[0] > la[-1]:
        la = la[::-1]
        data = data[..., ::-1, :]
    return data, la, lo, tm, units


# ---------------------------------------------------------------- Web Mercator resampling
def merc_y(lat):
    return np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))


def target_grid(width):
    w, s, e, n = BOUNDS
    y0, y1 = merc_y(s), merc_y(n)
    height = int(round(width * (y1 - y0) / np.radians(e - w)))
    xs = w + (np.arange(width) + 0.5) / width * (e - w)
    ys = y1 - (np.arange(height) + 0.5) / height * (y1 - y0)
    lats = np.degrees(2 * np.arctan(np.exp(ys)) - np.pi / 2)
    return xs, lats


def resample(data, lats, lons, width):
    """Nearest-neighbour resample of a lat-ascending grid onto the Mercator image grid."""
    xs, ys = target_grid(width)
    ri = np.clip(np.searchsorted(lats, ys), 1, len(lats) - 1)
    ri = np.where(np.abs(lats[ri - 1] - ys) < np.abs(lats[ri] - ys), ri - 1, ri)
    ci = np.clip(np.searchsorted(lons, xs), 1, len(lons) - 1)
    ci = np.where(np.abs(lons[ci - 1] - xs) < np.abs(lons[ci] - xs), ci - 1, ci)
    out = data[np.ix_(ri, ci)]
    # blank pixels outside the source grid
    step = abs(lats[1] - lats[0])
    out[(ys < lats[0] - step) | (ys > lats[-1] + step), :] = np.nan
    out[:, (xs < lons[0] - step) | (xs > lons[-1] + step)] = np.nan
    return out


def save16(values, path):
    ok = np.isfinite(values)
    v = np.where(ok, np.clip(np.round(values), 0, 65535), 0).astype(np.uint16)
    rgba = np.zeros(values.shape + (4,), np.uint8)
    rgba[..., 0] = v >> 8
    rgba[..., 1] = v & 255
    rgba[..., 3] = np.where(ok, 255, 0)
    Image.fromarray(rgba, 'RGBA').save(path)


def save8(values, path):
    ok = np.isfinite(values)
    rgba = np.zeros(values.shape + (4,), np.uint8)
    rgba[..., 0] = np.where(ok, np.clip(np.round(values), 1, 255), 0).astype(np.uint8)
    rgba[..., 3] = np.where(ok, 255, 0)
    Image.fromarray(rgba, 'RGBA').save(path)


# ---------------------------------------------------------------- contours
def smooth(a, k):
    """Box blur that ignores NaN (k = half width in cells)."""
    ok = np.isfinite(a)
    v = np.where(ok, a, 0.0)
    w = ok.astype(float)
    for axis_ in (0, 1):
        cs_v = np.cumsum(np.pad(v, [(k + 1, k) if i == axis_ else (0, 0) for i in range(2)]), axis=axis_)
        cs_w = np.cumsum(np.pad(w, [(k + 1, k) if i == axis_ else (0, 0) for i in range(2)]), axis=axis_)
        sl_hi = [slice(None)] * 2
        sl_lo = [slice(None)] * 2
        sl_hi[axis_] = slice(2 * k + 1, None)
        sl_lo[axis_] = slice(None, -(2 * k + 1))
        v = cs_v[tuple(sl_hi)] - cs_v[tuple(sl_lo)]
        w = cs_w[tuple(sl_hi)] - cs_w[tuple(sl_lo)]
    out = np.where(w > 0, v / np.maximum(w, 1e-9), np.nan)
    out[~ok] = np.nan
    return out


def contour_features(z, lats, lons, levels, label_fn, tolerance, min_len):
    gen = contourpy.contour_generator(lons, lats, np.ma.masked_invalid(z), line_type=contourpy.LineType.Separate)
    feats = []
    for lev in levels:
        for line in gen.lines(lev):
            if len(line) < 3:
                continue
            ls = LineString(line).simplify(tolerance)
            if ls.length < min_len:
                continue
            coords = [[round(x, 3), round(y, 3)] for x, y in ls.coords]
            feats.append({'type': 'Feature', 'properties': {'value': lev, 'label': label_fn(lev)},
                          'geometry': {'type': 'LineString', 'coordinates': coords}})
    return {'type': 'FeatureCollection', 'features': feats}


def write_json(obj, path):
    with open(path, 'w') as f:
        json.dump(obj, f, separators=(',', ':'))
    log(f'  wrote {path} ({os.path.getsize(path) / 1024:.0f} KB)')


# ---------------------------------------------------------------- products
CW = 'https://coastwatch.noaa.gov/erddap'
PFEG = 'https://coastwatch.pfeg.noaa.gov/erddap'


def do_sst(out, meta):
    log('SST (MUR)')
    data, la, lo, tm, units = fetch_grid(PFEG, 'jplMURSST41', 'analysed_sst', 0.02)
    sst = data[0] if data.ndim == 3 else data
    if 'K' in units and 'deg' not in units.lower():
        sst = sst - 273.15
    elif np.nanmedian(sst) > 200:
        sst = sst - 273.15
    f = sst * 9 / 5 + 32
    img = resample(f, la, lo, 1200)
    save16((img - 20) * 100, os.path.join(out, 'sst.png'))
    # temperature breaks: 2 deg F isotherms on a lightly smoothed field
    z = smooth(f, 5)
    lo_f, hi_f = np.nanpercentile(z, 1), np.nanpercentile(z, 99)
    levels = list(range(int(math.ceil(lo_f / 2) * 2), int(hi_f) + 1, 2))
    write_json(contour_features(z, la, lo, levels, lambda v: f'{v}°', 0.012, 0.35),
               os.path.join(out, 'isotherms.geojson'))
    meta['sst'] = {'date': tm[0].strftime('%Y-%m-%d') if tm else None,
                   'source': 'NASA JPL MUR SST v4.1 (daily, ~1 km, gap-free analysis) via NOAA CoastWatch ERDDAP',
                   'link': f'{PFEG}/griddap/jplMURSST41.html', 'width': 1200,
                   'encoding': '16-bit (degF - 20) * 100 in R,G'}


def do_chl(out, meta):
    log('Chlorophyll')
    tried = []
    # newest-valid composite of the last 7 daily Sentinel-3 OLCI passes (clouds leave gaps in any one day)
    for server, ds, sel, label in [
        (CW, 'noaacwS3AOLCIchlaDaily', 'last-6:last', 'Sentinel-3 OLCI daily passes, newest clear view in the last 7 days'),
        (CW, 'noaacwN20VIIRSchlaWeekly', 'last', 'NOAA-20 VIIRS weekly composite'),
    ]:
        try:
            dims, vars_, _ = info(server, ds)
            var = next(v for v in vars_ if 'chl' in v.lower())
            data, la, lo, tm, _ = fetch_grid(server, ds, var, 0.03, sel)
            if data.ndim == 2:
                data = data[None]
            comp = np.full(data.shape[1:], np.nan, np.float32)
            for k in range(data.shape[0] - 1, -1, -1):  # newest first
                layer = data[k]
                fill = ~np.isfinite(comp) & np.isfinite(layer) & (layer > 0)
                comp[fill] = layer[fill]
            cover = np.isfinite(comp).mean()
            log(f'  {ds}: {data.shape[0]} time steps, coverage {cover:.0%}')
            if cover < 0.05:
                raise RuntimeError('almost no valid pixels')
            img = resample(comp, la, lo, 800)
            enc = 1 + (np.log10(np.clip(img, 0.01, 63)) + 2) / 3.8 * 254
            save8(enc, os.path.join(out, 'chl.png'))
            meta['chl'] = {'start': tm[0].strftime('%Y-%m-%d') if tm else None,
                           'date': tm[-1].strftime('%Y-%m-%d') if tm else None,
                           'source': f'{label} (NOAA CoastWatch ERDDAP)', 'dataset': ds,
                           'link': f'{server}/griddap/{ds}.html', 'width': 800,
                           'encoding': '8-bit 1 + (log10(mg/m3) + 2) / 3.8 * 254 in R'}
            return
        except Exception as e:
            tried.append(f'{ds}: {e}')
            log(f'  {ds} failed: {e}')
    raise RuntimeError('; '.join(tried))


def do_currents(out, meta):
    log('Currents')
    ds = 'noaacwBLENDEDNRTcurrentsDaily'
    u, la, lo, tm, _ = fetch_grid(CW, ds, 'u_current', 0.25)
    v, _, _, _, _ = fetch_grid(CW, ds, 'v_current', 0.25)
    u = u[0] if u.ndim == 3 else u
    v = v[0] if v.ndim == 3 else v
    pts = []
    for i, lat in enumerate(la):
        for j, lon in enumerate(lo):
            a, b = float(u[i, j]), float(v[i, j])
            if not (math.isfinite(a) and math.isfinite(b)) or abs(a) > 5 or abs(b) > 5:
                continue
            kt = math.hypot(a, b) * 1.94384
            if kt < 0.1:
                continue
            pts.append([round(float(lon), 3), round(float(lat), 3), round(a * 1.94384, 2), round(b * 1.94384, 2)])
    write_json({'date': tm[0].strftime('%Y-%m-%d') if tm else None, 'spacing': 0.25,
                'fields': ['lon', 'lat', 'east_kt', 'north_kt'], 'points': pts},
               os.path.join(out, 'currents.json'))
    meta['currents'] = {'date': tm[0].strftime('%Y-%m-%d') if tm else None,
                        'source': 'NOAA CoastWatch blended altimetry geostrophic currents (daily, 0.25°). '
                                  'Offshore currents only; not tidal or nearshore currents.',
                        'link': f'{CW}/griddap/{ds}.html'}


FATHOM = 1.8288
DEPTH_LEVELS_FM = [10, 20, 30, 40, 50, 100, 200, 500, 1000, 1500]


def do_depth(out, meta, rebuild):
    contours = os.path.join(out, 'depth-contours.geojson')
    png = os.path.join(out, 'depth.png')
    meta['depth'] = {'source': 'NOAA NCEI ETOPO1 (1 arc-minute) via NOAA CoastWatch ERDDAP. '
                               'Not for navigation; use NOAA charts.',
                     'link': f'{PFEG}/griddap/etopo180.html', 'levels_fathoms': DEPTH_LEVELS_FM, 'width': 1000,
                     'encoding': '16-bit metres in R,G'}
    if not rebuild and os.path.exists(contours) and os.path.exists(png):
        log('Depth: kept from previous run')
        return
    log('Depth (ETOPO)')
    data, la, lo, _, _ = fetch_grid(PFEG, 'etopo180', 'altitude', 1 / 60)
    depth_m = np.where(data < 0, -data, 0.0).astype(np.float32)
    save16(resample(depth_m, la, lo, 1000), png)
    fm = smooth(depth_m / FATHOM, 1)
    write_json(contour_features(fm, la, lo, DEPTH_LEVELS_FM, lambda v: f'{v} fm', 0.004, 0.05), contours)


# ---------------------------------------------------------------- recent catch / sighting reports (iNaturalist)
REPORT_DAYS = 30
REPORT_SPECIES = [  # page species id, scientific name
    ('striper', 'Morone saxatilis'), ('blue', 'Pomatomus saltatrix'), ('fluke', 'Paralichthys dentatus'),
    ('seabass', 'Centropristis striata'), ('tog', 'Tautoga onitis'), ('weak', 'Cynoscion regalis'),
    ('albie', 'Euthynnus alletteratus'), ('bluefin', 'Thunnus thynnus'), ('yft', 'Thunnus albacares'),
    ('mahi', 'Coryphaena hippurus'), ('mako', 'Isurus oxyrinchus'), ('sword', 'Xiphias gladius'),
    ('cod', 'Gadus morhua'), ('squid', 'Doryteuthis pealeii'), ('kingmack', 'Scomberomorus cavalla'),
    ('redfish', 'Sciaenops ocellatus')]


def do_reports(out, meta):
    """Research-grade (community-confirmed species ID) iNaturalist observations of the wall's species in the
    last REPORT_DAYS days, inside the data bounds. Many are angler catches; some are divers or beach finds."""
    log('Reports (iNaturalist)')
    w, s, e, n = BOUNDS
    d1 = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=REPORT_DAYS)).strftime('%Y-%m-%d')
    items, failed = [], []
    for sp, name in REPORT_SPECIES:
        q = urllib.parse.urlencode({'taxon_name': name, 'quality_grade': 'research', 'captive': 'false',
                                    'd1': d1, 'swlat': s, 'swlng': w, 'nelat': n, 'nelng': e,
                                    'per_page': 200, 'order_by': 'observed_on', 'order': 'desc'})
        try:
            res = json.loads(get('https://api.inaturalist.org/v1/observations?' + q, timeout=60))['results']
        except Exception as ex:
            log(f'  {name}: {ex}')
            failed.append(name)
            continue
        for o in res:
            loc = (o.get('location') or '').split(',')
            if len(loc) != 2:
                continue
            ph = (o.get('photos') or [{}])[0]
            item = {'sp': sp, 'lat': round(float(loc[0]), 4), 'lng': round(float(loc[1]), 4),
                    'date': o.get('observed_on'), 'time': o.get('time_observed_at'),
                    'place': o.get('place_guess') or '', 'user': (o.get('user') or {}).get('login', ''),
                    'url': o.get('uri') or f"https://www.inaturalist.org/observations/{o['id']}",
                    'approx': bool(o.get('obscured')) or (o.get('positional_accuracy') or 0) > 1000}
            if ph.get('url') and ph.get('license_code'):  # only openly licensed photos are shown
                item['photo'] = ph['url'].replace('/square.', '/small.')
                item['photo_attr'] = ph.get('attribution', '')
            items.append(item)
        log(f'  {name}: {len(res)}')
        time.sleep(1.5)  # stay well under iNaturalist's rate limit
    if len(failed) == len(REPORT_SPECIES):
        raise RuntimeError('iNaturalist unavailable')
    items.sort(key=lambda x: (x['date'] or '', x['time'] or ''), reverse=True)
    write_json({'days': REPORT_DAYS, 'items': items}, os.path.join(out, 'reports.json'))
    meta['reports'] = {'count': len(items), 'days': REPORT_DAYS, 'since': d1,
                       'source': 'iNaturalist research-grade observations (species ID confirmed by the community)',
                       'link': 'https://www.inaturalist.org/'}
    if failed:
        meta['errors']['reports'] = 'Missing: ' + ', '.join(failed)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--rebuild-depth', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    meta_path = os.path.join(a.out, 'fishing.json')
    old = {}
    if os.path.exists(meta_path):
        try:
            old = json.load(open(meta_path))
        except Exception:
            pass
    w, s, e, n = BOUNDS
    meta = {'updated': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
            'bounds': [w, s, e, n],
            'corners': [[w, n], [e, n], [e, s], [w, s]],
            'errors': {}}
    jobs = [('sst', do_sst), ('chl', do_chl), ('currents', do_currents),
            ('depth', lambda o, m: do_depth(o, m, a.rebuild_depth)), ('reports', do_reports)]
    ok = 0
    for name, fn in jobs:
        try:
            fn(a.out, meta)
            ok += 1
        except Exception as ex:
            log(f'!! {name} failed: {ex}')
            meta['errors'][name] = str(ex)[:300]
            if name in old:  # keep the previous files and say how old they are
                meta[name] = old[name]
                meta[name]['stale'] = True
    write_json(meta, meta_path)
    if ok == 0:
        sys.exit('Every fishing layer failed')


if __name__ == '__main__':
    main()
