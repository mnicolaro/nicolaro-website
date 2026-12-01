#!/usr/bin/env python3
"""MRMS MESH radar hail swaths -> GeoJSON for CAT Assessment Wall.

Runs in a scheduled GitHub Action in the nicolaro.com repository (see .github/workflows/mrms-mesh.yml).
  1. Downloads NOAA MRMS MESH_Max_1440min (the 24-hour maximum of the Maximum Estimated Size of Hail), GRIB2, in mm.
     https://mrms.ncep.noaa.gov/2D/MESH_Max_1440min/MRMS_MESH_Max_1440min.latest.grib2.gz  (public, no key, updated every 30 min)
  2. Reduces the 0.01-degree grid to 0.02 degrees (maximum of each 2x2 block) and removes single-pixel radar speckle.
  3. Contours it into cumulative hail-size bands (0.75, 1, 1.5, 2, 2.5 and 3+ inches) and separate "cells" (connected areas of 1 inch
     or more, each with its maximum and area) that the CAT view uses for events and footprints.
  4. Writes weather/mesh/mrms-mesh-1440.geojson only when the hail areas changed, so the workflow commits only real changes.

Values are radar-estimated hail size aloft, not confirmed ground-level hail. Public NOAA data; no credentials are used.
"""
import argparse, datetime as dt, gzip, hashlib, json, math, os, shutil, sys, tempfile, time, urllib.request

import numpy as np
import pygrib
from rasterio import features as rfeatures
from rasterio.transform import Affine
from scipy import ndimage
from shapely.geometry import shape, mapping, MultiPolygon
from shapely.ops import unary_union

URL = 'https://mrms.ncep.noaa.gov/2D/MESH_Max_1440min/MRMS_MESH_Max_1440min.latest.grib2.gz'
BANDS_IN = [0.75, 1.0, 1.5, 2.0, 2.5, 3.0]
CELL_MIN_IN = 1.0
MM_PER_IN = 25.4
SIMPLIFY_DEG = 0.008          # about 0.8 km; keeps the file small without changing the swath noticeably
MIN_PIXELS = 3                # areas smaller than 3 reduced pixels (about 4 mi²) are dropped as speckle
MAX_CELLS = 400
HEARTBEAT_DAYS = 25           # rewrite an unchanged file this often so GitHub keeps the scheduled workflow enabled


def log(*a):
    print('[mrms-mesh]', *a, flush=True)


def download(url, dest, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'nicolaro.com CAT Assessment Wall (MRMS MESH GitHub Action)'})
            with urllib.request.urlopen(req, timeout=90) as r, open(dest, 'wb') as fh:
                shutil.copyfileobj(r, fh)
            if os.path.getsize(dest) < 200:
                raise IOError('file too small')
            return
        except Exception as e:  # network hiccups are common; retry with backoff
            last = e
            log(f'download attempt {i + 1} failed: {e}')
            time.sleep(10 * (i + 1))
    raise SystemExit(f'Could not download {url}: {last}')


def read_grib(path):
    """Return (mm grid [north->south rows], lat of first row, lon of first column, step, valid time UTC)."""
    if path.endswith('.gz'):
        raw = tempfile.NamedTemporaryFile(suffix='.grib2', delete=False).name
        with gzip.open(path, 'rb') as src, open(raw, 'wb') as dst:
            shutil.copyfileobj(src, dst)
        path = raw
    grbs = pygrib.open(path)
    g = grbs.message(1)
    vals = g.values
    vals = np.ma.filled(vals, -3).astype('float32') if np.ma.isMaskedArray(vals) else np.asarray(vals, dtype='float32')
    lat0 = g['latitudeOfFirstGridPointInDegrees']
    lon0 = g['longitudeOfFirstGridPointInDegrees']
    lon0 = lon0 - 360 if lon0 > 180 else lon0
    di = g['iDirectionIncrementInDegrees']
    if g['jScansPositively']:              # make row 0 the northern edge
        vals = vals[::-1]
        lat0 = g['latitudeOfLastGridPointInDegrees']
    try:
        valid = g.validDate.replace(tzinfo=dt.timezone.utc)
    except Exception:
        d, t = str(g['dataDate']), int(g['dataTime'])
        valid = dt.datetime(int(d[:4]), int(d[4:6]), int(d[6:]), t // 100, t % 100, tzinfo=dt.timezone.utc)
    grbs.close()
    return vals, lat0, lon0, di, valid


def reduce_grid(mm, lat0, lon0, step):
    """2x2 block maximum (0.02 degrees), then a 3x3 median to remove isolated speckle."""
    mm = np.where(mm < 0, 0, mm)                      # -1 = no hail, -3 = no radar coverage
    ny, nx = (mm.shape[0] // 2) * 2, (mm.shape[1] // 2) * 2
    m = mm[:ny, :nx].reshape(ny // 2, 2, nx // 2, 2).max(axis=(1, 3))
    m = ndimage.median_filter(m, size=3)
    # pixel centers of the reduced grid are offset by half a source cell
    return m, lat0 + step / 2, lon0 - step / 2, step * 2


def clean_mask(mask):
    lab, n = ndimage.label(mask)
    if not n:
        return mask, lab, 0
    sizes = ndimage.sum(mask, lab, index=np.arange(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes >= MIN_PIXELS
    mask = keep[lab]
    lab, n = ndimage.label(mask)
    return mask, lab, n


def polygons(mask, transform):
    geoms = [shape(g) for g, v in rfeatures.shapes(mask.astype('uint8'), mask=mask, transform=transform, connectivity=8) if v == 1]
    if not geoms:
        return None
    u = unary_union(geoms).simplify(SIMPLIFY_DEG, preserve_topology=True)
    if u.is_empty:
        return None
    return u if u.geom_type == 'MultiPolygon' else MultiPolygon([u]) if u.geom_type == 'Polygon' else None


def rounded(geom):
    def r(c):
        return [round(c[0], 3), round(c[1], 3)]
    g = mapping(geom)
    if g['type'] == 'Polygon':
        g['coordinates'] = [[r(c) for c in ring] for ring in g['coordinates']]
    else:
        g['coordinates'] = [[[r(c) for c in ring] for ring in poly] for poly in g['coordinates']]
    return g


def area_mi2(pixels_by_row, lat_top, step):
    """Area of a set of pixels: rows -> count, each pixel step x step degrees."""
    a = 0.0
    for row, n in pixels_by_row.items():
        lat = lat_top - (row + 0.5) * step
        a += n * (step * 69.17 * math.cos(math.radians(lat))) * (step * 69.0)
    return a


def build(mm, lat0, lon0, step, valid):
    transform = Affine(step, 0, lon0, 0, -step, lat0)
    feats = []
    for b in BANDS_IN:
        mask, _, n = clean_mask(mm >= b * MM_PER_IN - 1e-6)
        if not n:
            continue
        g = polygons(mask, transform)
        if g is not None:
            feats.append({'type': 'Feature', 'properties': {'kind': 'band', 'min_in': b}, 'geometry': rounded(g)})
    mask, lab, n = clean_mask(mm >= CELL_MIN_IN * MM_PER_IN - 1e-6)
    cells = []
    if n:
        slices = ndimage.find_objects(lab)
        for i, sl in enumerate(slices, start=1):
            sub = lab[sl] == i
            vals = mm[sl][sub]
            mx = float(vals.max()) / MM_PER_IN
            rows = np.nonzero(sub)[0]
            counts = {}
            for rr in rows:
                counts[int(rr) + sl[0].start] = counts.get(int(rr) + sl[0].start, 0) + 1
            area = area_mi2(counts, lat0, step)
            t = Affine(step, 0, lon0 + sl[1].start * step, 0, -step, lat0 - sl[0].start * step)
            g = polygons(sub, t)
            if g is None:
                continue
            c = g.representative_point()
            cid = hashlib.sha1(f'{round(c.x, 1)},{round(c.y, 1)},{valid:%Y%m%d}'.encode()).hexdigest()[:10]
            cells.append({'type': 'Feature', 'properties': {'kind': 'cell', 'id': cid, 'max_in': round(mx, 2), 'area_mi2': round(area, 1)},
                          'geometry': rounded(g)})
    cells.sort(key=lambda f: (-f['properties']['max_in'], -f['properties']['area_mi2']))
    return feats + cells[:MAX_CELLS], len(cells)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='weather/mesh/mrms-mesh-1440.geojson')
    ap.add_argument('--file', help='use a local GRIB2(.gz) file instead of downloading (testing)')
    ap.add_argument('--url', default=URL)
    a = ap.parse_args()

    src = a.file
    if not src:
        src = tempfile.NamedTemporaryFile(suffix='.grib2.gz', delete=False).name
        download(a.url, src)
    mm, lat0, lon0, step, valid = read_grib(src)
    log(f'grid {mm.shape[1]}x{mm.shape[0]} step {step} first point {lat0},{lon0} valid {valid:%Y-%m-%d %H:%MZ} max {mm.max():.1f} mm')
    if mm.size < 1000:
        raise SystemExit('Unexpected grid')
    mm, lat0, lon0, step = reduce_grid(mm, lat0, lon0, step)
    feats, ncells = build(mm, lat0, lon0, step, valid)
    body = json.dumps(feats, separators=(',', ':'), sort_keys=True)
    digest = hashlib.sha1(body.encode()).hexdigest()

    old = None
    if os.path.exists(a.out):
        try:
            with open(a.out, encoding='utf-8') as fh:
                old = json.load(fh)
        except Exception:
            old = None
    now = dt.datetime.now(dt.timezone.utc)
    if old and old.get('hash') == digest:
        try:
            age = now - dt.datetime.fromisoformat(old.get('generated', '').replace('Z', '+00:00'))
        except Exception:
            age = dt.timedelta(days=999)
        if age < dt.timedelta(days=HEARTBEAT_DAYS):
            log(f'unchanged ({ncells} cells); not writing')
            return 0
        log('unchanged, but rewriting as a heartbeat so the schedule stays active')

    doc = {
        'type': 'FeatureCollection',
        'product': 'MRMS_MESH_Max_1440min',
        'title': 'Radar-estimated hail swaths (NOAA MRMS MESH, 24-hour maximum)',
        'source': 'NOAA/NSSL Multi-Radar Multi-Sensor (MRMS), https://mrms.ncep.noaa.gov/',
        'notice': 'Radar-estimated maximum hail size aloft, not confirmed ground-level hail. MESH often exceeds hail found on the ground. Public data.',
        'valid': valid.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'generated': now.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'units': 'in', 'bands': BANDS_IN, 'cell_min_in': CELL_MIN_IN,
        'grid': f'{step:.2f} degrees (2x2 maximum of the 0.01-degree MRMS grid, 3x3 median filtered)',
        'hash': digest, 'cells': ncells,
        'features': feats,
    }
    os.makedirs(os.path.dirname(a.out) or '.', exist_ok=True)
    tmp = a.out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, separators=(',', ':'))
    os.replace(tmp, a.out)
    log(f'wrote {a.out}: {len(feats) - min(ncells, MAX_CELLS)} bands, {ncells} cells, {os.path.getsize(a.out) / 1024:.0f} KB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
