#!/usr/bin/env python3
"""Power outages for the CAT Assessment Wall (www.nicolaro.com/weather/cat/).

Run every 15 minutes by .github/workflows/power-outages.yml. Free public sources only:
  * ODIN (Outage Data Initiative Nationwide, Oak Ridge National Laboratory / DOE), public API, no key:
      /odi/status                → the utilities that share outage data, with the time of their last update
      /odi/map?scale=COUNTY      → customers (meters) out by county
  * EIA-861 "Service Territory" (U.S. Energy Information Administration) → the counties each utility serves, so a county with
    no outage can be called "covered, none reported" only when a utility that reports to ODIN serves it. ODIN covers a minority
    of U.S. utilities; everywhere else the honest answer is "no outage data".
  * Census county list → county names to FIPS codes.

Writes one JSON file:
  utilities  [{eia, name, received, active, error, out}]
  counties   {FIPS: {out, served, utils}}     counties with customers out now (from ODIN)
  coverage   {FIPS: [eia, ...]}               counties served by a utility that reported to ODIN in the last 24 hours
"""
import argparse, csv, io, json, os, re, signal, sys, time, urllib.request, zipfile
from datetime import datetime, timezone

UA = 'nicolaro.com CAT Assessment Wall power-outage collector (+https://www.nicolaro.com/weather/cat/)'
ODIN = 'https://odin.ornl.gov'
NOW = time.time()
ACTIVE_H = 24


def get(url, timeout=90, tries=3):
    err = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json, */*'})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:
            err = e
            if getattr(e, 'code', 0) in (400, 401, 403, 404):
                break
            time.sleep(4 * (i + 1))
    raise RuntimeError(f'{type(err).__name__}: {err}'[:240])


def get_json(url, **kw):
    return json.loads(get(url, **kw).decode('utf-8-sig'))


def epoch(s):
    if s in (None, ''):
        return None
    if isinstance(s, (int, float)):
        return s / 1000 if s > 1e11 else s
    try:
        return datetime.fromisoformat(str(s).replace('Z', '+00:00')).astimezone(timezone.utc).timestamp()
    except ValueError:
        return None


# ------------------------------------------------------------------ county names → FIPS
STATE_ABBR = {}


def norm(name):
    n = name.lower().replace('&', 'and')
    n = re.sub(r'\b(county|parish|borough|census area|city and borough|municipality|municipio)\b', '', n)
    n = re.sub(r'\bsaint\b', 'st', n)
    n = re.sub(r'\bste\b', 'st', n)
    n = re.sub(r'[^a-z0-9]', '', n)
    return n


def county_index():
    """(state abbr, normalized county name) → 5-digit FIPS, from the Census 2020 county list"""
    raw = get('https://www2.census.gov/geo/docs/reference/codes2020/national_county2020.txt').decode('latin-1')
    idx, by_fips = {}, {}
    for r in csv.DictReader(io.StringIO(raw), delimiter='|'):
        st, f = r['STATE'], r['STATEFP'] + r['COUNTYFP']
        STATE_ABBR[r['STATEFP']] = st
        name = r['COUNTYNAME']
        by_fips[f] = f'{name}, {st}'
        idx[(st, norm(name))] = f
        if name.lower().endswith(' city'):      # Virginia independent cities: "X city" vs "X County"
            idx.setdefault((st, norm(name[:-5]) + 'city'), f)
    return idx, by_fips


def eia_territory(idx):
    """EIA-861 Service Territory → {eia utility number: [FIPS, ...]}"""
    import openpyxl
    last = None
    for yr in range(datetime.now().year - 1, datetime.now().year - 5, -1):
        try:
            z = zipfile.ZipFile(io.BytesIO(get(f'https://www.eia.gov/electricity/data/eia861/zip/f861{yr}.zip', timeout=180)))
        except Exception as e:
            last = e
            continue
        name = next((n for n in z.namelist() if re.search(r'service_territory', n, re.I) and n.lower().endswith('.xlsx')), None)
        if not name:
            continue
        wb = openpyxl.load_workbook(io.BytesIO(z.read(name)), read_only=True, data_only=True)
        terr, names, miss = {}, {}, 0
        for ws in wb.worksheets:
            rows = ws.iter_rows(values_only=True)
            head = None
            for row in rows:
                cells = [str(c or '').strip() for c in row]
                if head is None:
                    if 'Utility Number' in cells and 'County' in cells:
                        head = {c: i for i, c in enumerate(cells)}
                    continue
                try:
                    u, st, co = row[head['Utility Number']], row[head['State']], row[head['County']]
                    if 'Utility Name' in head and u:
                        names[str(int(u))] = str(row[head['Utility Name']] or '')
                except (KeyError, IndexError, ValueError):
                    continue
                if not u or not st or not co:
                    continue
                f = idx.get((str(st).strip(), norm(str(co))))
                if not f:
                    miss += 1
                    continue
                terr.setdefault(str(int(u)), set()).add(f)
        if terr:
            return {k: sorted(v) for k, v in terr.items()}, names, yr, miss
    raise RuntimeError(f'EIA-861 service territory not available: {last}')


# ------------------------------------------------------------------ ODIN
def odin_status():
    j = get_json(f'{ODIN}/odi/status')
    out = []
    for u in j if isinstance(j, list) else []:
        rec = epoch(u.get('receivedDate'))
        out.append({'eia': str(u.get('eiaId') or '').strip(), 'name': u.get('name') or '', 'received': rec,
                    'error': bool(u.get('hasError')), 'out': u.get('totalOutages'), 'resolution': u.get('dataResolution') or '',
                    'active': bool(rec and NOW - rec < ACTIVE_H * 3600 and not u.get('hasError'))})
    return out


def odin_counties(idx, by_fips):
    """customers out by county → {FIPS: {out, served, utils}}"""
    j = get_json(f'{ODIN}/odi/map?scale=COUNTY', timeout=120)
    areas = j if isinstance(j, list) else j.get('areas') or j.get('data') or []
    names = {v: k for k, v in by_fips.items()}
    res, unmatched = {}, []
    for a in areas:
        sels = a.get('outages') or [a]
        for s in sels:
            f = None
            st, co = str(s.get('state') or a.get('state') or ''), str(s.get('county') or '')
            if re.fullmatch(r'\d{5}', co):
                f = co
            elif re.fullmatch(r'\d{1,3}', co) and re.fullmatch(r'\d{1,2}', st):
                f = st.zfill(2) + co.zfill(3)
            if not f:
                cn = s.get('countyName') or a.get('countyName') or co
                sn = s.get('stateName') or a.get('stateName') or st
                sa = sn if len(sn) == 2 else next((ab for fp, ab in STATE_ABBR.items() if ab == sn.upper()), None) or STATE_NAMES.get(sn.lower())
                f = idx.get((sa or '', norm(cn or '')))
            if not f:
                unmatched.append(f"{s.get('countyName') or a.get('countyName') or co}, {s.get('stateName') or a.get('stateName') or st}")
                continue
            out = int(s.get('metersOut') or 0)
            r = res.setdefault(f, {'out': 0, 'served': 0, 'utils': []})
            r['out'] += out
            r['served'] += int(s.get('metersServed') or 0)
            uid = str(s.get('utilityId') or '').strip()
            if uid and uid not in r['utils']:
                r['utils'].append(uid)
        if not a.get('outages') and a.get('metersOut') is not None:
            pass
    return {k: v for k, v in res.items() if v['out'] > 0}, unmatched, areas[:3]


STATE_NAMES = {n.lower(): a for n, a in {
    'Alabama': 'AL', 'Alaska': 'AK', 'Arizona': 'AZ', 'Arkansas': 'AR', 'California': 'CA', 'Colorado': 'CO', 'Connecticut': 'CT', 'Delaware': 'DE',
    'District of Columbia': 'DC', 'Florida': 'FL', 'Georgia': 'GA', 'Hawaii': 'HI', 'Idaho': 'ID', 'Illinois': 'IL', 'Indiana': 'IN', 'Iowa': 'IA',
    'Kansas': 'KS', 'Kentucky': 'KY', 'Louisiana': 'LA', 'Maine': 'ME', 'Maryland': 'MD', 'Massachusetts': 'MA', 'Michigan': 'MI', 'Minnesota': 'MN',
    'Mississippi': 'MS', 'Missouri': 'MO', 'Montana': 'MT', 'Nebraska': 'NE', 'Nevada': 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
    'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', 'Ohio': 'OH', 'Oklahoma': 'OK', 'Oregon': 'OR',
    'Pennsylvania': 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', 'Tennessee': 'TN', 'Texas': 'TX', 'Utah': 'UT',
    'Vermont': 'VT', 'Virginia': 'VA', 'Washington': 'WA', 'West Virginia': 'WV', 'Wisconsin': 'WI', 'Wyoming': 'WY', 'Puerto Rico': 'PR'}.items()}


# ODIN utilities whose EIA number no longer has its own service area: companies merged since (EIA lists the merged company) or a
# parent company reporting for its subsidiaries. Matched by EIA utility name.
ALIASES = [
    (r'^(metropolitan edison|pennsylvania electric|pennsylvania power|west penn power)', r'firstenergy pennsylvania'),
    (r'^avangrid', r'new york state elec|rochester gas|central maine power|united illuminating'),
]


def backup_counts(a):
    """Power Out Map reports positive counties only. Never infer zero coverage."""
    rows, stamp, count = {}, None, None
    for offset in range(0, 5000, 500):
        page = get_json(f'https://poweroutmap.com/api/v1/outages/counties?limit=500&offset={offset}')
        meta = page['meta']
        if offset == 0:
            stamp = meta['updated']
            count = int(page.get('count', meta.get('count', -1)))
            if not 0 < count <= 5000 or not -300 <= NOW - (epoch(stamp) or 0) <= 7200:
                raise ValueError('Empty, invalid or stale backup outage data')
        if meta['updated'] != stamp or len(page['data']) != min(500, count-offset):
            raise ValueError('Incomplete or mixed outage snapshots')
        for row in page['data']:
            f = str(row['fips']).zfill(5)
            out = int(row['customers_out'])
            if not re.fullmatch(r'[0-9]{5}', f) or f in rows or out <= 0:
                raise ValueError('Invalid county outage record')
            rows[f] = dict(out=out, served=int(row.get('customers') or 0), utils=[])
        if len(rows) == count:
            break
    data = dict(product='power-outages', version=1, generated=stamp, source='Power Out Map',
                source_url='https://poweroutmap.com/', counties=rows, utilities=[],
                coverage={f: [] for f in rows}, notice='Unlisted counties have unknown status.')
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out + '.tmp', 'w') as fh:
        json.dump(data, fh, separators=(',', ':'))
    os.replace(a.out + '.tmp', a.out)
    print(f'Power Out Map: {len(rows)} counties at {stamp}')


class PrimaryTimeout(BaseException):
    pass


def primary_timeout(signum, frame):
    raise PrimaryTimeout('ODIN collection time budget exceeded')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--territory', help='cached utility→counties file (rebuilt when missing or older than 45 days)')
    ap.add_argument('--samples', help='write a few raw records here')
    a = ap.parse_args()
    # Bound the entire primary path, including service areas, so it cannot exhaust
    # the Actions job before the independent backup gets a chance.
    old_handler = signal.signal(signal.SIGALRM, primary_timeout)
    signal.alarm(240)
    try:
        collect_primary(a)
        return
    except (Exception, PrimaryTimeout) as err:
        print(f'::warning::ODIN unavailable ({type(err).__name__}: {err}), trying Power Out Map', flush=True)
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, old_handler)
    backup_counts(a)


def collect_primary(a):
    # Check the source before downloading expensive territory metadata.
    utils = odin_status()
    if not utils or not any(u['active'] for u in utils):
        raise ValueError('No active ODIN utilities')
    idx, by_fips = county_index()
    terr, terr_year, eia_names, learned, t = None, None, {}, {}, {}
    if a.territory and os.path.exists(a.territory):
        try:
            t = json.load(open(a.territory))
            learned = t.get('learned') or {}
            if NOW - t.get('built', 0) < 45 * 86400 and t.get('utilities') and t.get('names'):
                terr, terr_year, eia_names = t['utilities'], t.get('year'), t['names']
        except Exception:
            t = {}
    if terr is None:
        terr, eia_names, terr_year, miss = eia_territory(idx)
        print(f'EIA-861 {terr_year}: {len(terr)} utilities, {miss} county names not matched')
        t = {'built': NOW}

    counties, unmatched, sample_areas = odin_counties(idx, by_fips)
    if not counties:
        raise ValueError('Missing ODIN records')
    coverage, no_terr = {}, []
    # counties each utility has reported outages in, kept between runs: a fallback service area
    for f, c in counties.items():
        for uid in c['utils']:
            if f not in learned.setdefault(uid, []):
                learned[uid].append(f)
    for u in utils:
        if not u['active']:
            continue
        fs = set(terr.get(u['eia']) or [])
        if not fs:
            for pat, target in ALIASES:
                if re.search(pat, u['name'], re.I):
                    for k, nm in eia_names.items():
                        if re.search(target, nm, re.I):
                            fs |= set(terr.get(k) or [])
        fs |= set(learned.get(u['eia']) or [])
        if not fs:
            no_terr.append(u['name'])
            continue
        for f in fs:
            coverage.setdefault(f, []).append(u['eia'])
    for f, c in counties.items():           # a county with a reported outage is covered by definition
        coverage.setdefault(f, [])
        for uid in c['utils']:
            if uid not in coverage[f]:
                coverage[f].append(uid)

    if a.territory:
        os.makedirs(os.path.dirname(os.path.abspath(a.territory)), exist_ok=True)
        json.dump({'built': t.get('built', NOW), 'year': terr_year, 'utilities': terr, 'names': eia_names, 'learned': learned},
                  open(a.territory, 'w'), separators=(',', ':'))
    gen = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    iso = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if t else None
    out = {'product': 'power-outages', 'version': 1, 'generated': gen,
           'source': 'ODIN, Outage Data Initiative Nationwide (Oak Ridge National Laboratory, U.S. DOE); service areas from EIA-861 ' + str(terr_year),
           'notice': 'Only utilities that share data with ODIN are included. Outside their service areas there is no outage data.',
           'active_hours': ACTIVE_H,
           'utilities': [dict(u, received=iso(u['received'])) for u in sorted(utils, key=lambda u: u['name'])],
           'counties': counties, 'coverage': {k: sorted(v) for k, v in sorted(coverage.items())},
           'diagnostics': {'unmatched_outage_counties': unmatched[:50], 'active_without_service_area': no_terr}}
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    tmp = a.out + '.tmp'
    json.dump(out, open(tmp, 'w'), separators=(',', ':'))
    os.replace(tmp, a.out)
    if a.samples:
        os.makedirs(a.samples, exist_ok=True)
        json.dump({'map_areas': sample_areas, 'status': utils[:5]}, open(os.path.join(a.samples, 'power-samples.json'), 'w'), indent=1, default=str)
    act = [u for u in utils if u['active']]
    print(f'{len(utils)} utilities ({len(act)} reported in the last {ACTIVE_H} h) · {len(counties)} counties with outages '
          f'({sum(c["out"] for c in counties.values())} customers) · {len(coverage)} counties covered · {len(unmatched)} unmatched · '
          f'{len(no_terr)} active utilities without an EIA service area: {", ".join(no_terr[:6])}')
    if not utils:
        sys.exit(1)


if __name__ == '__main__':
    main()
