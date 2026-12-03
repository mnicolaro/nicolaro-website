#!/usr/bin/env python3
"""Road closures for the CAT Assessment Wall (www.nicolaro.com/weather/cat/).

Run every 15 minutes by .github/workflows/road-closures.yml. Reads state DOT traveler-information feeds, keeps the
closures that are in effect now, labels each one by cause, and writes one GeoJSON file:

    cause   weather       storm / weather / natural hazard (flooding, snow & ice, slides, downed trees or wires, wildfire ...)
            construction  construction, maintenance, utility and bridge work
            incident      crashes, police / fire activity and anything else
    full    1 = the road, ramp or bridge is closed;  0 = lanes closed (kept only when the cause is weather)

Feeds that need no key (always on): California (Caltrans LCS), Texas (DriveTexas), Illinois (IDOT), New Jersey (511NJ).
Feeds that need a free developer key, read from environment variables that the workflow fills from GitHub Secrets;
a state stays off until its secret exists:
    NY_511_KEY  (511ny.org)   GA_511_KEY (511ga.org)   NC_DRIVENC_KEY (drivenc.gov)   FL_511_KEY (fl511.com)
    OHGO_KEY    (publicapi.ohgo.com)
    PA_RCRS_USER / PA_RCRS_PASS  (PennDOT RCRS data feed; credentials come after PennDOT approves the request form)

Keys never appear in the output: every error message is scrubbed before it is written.
Standard library only.
"""
import argparse, base64, hashlib, json, math, os, re, sys, time
import urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from xml.etree import ElementTree as ET

UA = 'nicolaro.com CAT Assessment Wall road-closure collector (+https://www.nicolaro.com/weather/cat/)'
NOW = time.time()
SECRETS = [v for k, v in os.environ.items() if re.search(r'(KEY|PASS|USER)$', k) and v and len(v) > 3]


RAW = {}


def seen(st, n=1):
    RAW[st] = RAW.get(st, 0) + n


def scrub(s):
    s = str(s)
    for v in SECRETS:
        s = s.replace(v, '***').replace(urllib.parse.quote(v, safe=''), '***')
    return re.sub(r'(key|api-key)=[^&\s]+', r'\1=***', s)[:240]


def get(url, headers=None, timeout=45, tries=3):
    h = {'User-Agent': UA, 'Accept': 'application/json, application/geo+json, application/xml, text/xml, */*'}
    h.update(headers or {})
    err = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            err = e
            if e.code in (400, 401, 403, 404):
                break
        except Exception as e:      # network / timeout
            err = e
        time.sleep(3 * (i + 1))
    raise RuntimeError(scrub(f'{type(err).__name__}: {err}'))


def get_json(url, **kw):
    return json.loads(get(url, **kw).decode('utf-8-sig'))


# ------------------------------------------------------------------ classification
STORM = re.compile(r"\b(flood\w*|high water|water (?:over|on|across) (?:the )?(?:road|roadway|highway)|wash(?:ed)? ?out|storm(?! ?(?:drain|sewer|water|pipe|inlet|basin|culvert))\w*|snow\w*|ice|icy|icing|"
                   r"winter weather|freez\w+|sleet|blizzard|(?:mud|rock|land|earth)\s?slides?|slides?|slip ?out|rock ?fall|fallen rocks?|debris flow|"
                   r"downed (?:trees?|power|utility|utilities|lines?|wires?|poles?)|trees? (?:down|in (?:the )?wires?|on (?:the )?road(?:way)?|fallen)|fallen trees?|"
                   r"(?:power )?lines? down|wires? down|poles? down|high winds?|wind damage|wild ?fire|brush fire|forest fire|grass fire|vegetation fire|smoke|"
                   r"hurricane|tropical storm|sinkhole|avalanche|dust storm|blowing dust|weather|erosion|evacuat\w+|winter closure|seasonal closure|"
                   r"snow closure|chain control)\b", re.I)
CONSTR = re.compile(r"construction|road ?work|maintenance|paving|resurfac|repav|(?:bridge|deck|joint|culvert|drainage|guardrail|sign|signal|pipe|sewer|water main|gas main) "
                    r"(?:work|repair|replacement|installation|inspection|painting|rehab\w*)|utility work|utility|work zone|striping|milling|patching|sweeping|mowing|"
                    r"tree (?:trimming|removal|work)|inspection|rehabilitation|widening|repairs?\b|reconstruct\w*|improvement|project|crews?\b|contractor|"
                    r"install\w*|sign structure|excavation|demolition|survey(?:ing)? work|testing|pole work|cable work|fiber", re.I)
FULL = re.compile(r"all lanes (?:are |will be |remain )?(?:closed|blocked)|\b(?:road|roadway|highway|bridge|ramp|street|route|interstate|exit|entrance|"
                  r"tunnel|connector|on-ramp|off-ramp|freeway|expressway|turnpike|parkway)s?\s+(?:is |are |will be |remains? |has been )?(?:fully )?closed|"
                  r"closed in (?:both|all) directions|both directions (?:are )?closed|full(?:y)? clos\w+|full closure|total closure|road closure|"
                  r"closed to (?:all )?(?:through )?traffic|impassable|road closed", re.I)
CLOSED = re.compile(r"\bclos(?:ed|ure|ures|ing)\b|impassable|blocked", re.I)


def cause_of(text, default):
    t = text or ''
    if STORM.search(t):
        return 'weather'
    if CONSTR.search(t):
        return 'construction'
    return default


NOT_ROAD = re.compile(r"^\W*(?:the )?(?:rest area|welcome center|visitor center|weigh station|truck parking|park(?:ing)? and ride|scenic overlook)s?\b|"
                      r"\b(?:rest area|welcome center|visitor center|weigh station)s? (?:is |are )?closed", re.I)


def keep(cause, full):
    """Full closures of any cause; lane closures only when weather-related."""
    return bool(full) or cause == 'weather'


# ------------------------------------------------------------------ geometry
def r5(v):
    return round(float(v), 5)


def ok_ll(lon, lat):
    try:
        lon, lat = float(lon), float(lat)
    except (TypeError, ValueError):
        return False
    return -180 <= lon <= -60 and 15 <= lat <= 72 and not (lon == 0 and lat == 0)


def dist_km(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * 111.32 * k, (a[1] - b[1]) * 110.57)


def rdp(pts, eps=0.00025):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy) or 1e-12
    i_max, d_max = 0, -1
    for i in range(1, len(pts) - 1):
        d = abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / n
        if d > d_max:
            i_max, d_max = i, d
    if d_max <= eps:
        return [a, b]
    return rdp(pts[:i_max + 1], eps)[:-1] + rdp(pts[i_max:], eps)


def clean_line(coords):
    pts = [[r5(c[0]), r5(c[1])] for c in coords if c and len(c) >= 2 and ok_ll(c[0], c[1])]
    out = []
    for p in pts:
        if not out or p != out[-1]:
            out.append(p)
    out = rdp(out)
    if len(out) > 400:
        step = math.ceil(len(out) / 400)
        out = out[::step] + [out[-1]]
    return out


def decode_polyline(s):
    """Google encoded polyline → [[lon, lat], ...]"""
    coords, i, lat, lon = [], 0, 0, 0
    try:
        while i < len(s):
            vals = []
            for _ in range(2):
                shift = res = 0
                while True:
                    b = ord(s[i]) - 63
                    i += 1
                    res |= (b & 0x1f) << shift
                    shift += 5
                    if b < 0x20:
                        break
                vals.append(~(res >> 1) if res & 1 else res >> 1)
            lat += vals[0]
            lon += vals[1]
            coords.append([lon / 1e5, lat / 1e5])
    except IndexError:
        pass
    return coords


def iso(t):
    """epoch seconds/ms, ISO string or ArcGIS date → ISO-8601 UTC (or None)"""
    if t in (None, '', 0):
        return None
    try:
        if isinstance(t, (int, float)) or re.fullmatch(r'-?\d+(\.\d+)?', str(t)):
            v = float(t)
            if v > 1e11:
                v /= 1000
            if v > 4e9 or v <= 0:          # 2999-12-31 means "indefinite"
                return None
            return datetime.fromtimestamp(v, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        s = str(t).strip()
        m = re.match(r'(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?', s)
        if m and not re.search(r'(Z|[+-]\d{2}:?\d{2})$', s):
            return f'{m.group(1)}T{m.group(2)}{m.group(3) or ":00"}'   # local time as published, no zone
        return datetime.fromisoformat(s.replace('Z', '+00:00')).astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    except Exception:
        return None


def epoch(t):
    s = iso(t)
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp() if s.endswith('Z') else None
    except Exception:
        return None


def active(start, end, slack_h=0.0):
    a, b = epoch(start), epoch(end)
    if a and a > NOW + slack_h * 3600:
        return False
    if b and b < NOW:
        return False
    return True


def clip(s, n=300):
    s = re.sub(r'\s+', ' ', str(s or '')).strip()
    return s if len(s) <= n else s[:n - 1].rstrip() + '…'


def feature(st, rid, src, cause, full, road='', desc='', lon=None, lat=None, line=None, start=None, end=None, upd=None,
            dir='', county='', sub=''):
    geom = None
    at = None
    if line:
        pts = clean_line(line)
        if len(pts) >= 2:
            geom = {'type': 'LineString', 'coordinates': pts}
            at = pts[len(pts) // 2]
    if not geom:
        if not ok_ll(lon, lat):
            return None
        at = [r5(lon), r5(lat)]
        geom = {'type': 'Point', 'coordinates': at}
    return {'type': 'Feature', 'geometry': geom, 'properties': {
        'id': f'{st}:{rid}', 'st': st, 'cause': cause, 'full': 1 if full else 0, 'road': clip(road, 80), 'dir': clip(dir, 40),
        'county': clip(county, 40), 'sub': clip(sub, 60), 'desc': clip(desc), 'start': iso(start), 'end': iso(end), 'upd': iso(upd),
        'src': src, 'at': at}}


def straight(a, b, max_km=25):
    """two end points of a closure → a straight segment when short enough to be a fair sketch, else None"""
    if ok_ll(*a) and ok_ll(*b) and 0.05 < dist_km(a, b) <= max_km:
        return [a, b]
    return None


def truthy(v):
    return v is True or str(v).strip().lower() in ('true', 't', 'y', 'yes', '1')


# ------------------------------------------------------------------ California: Caltrans Lane Closure System (public, 5-minute files)
def src_ca(samples):
    out, errs, n_ok = [], [], 0
    def one(d):
        return d, get_json(f'https://cwwp2.dot.ca.gov/data/d{d}/lcs/lcsStatusD{d:02d}.json', timeout=60)
    with ThreadPoolExecutor(6) as ex:
        futs = [ex.submit(one, d) for d in range(1, 13)]
        for f in futs:
            try:
                d, j = f.result()
            except Exception as e:
                errs.append(scrub(e))
                continue
            n_ok += 1
            rows = j.get('data', j) if isinstance(j, dict) else j
            for row in rows or []:
                L = row.get('lcs', row) if isinstance(row, dict) else None
                if not isinstance(L, dict):
                    continue
                seen('CA')
                samples.setdefault('CA', []).append(L) if len(samples.get('CA', [])) < 3 else None
                c = L.get('closure') or {}
                loc = L.get('location') or {}
                bg, en = loc.get('begin') or {}, loc.get('end') or {}
                if str(c.get('typeOfClosure', '')).lower() != 'full':
                    continue
                if truthy((c.get('code1098') or {}).get('isCode1098')) or truthy((c.get('code1022') or {}).get('isCode1022')):
                    continue
                ts = c.get('closureTimestamp') or {}
                started = truthy((c.get('code1097') or {}).get('isCode1097'))
                end_ep = None if truthy(c.get('isClosureEndIndefinite')) else ts.get('closureEndEpoch')
                if not started and not active(ts.get('closureStartEpoch'), end_ep):
                    continue
                if end_ep and epoch(end_ep) and epoch(end_ep) < NOW - 3600:
                    continue
                work, fac = str(c.get('typeOfWork') or ''), str(c.get('facility') or '')
                cause = cause_of(work, 'incident' if re.search(r'emergenc|incident|collision|accident', work, re.I) else 'construction')
                a = [bg.get('beginLongitude'), bg.get('beginLatitude')]
                b = [en.get('endLongitude'), en.get('endLatitude')]
                try:
                    a, b = [float(a[0]), float(a[1])], [float(b[0]), float(b[1])]
                except (TypeError, ValueError):
                    continue
                road = ' '.join(x for x in [str(bg.get('beginRoute') or ''), fac if fac.lower() != 'mainline' else ''] if x)
                desc = f"{fac or 'Road'} full closure: {bg.get('beginLocationName') or ''}" + \
                       (f" to {en.get('endLocationName')}" if en.get('endLocationName') and en.get('endLocationName') != bg.get('beginLocationName') else '') + \
                       (f". {work}" if work else '') + ('. Planned until further notice' if truthy(c.get('isClosureEndIndefinite')) else '')
                ft = feature('CA', f"{c.get('closureID', '')}-{c.get('logNumber', '')}-{d}", 'Caltrans Lane Closure System', cause, True, road, desc,
                             a[0], a[1], straight(a, b), ts.get('closureStartEpoch'), end_ep, (L.get('recordTimestamp') or {}).get('recordEpoch'),
                             loc.get('travelFlowDirection') or '', bg.get('beginCounty') or '', work)
                if ft:
                    out.append(ft)
    if not n_ok:
        raise RuntimeError('; '.join(errs[:2]) or 'no district files')
    return out, (f'{12 - n_ok} of 12 district files unavailable' if n_ok < 12 else None)


# ------------------------------------------------------------------ Texas: DriveTexas road conditions (public ArcGIS, 15-minute)
TX_CODE = {'A': 'Accident', 'C': 'Construction', 'D': 'Damage', 'F': 'Flooding', 'I': 'Ice/Snow', 'O': 'Other', 'Z': 'Closed'}


def arcgis_all(base, where='1=1', fields='*', page=1000):
    feats, off = [], 0
    while True:
        q = urllib.parse.urlencode({'where': where, 'outFields': fields, 'outSR': 4326, 'geometryPrecision': 5, 'resultOffset': off,
                                    'resultRecordCount': page, 'returnGeometry': 'true', 'f': 'json'})
        j = get_json(f'{base}/query?{q}', timeout=60)
        if 'error' in j:
            raise RuntimeError(scrub(j['error'].get('message', 'ArcGIS error')))
        fs = [esri_to_geojson(f) for f in j.get('features') or []]
        feats += fs
        more = j.get('exceededTransferLimit') or (j.get('properties') or {}).get('exceededTransferLimit')
        if not fs or (len(fs) < page and not more):
            break
        off += len(fs)
        if off > 20000:
            break
    return feats


def esri_to_geojson(f):
    if 'properties' in f:
        return f
    g, geom = f.get('geometry') or {}, None
    if 'paths' in g:
        paths = [p for p in g['paths'] if p]
        geom = {'type': 'LineString', 'coordinates': paths[0]} if len(paths) == 1 else {'type': 'MultiLineString', 'coordinates': paths} if paths else None
    elif 'x' in g and 'y' in g and g['x'] is not None:
        geom = {'type': 'Point', 'coordinates': [g['x'], g['y']]}
    elif 'points' in g and g['points']:
        geom = {'type': 'Point', 'coordinates': g['points'][0]}
    return {'type': 'Feature', 'geometry': geom, 'properties': f.get('attributes') or {}}


def src_tx(samples):
    """DriveTexas_Lines/Points were the public copies of DriveTexas; HCRS_CC ("HCRS Current Conditions") has the same fields.
    All are read and merged; old records drop out through their end dates. A note is added when the newest record is over a week old."""
    out, newest, keys = [], 0, set()
    base = 'https://services.arcgis.com/KTcxiTD9dsQw4r7Z/ArcGIS/rest/services'
    for svc, lyr in (('DriveTexas_Lines', 0), ('DriveTexas_Points', 0), ('HCRS_CC', 1), ('HCRS_CC', 0)):
        try:
            feats = arcgis_all(f'{base}/{svc}/FeatureServer/{lyr}', where="CNSTRNT_TYPE_CD IN ('A','C','D','F','I','O','Z')")
        except Exception as e:
            samples.setdefault('TX-errors', []).append(f'{svc}/{lyr}: {scrub(e)}')
            continue
        samples.setdefault('TX-counts', {})[f'{svc}/{lyr}'] = len(feats)
        for f in feats:
            p0 = f.get('properties') or {}
            k = (p0.get('CNSTRNT_TYPE_CD'), p0.get('RTE_NM'), p0.get('COND_LMT_FROM_DSCR'), p0.get('COND_LMT_TO_DSCR'), p0.get('COND_START_TS'), p0.get('COND_DSCR'))
            if k in keys:
                continue
            keys.add(k)
            newest = max(newest, epoch(p0.get('COND_START_TS')) or 0)
            p = f.get('properties') or {}
            seen('TX')
            if len(samples.setdefault('TX', [])) < 4:
                samples['TX'].append(f)
            code = str(p.get('CNSTRNT_TYPE_CD') or '')
            desc = str(p.get('COND_DSCR') or '')
            if not active(p.get('COND_START_TS'), p.get('COND_END_TS')):
                continue
            full = code == 'Z' or bool(FULL.search(desc))
            if code in ('F', 'I'):
                cause = 'weather'
                if not (full or CLOSED.search(desc) or re.search(r'high water|barricad', desc, re.I)):
                    continue        # a road condition (e.g. icy patches), not a closure
            elif code == 'C':
                cause = 'construction' if not STORM.search(desc) else 'weather'
            elif code == 'A':
                cause = 'incident'
            else:                   # D, O, Z
                cause = cause_of(desc, 'construction' if CONSTR.search(desc) else 'incident')
            if not keep(cause, full):
                continue
            g = f.get('geometry') or {}
            line, lon, lat = None, None, None
            if g.get('type') == 'LineString':
                line = g['coordinates']
            elif g.get('type') == 'MultiLineString':
                line = max(g['coordinates'], key=len) if g['coordinates'] else None
            elif g.get('type') == 'Point':
                lon, lat = g['coordinates'][:2]
            if line and not lon:
                lon, lat = line[0][:2]
            frm, to = p.get('COND_LMT_FROM_DSCR') or '', p.get('COND_LMT_TO_DSCR') or ''
            road = p.get('RDWAY_NM') or p.get('RTE_NM') or ''
            text = desc or ' '.join(x for x in [TX_CODE.get(code, ''), frm and f'from {frm}', to and f'to {to}'] if x)
            rid = p.get('GLOBALID') or f"{svc}-{lyr}-{p.get('OBJECTID') or p.get('OBJECTID_1')}"
            ft = feature('TX', rid, 'TxDOT DriveTexas', cause, full, road, text, lon, lat, line,
                         p.get('COND_START_TS'), p.get('COND_END_TS'), None, p.get('TRVL_DRCT_CD') or '', '', TX_CODE.get(code, code))
            if ft:
                out.append(ft)
    if not keys and samples.get('TX-errors'):
        raise RuntimeError('; '.join(samples['TX-errors'])[:240])
    warn = None
    if not keys:
        warn = 'TxDOT public condition layers are empty'
    elif NOW - newest > 7 * 86400:
        warn = 'TxDOT public condition layers look stale (newest entry ' + datetime.fromtimestamp(newest, timezone.utc).strftime('%Y-%m-%d') + ')'
        if NOW - newest > 30 * 86400:
            out = []        # a frozen copy: nothing in it can be trusted as in effect now
    return out, warn


# ------------------------------------------------------------------ Illinois: IDOT road closures (public ArcGIS)
def src_il(samples):
    out = []
    for f in arcgis_all('https://services2.arcgis.com/aIrBD8yn1TDTEXoz/ArcGIS/rest/services/ClosureIncidents/FeatureServer/0'):
        p = f.get('properties') or {}
        seen('IL')
        if len(samples.setdefault('IL', [])) < 3:
            samples['IL'].append(f)
        if not active(p.get('StartDate'), p.get('EndDate')):
            continue
        ctype, ktype = str(p.get('ConstructionType') or ''), str(p.get('ClosureType') or '')
        text = ' '.join(str(p.get(k) or '') for k in ('ConstructionType', 'ClosureType', 'Location', 'DetourRoute'))
        full = not re.search(r'\blane|shoulder|partial|alternat|flagg', ktype, re.I)
        cause = cause_of(text, 'construction' if (ctype or CONSTR.search(text)) else 'incident')
        if not keep(cause, full):
            continue
        g = f.get('geometry') or {}
        if g.get('type') != 'Point':
            continue
        loc = p.get('Location') or ''
        desc = '. '.join(x for x in [loc, ktype and f'{ktype} closure' if 'clos' not in ktype.lower() else ktype, ctype,
                                      p.get('DetourRoute') and f"Detour: {p.get('DetourRoute')}", p.get('NearTown') and f"Near {p.get('NearTown')}"] if x)
        ft = feature('IL', p.get('ID') or p.get('OBJECTID'), 'IDOT road closures', cause, full, p.get('St_Name') or '', desc,
                     g['coordinates'][0], g['coordinates'][1], None, p.get('StartDate'), p.get('EndDate'), None, p.get('Direction') or '',
                     p.get('County') or '', ctype or ktype)
        if ft:
            out.append(ft)
    return out, None


# ------------------------------------------------------------------ New Jersey: 511NJ active events RSS (public)
NJ_BOX = (-75.7, 38.8, -73.8, 41.4)


def local(tag):
    return tag.rsplit('}', 1)[-1].split(':')[-1].lower()


def src_nj(samples):
    raw = get('https://511nj.org/client/rest/rss/RSSAllNJActiveEvents', timeout=60)
    root = ET.fromstring(raw)
    out = []
    for it in root.iter():
        if local(it.tag) != 'item':
            continue
        kv = {}
        for ch in it.iter():
            if ch is it:
                continue
            k = local(ch.tag)
            if ch.text and ch.text.strip():
                kv.setdefault(k, ch.text.strip())
        seen('NJ')
        if len(samples.setdefault('NJ', [])) < 4:
            samples['NJ'].append(kv)
        lat = lon = None
        if kv.get('point'):
            try:
                lat, lon = [float(x) for x in kv['point'].replace(',', ' ').split()[:2]]
            except ValueError:
                pass
        if lat is None:
            for a, b in (('lat', 'long'), ('lat', 'lon'), ('latitude', 'longitude'), ('lat', 'lng')):
                if a in kv and b in kv:
                    try:
                        lat, lon = float(kv[a]), float(kv[b])
                        break
                    except ValueError:
                        pass
        if lat is None:     # unlabeled decimals: pick the pair that falls in or near New Jersey
            nums = [float(x) for x in re.findall(r'-?\d{2,3}\.\d{3,}', ' '.join(kv.values()))]
            for i in range(len(nums) - 1):
                for la, lo in ((nums[i], nums[i + 1]), (nums[i + 1], nums[i])):
                    if NJ_BOX[1] <= la <= NJ_BOX[3] and NJ_BOX[0] <= lo <= NJ_BOX[2]:
                        lat, lon = la, lo
                        break
                if lat is not None:
                    break
        title, descr = kv.get('title', ''), kv.get('description', '')
        text = f'{title}. {descr}'
        if not CLOSED.search(text) or re.search(r'all lanes (?:are )?open', text, re.I) and not FULL.search(text):
            continue
        on, w0, w1 = nj_window(descr)
        if not on:
            continue
        full = bool(FULL.search(text))
        etype = title.split(':', 1)[1].strip() if ':' in title else ''
        cause = cause_of(text, 'construction' if re.search(r'construction|roadwork|maintenance', etype, re.I) else 'incident')
        if not keep(cause, full):
            continue
        road = title.split(':', 1)[0].strip()
        rid = kv.get('guid') or kv.get('link') or f'{road}|{etype}|{lat}|{lon}'
        ft = feature('NJ', re.sub(r'\W+', '', rid)[-40:], '511NJ', cause, full, road, descr or title, lon, lat, None, w0, w1,
                     kv.get('pubdate') and _rfc822(kv['pubdate']), '', '', etype)
        if ft:
            out.append(ft)
    return out, None


MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december'


def nj_window(text):
    """511NJ planned work reads like "Thursday December 3rd, 2026 thru Friday December 4th, 2026, 08:00 PM thru 05:00 AM".
    Returns (in effect now?, first start, last end) in New Jersey time. Text without dates (incidents) is in effect."""
    from zoneinfo import ZoneInfo
    from datetime import timedelta
    tz = ZoneInfo('America/New_York')
    ds = re.findall(rf'({MONTHS})\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s+(\d{{4}})', text, re.I)
    if not ds:
        return True, None, None
    def day(m, d, y):
        return datetime.strptime(f'{m} {d} {y}', '%B %d %Y').date()
    d0, d1 = day(*ds[0]), day(*ds[-1])
    tm = re.search(r'(\d{1,2}:\d{2}\s*[AP]M)\s+thru\s+(\d{1,2}:\d{2}\s*[AP]M)', text, re.I)
    now = datetime.now(tz)
    if not tm:
        a = datetime.combine(d0, datetime.min.time(), tz)
        b = datetime.combine(d1, datetime.max.time(), tz)
        return a <= now <= b, a.timestamp(), b.timestamp()
    t0 = datetime.strptime(tm.group(1).upper().replace(' ', ''), '%I:%M%p').time()
    t1 = datetime.strptime(tm.group(2).upper().replace(' ', ''), '%I:%M%p').time()
    overnight = t1 <= t0
    first = datetime.combine(d0, t0, tz)
    last = datetime.combine(d1 + timedelta(days=1 if overnight and d1 == d0 else 0), t1, tz)
    if not (first <= now <= last):
        return False, first.timestamp(), last.timestamp()
    # within the date range: is a nightly / daily window open now?
    for back in (0, 1):
        dd = now.date() - timedelta(days=back)
        if dd < d0 or dd > d1:
            continue
        a = datetime.combine(dd, t0, tz)
        b = datetime.combine(dd + timedelta(days=1 if overnight else 0), t1, tz)
        if a <= now <= b:
            return True, first.timestamp(), last.timestamp()
    return False, first.timestamp(), last.timestamp()


def _rfc822(s):
    from email.utils import parsedate_to_datetime
    try:
        return parsedate_to_datetime(s).timestamp()
    except Exception:
        return None


# ------------------------------------------------------------------ 511 systems on the shared IBI platform (key required)
IBI = {'NY': ('https://511ny.org', 'NY_511_KEY', '511NY'), 'GA': ('https://511ga.org', 'GA_511_KEY', '511GA'),
       'NC': ('https://www.drivenc.gov', 'NC_DRIVENC_KEY', 'DriveNC (NCDOT)'), 'FL': ('https://fl511.com', 'FL_511_KEY', 'FL511')}


def src_ibi(st, samples):
    base, env, name = IBI[st]
    key = os.environ.get(env, '').strip()
    j = get_json(f'{base}/api/v2/get/event?key={urllib.parse.quote(key)}&format=json', timeout=60)
    if isinstance(j, dict):
        j = j.get('events') or j.get('Events') or j.get('data') or []
    out = []
    for e in j:
        if not isinstance(e, dict):
            continue
        seen(st)
        if len(samples.setdefault(st, [])) < 3:
            samples[st].append({k: v for k, v in e.items() if k not in ('EncodedPolyline', 'DetourPolyline')})
        et, sub, orig = str(e.get('EventType') or ''), str(e.get('EventSubType') or ''), str(e.get('OriginalEventType') or '')
        lanes, desc = str(e.get('LanesAffected') or ''), str(e.get('Description') or '')
        if NOT_ROAD.search(desc):
            continue
        text = ' '.join([sub, orig, desc, lanes, str(e.get('Comment') or '')])
        full = truthy(e.get('IsFullClosure')) or et.lower() == 'closures' or bool(FULL.search(lanes + ' ' + desc))
        if not full and not CLOSED.search(lanes + ' ' + desc):
            continue
        default = 'construction' if re.search(r'roadwork|construction|maintenance', et + ' ' + orig, re.I) else 'incident'
        cause = cause_of(sub + ' ' + orig + ' ' + desc, default)
        if not keep(cause, full):
            continue
        if not active(e.get('StartDate'), e.get('PlannedEndDate')):
            continue
        line = decode_polyline(e['EncodedPolyline']) if e.get('EncodedPolyline') else None
        if not line and e.get('LatitudeSecondary') and e.get('LongitudeSecondary'):
            line = straight([e.get('Longitude'), e.get('Latitude')], [e.get('LongitudeSecondary'), e.get('LatitudeSecondary')])
        ft = feature(st, e.get('ID'), name, cause, full, e.get('RoadwayName') or '', desc, e.get('Longitude'), e.get('Latitude'), line,
                     e.get('StartDate'), e.get('PlannedEndDate'), e.get('LastUpdated'), e.get('DirectionOfTravel') or '', e.get('County') or '',
                     sub or orig or et)
        if ft:
            out.append(ft)
    return out, None


# ------------------------------------------------------------------ Ohio: OHGO public API (key required)
def local_utc(t, zone='America/New_York'):
    """'2026-12-02T07:00:00' published in local time → epoch seconds"""
    from zoneinfo import ZoneInfo
    if not t:
        return None
    try:
        d = datetime.fromisoformat(str(t).replace('Z', '+00:00'))
        if d.tzinfo is None:
            d = d.replace(tzinfo=ZoneInfo(zone))
        return d.timestamp()
    except ValueError:
        return None


def daily_window_open(text, zone='America/New_York'):
    """'... between 07:00 AM and 04:00 PM' → is that daily window open now? (no window → True)"""
    from zoneinfo import ZoneInfo
    m = re.search(r'between (\d{1,2}:\d{2}\s*[AP]M) and (\d{1,2}:\d{2}\s*[AP]M)', text, re.I)
    if not m:
        return True
    t0 = datetime.strptime(m.group(1).upper().replace(' ', ''), '%I:%M%p').time()
    t1 = datetime.strptime(m.group(2).upper().replace(' ', ''), '%I:%M%p').time()
    now = datetime.now(ZoneInfo(zone)).time()
    if (t0.hour, t0.minute) == (0, 0) and t1 >= datetime.strptime('11:58PM', '%I:%M%p').time():
        return True
    return t0 <= now <= t1 if t0 < t1 else (now >= t0 or now <= t1)


def src_oh(samples):
    key = os.environ.get('OHGO_KEY', '').strip()
    out, dup = [], set()
    for ep, default in (('incidents', 'incident'), ('construction', 'construction')):
        j = get_json(f'https://publicapi.ohgo.com/api/v1/{ep}?page-all=true&api-key={urllib.parse.quote(key)}', timeout=60)
        rows = j.get('results', j) if isinstance(j, dict) else j
        for e in rows or []:
            if not isinstance(e, dict):
                continue
            seen('OH')
            if len(samples.setdefault('OH-' + ep, [])) < 3:
                samples['OH-' + ep].append(e)
            status = ' '.join(str(e.get(k) or '') for k in ('roadStatus', 'category', 'status'))
            rc = e.get('roadClosureDetails') or {}
            desc = str(e.get('description') or '')
            text = f"{status} {desc} {json.dumps(rc) if rc else ''}"
            full = bool(re.search(r'\bclosed\b', status, re.I)) and not re.search(r'lane|shoulder|ramp restrict', status, re.I) or bool(FULL.search(desc))
            if not full and not CLOSED.search(text):
                continue
            cause = cause_of(f"{e.get('category') or ''} {desc}", default)
            if not keep(cause, full):
                continue
            a, b = local_utc(e.get('startDate')), local_utc(e.get('endDate'))
            if (a and a > NOW) or (b and b < NOW) or not daily_window_open(desc):
                continue
            k = (re.sub(r'\W+', '', desc.lower())[:120], e.get('routeName'))
            if k in dup:
                continue
            dup.add(k)
            line = None
            for wz in e.get('workZones') or []:
                pl = wz.get('polyline') if isinstance(wz, dict) else None
                if pl and len(pl) >= 2 and (not line or len(pl) > len(line)):
                    line = pl
            ft = feature('OH', f"{ep[0]}{e.get('id')}", 'OHGO (ODOT)', cause, full, e.get('routeName') or e.get('location') or '', desc or e.get('location') or '',
                         e.get('longitude'), e.get('latitude'), line, a, b, e.get('lastUpdated'),
                         e.get('direction') or '', e.get('county') or '', e.get('category') or ep)
            if ft:
                out.append(ft)
    return out, None


# ------------------------------------------------------------------ Pennsylvania: PennDOT RCRS liveEvents (approved credentials required)
PA_WEATHER = {'winter weather', 'flooding', 'downed tree', 'downed tree in wires', 'downed utility'}
PA_WORK = {'roadwork', 'moving roadwork', 'utility work'}


def _ll(s):
    try:
        lat, lon = [float(x) for x in str(s).split(',')[:2]]
        return [lon, lat]
    except Exception:
        return None


def src_pa(samples):
    tok = base64.b64encode(f"{os.environ.get('PA_RCRS_USER', '')}:{os.environ.get('PA_RCRS_PASS', '')}".encode()).decode()
    j = get_json('https://eventsdata.dot.pa.gov/liveEvents', headers={'Authorization': 'Basic ' + tok}, timeout=60)
    if isinstance(j, dict):
        j = j.get('Events') or j.get('events') or j.get('data') or []
    out = []
    for e in j:
        if not isinstance(e, dict):
            continue
        seen('PA')
        if len(samples.setdefault('PA', [])) < 3:
            samples['PA'].append(e)
        if e.get('ActualDateTimeOpened'):
            continue
        ls, et, desc = str(e.get('LaneStatus') or '').lower(), str(e.get('EventType') or '').lower(), str(e.get('Description') or '')
        full = ls in ('closed', 'ramp closure', 'no entry access')
        if not full and ls not in ('lane restriction',):
            continue
        cause = 'weather' if et in PA_WEATHER else 'construction' if et in PA_WORK else cause_of(f'{et} {desc}', 'incident')
        if not keep(cause, full):
            continue
        a, b, c = _ll(e.get('FromLocLatLong')), _ll(e.get('ToLocLatLong')), _ll(e.get('IncidentLocLatLong'))
        pt = c or a or b
        if not pt:
            continue
        ft = feature('PA', e.get('EventID') or e.get('EventId') or e.get('ID') or hashlib.sha1(desc.encode()).hexdigest()[:12], 'PennDOT 511PA (RCRS)', cause, full, e.get('Facility') or '',
                     desc, pt[0], pt[1], straight(a, b) if a and b else None, e.get('DateTimeEventOccurs'), None, e.get('LastUpdate'),
                     e.get('Direction') or '', e.get('CountyName') or '', e.get('EventType') or '')
        if ft:
            out.append(ft)
    return out, None


# ------------------------------------------------------------------ driver
SOURCES = [
    # state, label, needs (None = public), function
    ('CA', 'Caltrans Lane Closure System', None, src_ca),
    ('TX', 'TxDOT DriveTexas', None, src_tx),
    ('IL', 'IDOT road closures', None, src_il),
    ('NJ', '511NJ', None, src_nj),
    ('NY', '511NY', ['NY_511_KEY'], lambda s: src_ibi('NY', s)),
    ('GA', '511GA', ['GA_511_KEY'], lambda s: src_ibi('GA', s)),
    ('NC', 'DriveNC (NCDOT)', ['NC_DRIVENC_KEY'], lambda s: src_ibi('NC', s)),
    ('FL', 'FL511', ['FL_511_KEY'], lambda s: src_ibi('FL', s)),
    ('OH', 'OHGO (ODOT)', ['OHGO_KEY'], src_oh),
    ('PA', 'PennDOT 511PA (RCRS)', ['PA_RCRS_USER', 'PA_RCRS_PASS'], src_pa),
]
NEEDS = {'NY': 'Free 511NY developer key', 'GA': 'Free 511GA developer key', 'NC': 'Free DriveNC developer key', 'FL': 'Free FL511 developer key',
         'OH': 'Free OHGO API key', 'PA': 'PennDOT data-feed credentials (request form)'}


def run(st, label, needs, fn):
    t0 = time.time()
    if needs and not all(os.environ.get(k, '').strip() for k in needs):
        return st, [], {'name': label, 'ok': None, 'count': 0, 'needs': NEEDS[st]}, {}
    samples = {}
    try:
        feats, warn = fn(samples)
        info = {'name': label, 'ok': True, 'count': len(feats), 'records': RAW.get(st, 0), 'secs': round(time.time() - t0, 1)}
        if warn:
            info['warning'] = warn
        return st, feats, info, samples
    except Exception as e:
        return st, [], {'name': label, 'ok': False, 'count': 0, 'error': scrub(e)}, samples


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--previous', help='last published file; a state whose feed fails keeps its previous closures for up to 2 hours')
    ap.add_argument('--samples', help='write a few raw records per feed here (for checking feed formats)')
    ap.add_argument('--only', help='comma-separated states')
    a = ap.parse_args()
    only = set(a.only.upper().split(',')) if a.only else None
    srcs = [s for s in SOURCES if not only or s[0] in only]
    with ThreadPoolExecutor(len(srcs)) as ex:
        results = list(ex.map(lambda s: run(*s), srcs))
    prev = {}
    if a.previous and os.path.exists(a.previous):
        try:
            pj = json.load(open(a.previous))
            for f in pj.get('features', []):
                prev.setdefault(f['properties']['st'], []).append(f)
            prev_states = pj.get('states', {})
        except Exception:
            prev_states = {}
    else:
        prev_states = {}
    feats, states, all_samples = [], {}, {}
    gen = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    for st, fs, info, smp in results:
        all_samples.update(smp)
        if info['ok'] is False and prev.get(st):
            last_ok = (prev_states.get(st) or {}).get('time')
            age = NOW - (epoch(last_ok) or 0) if last_ok else 1e9
            if age < 2 * 3600:
                fs = prev[st]
                info['kept_previous'] = True
                info['time'] = last_ok
        if info['ok']:
            info['time'] = gen
        ids = set()
        for f in fs:
            k = f['properties']['id']
            if k in ids:
                continue
            ids.add(k)
            feats.append(f)
        info['count'] = len(ids)
        states[st] = info
    feats.sort(key=lambda f: (f['properties']['st'], f['properties']['cause'], f['properties']['id']))
    out = {'type': 'FeatureCollection', 'product': 'road-closures', 'version': 1, 'generated': gen,
           'notice': 'State DOT traveler information. Closures change quickly; confirm with the state 511 service before travel.',
           'causes': {'weather': 'Storm / weather related', 'construction': 'Construction / maintenance', 'incident': 'Incident / other'},
           'states': states, 'features': feats}
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    tmp = a.out + '.tmp'
    with open(tmp, 'w') as fh:
        json.dump(out, fh, separators=(',', ':'))
    os.replace(tmp, a.out)
    if a.samples:
        os.makedirs(a.samples, exist_ok=True)
        with open(os.path.join(a.samples, 'samples.json'), 'w') as fh:
            json.dump(all_samples, fh, indent=1, default=str)
    by = {}
    for f in feats:
        p = f['properties']
        by.setdefault(p['st'], {}).setdefault(p['cause'], 0)
        by[p['st']][p['cause']] += 1
    for st, info in states.items():
        print(f"{st:3} {('ok' if info['ok'] else 'off' if info['ok'] is None else 'FAIL'):4} {info['count']:5}  {by.get(st, {})}  "
              f"{info.get('error') or info.get('needs') or info.get('warning') or ''}")
    print(f'{len(feats)} closures, {os.path.getsize(a.out) / 1024:.0f} KB')
    if not any(i['ok'] for i in states.values()):
        sys.exit(1)


if __name__ == '__main__':
    main()
