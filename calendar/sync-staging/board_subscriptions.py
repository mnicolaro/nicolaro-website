"""Optional read-only iCalendar feed expansion on the owner's Mac."""
import json
import urllib.parse
import urllib.request
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

MAX_FEED = 12_000_000
MAX_EVENTS = 5000
REFRESH_SECONDS = 1800

def require_dependencies():
    import icalendar
    import recurring_ical_events
    return icalendar, recurring_ical_events

def month_shift(day, n):
    m = day.year * 12 + day.month - 1 + n
    return date(m // 12, m % 12 + 1, 1)

def feed_url(raw):
    raw = raw.strip()
    if raw.lower().startswith("webcal://"):
        raw = "https://" + raw[len("webcal://"):]
    parsed = urllib.parse.urlsplit(raw)
    # Match the original board's Google embed-to-iCal conversion.
    if parsed.hostname == "calendar.google.com" and parsed.path.rstrip("/") == "/calendar/embed":
        src = urllib.parse.parse_qs(parsed.query).get("src", [""])[0]
        if src:
            raw = "https://calendar.google.com/calendar/ical/" + urllib.parse.quote(src, safe="") + "/public/basic.ics"
            parsed = urllib.parse.urlsplit(raw)
    # Never send a private subscription token over an unencrypted connection.
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("HTTPS subscription required")
    return raw

class HTTPSRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlsplit(newurl).scheme != "https":
            raise ValueError("Insecure redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def download(raw):
    url = feed_url(raw)
    opener = urllib.request.build_opener(HTTPSRedirect())
    req = urllib.request.Request(url, headers={"Accept":"text/calendar, */*","User-Agent":"BoardCalendarSync/2"})
    with opener.open(req, timeout=20) as r:
        result = r.read(MAX_FEED+1)
    if len(result)>MAX_FEED or b"BEGIN:VCALENDAR" not in result[:1024]:
        raise ValueError("Not a supported iCalendar feed")
    return result

def localize(value, zone):
    if isinstance(value, datetime):
        return value.replace(tzinfo=zone) if value.tzinfo is None else value.astimezone(zone)
    if isinstance(value, date):
        return datetime.combine(value,time.min,zone)
    raise ValueError("Invalid event date")

def event_rows(raw, start, stop, zone):
    icalendar, recurrence = require_dependencies()
    cal = icalendar.Calendar.from_ical(raw)
    start_dt = datetime.combine(start,time.min,zone)
    stop_dt = datetime.combine(stop,time.min,zone)
    result = []
    for e in recurrence.of(cal).between(start_dt, stop_dt):
        if str(e.get("STATUS","")).upper() == "CANCELLED":
            continue
        st = e.decoded("DTSTART")
        en = e.decoded("DTEND") if e.get("DTEND") is not None else st
        all_day = not isinstance(st,datetime)
        a,b = localize(st,zone),localize(en,zone)
        if all_day and b <= a:
            b = a + timedelta(days=1)
        if a >= stop_dt or (b <= start_dt and a < start_dt):
            continue
        last = (b-timedelta(microseconds=1)).date() if b>a else a.date()
        begin = max(a.date(),start)
        last = min(last,stop-timedelta(days=1))
        if begin>last: continue
        summary = " ".join(str(e.get("SUMMARY") or "(Untitled event)").split())[:400]
        result.append({"start":begin.isoformat(),"end":last.isoformat(),"text":summary,
                       "time":a.strftime("%H:%M") if not all_day and a.date()>=start else ""})
        if len(result)>MAX_EVENTS: raise ValueError("Too many events")
    return sorted(result,key=lambda x:(x["start"],x["time"],x["text"],x["end"]))

def update(board, request, previous=None, zone_name="America/New_York"):
    zone = ZoneInfo(zone_name)
    today = datetime.now(zone).date()
    start,stop = month_shift(today,-13),month_shift(today,14)
    try:
        response = request(board.rsplit("/",1)[0]+"/calendars")
        calendars = response["calendars"]
        if not isinstance(calendars,list) or len(calendars)>100: raise ValueError()
    except Exception:
        # Keep old results, and report an unavailable connection rather than clearing events.
        if previous:
            return dict(previous, state="Board subscription list unavailable; last available events")
        return {"version":1,"start":start.isoformat(),"end":stop.isoformat(),"state":"Board subscription list unavailable","sources":[]}
    old = {s["id"]:s for s in (previous or {}).get("sources",[]) if isinstance(s,dict) and "id" in s}
    sources = []
    for c in calendars:
        if not isinstance(c,dict) or not isinstance(c.get("id"),str): continue
        ident = c["id"][:100]
        name = str(c.get("name") or "Calendar")[:120]
        prior = old.get(ident,{})
        result={"id":ident,"name":name,"status":"Ready","events":[]}
        try:
            if c.get("kind")!="link" or not c.get("url"):
                result["status"]="File calendar: original .ics file needed"
            else:
                result["events"]=event_rows(download(c["url"]),start,stop,zone)
        except Exception:
            # Never expose feed URLs, exception text, private tokens or feed descriptions.
            result["status"]="Refresh failed; last available events" if prior.get("events") else "Feed unavailable"
            result["events"]=prior.get("events",[])
        sources.append(result)
    return {"version":1,"start":start.isoformat(),"end":stop.isoformat(),"state":"Ready","sources":sources}


# Read the original board's configured RSS sources and publish text only.
# URLs and tokens remain on the trusted Mac and are not included in Firestore.
def news_download(raw):
    import xml.etree.ElementTree as ET
    url = raw.strip()
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("HTTPS news feed required")
    opener = urllib.request.build_opener(HTTPSRedirect())
    req = urllib.request.Request(url, headers={"Accept":"application/rss+xml, application/atom+xml, text/xml, */*",
                                               "User-Agent":"BoardCalendarSync/2"})
    with opener.open(req, timeout=12) as response:
        body = response.read(2_000_001)
    if len(body) > 2_000_000:
        raise ValueError("RSS feed too large")
    # External entities and DTDs are not needed for RSS or Atom.
    if b"<!DOCTYPE" in body.upper() or b"<!ENTITY" in body.upper():
        raise ValueError("Unsupported XML")
    return news_titles(ET.fromstring(body))

def news_titles(root):
    def kind(tag):
        return tag.rsplit("}", 1)[-1]
    titles = []
    for item in root.iter():
        if kind(item.tag) not in ("item", "entry"):
            continue
        title = next((ch for ch in item if kind(ch.tag) == "title"), None)
        if title is None:
            continue
        value = " ".join("".join(title.itertext()).split())[:240]
        if value and value not in titles:
            titles.append(value)
        if len(titles) >= 12:
            break
    return titles

def news_update(board, request, previous=None):
    try:
        prefs = request(board.rsplit("/",1)[0]+"/prefs")
        if not isinstance(prefs,dict) or not isinstance(prefs.get("newsFeeds"),list):
            raise ValueError("Missing news preferences")
    except Exception:
        if previous:
            return dict(previous,state="Board news preferences unavailable; last headlines")
        return {"version":1,"enabled":True,"headlines":[],"state":"Board news preferences unavailable"}
    enabled = prefs.get("showTicker",True) is not False
    if not enabled:
        return {"version":1,"enabled":False,"headlines":[],"state":"Disabled in original board settings"}
    feeds = [x.strip() for x in prefs["newsFeeds"] if isinstance(x,str) and x.strip()][:8]
    rows, failed = [], 0
    for url in feeds:
        try:
            for title in news_download(url):
                if title not in rows:
                    rows.append(title)
        except Exception:
            failed += 1
    if not rows and failed and previous and previous.get("headlines"):
        return dict(previous,enabled=True,state="News refresh failed; last headlines")
    state = ("No RSS feeds configured" if not feeds else
             "News feeds unavailable" if failed == len(feeds) else
             "Some news feeds unavailable" if failed else
             "Ready" if rows else "No headlines")
    return {"version":1,"enabled":True,"headlines":rows[:60],"state":state}
