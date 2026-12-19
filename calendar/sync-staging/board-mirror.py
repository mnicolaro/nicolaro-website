#!/usr/bin/env python3
"""Private BoardCalendar read-only bridge. Run on the Mac connected to the SMART Board."""
import argparse
import getpass
import hashlib
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API_KEY = "AIzaSyAPJssoRY1fCUAIFZ5h69_oCAWqMDJSy4A"
PROJECT = "nicolaro-calendar"
OWNER = "jhbA18GAZdY5dkGduOsaXcxWDJq1"
BASE = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)"
NAME = "projects/" + PROJECT + "/databases/(default)/documents/calendarMirrors/" + OWNER + "/snapshots/current"
DOC = BASE + "/documents/calendarMirrors/" + OWNER + "/snapshots/current"
BOARD = "http://10.0.0.70:8080/api/backup"
MAX_BYTES = 700000
COLLECTIONS = ("notes", "stickers", "notepad", "todos")

def request(url, data=None, token=None, form=False, max_bytes=2_000_000):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
        data = (urllib.parse.urlencode(data) if form else json.dumps(data)).encode()
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as r:
        raw = r.read(max_bytes + 1)
        if len(raw) > max_bytes:
            raise ValueError("Response exceeds size limit")
        return json.loads(raw)

def validate(backup):
    if not isinstance(backup, dict) or backup.get("app") != "Board Calendar":
        raise ValueError("Not a BoardCalendar backup")
    for key in COLLECTIONS:
        if not isinstance(backup.get(key), list):
            raise ValueError("Missing backup collection: " + key)
    from datetime import date
    for key in ("notes", "stickers"):
        for record in backup[key]:
            if not isinstance(record, dict):
                raise ValueError("Malformed record in " + key)
            day = record.get("day")
            if not isinstance(day, str) or date.fromisoformat(day).isoformat() != day:
                raise ValueError("Malformed date in " + key)
    return backup

def canonical(backup):
    # Preserve native fields and recurrence exactly. Only changing export metadata is ignored.
    snapshot = {k:v for k,v in validate(backup).items() if k != "exported"}
    payload = json.dumps(snapshot, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    raw = payload.encode("utf-8")
    if len(raw) > MAX_BYTES:
        raise ValueError("Backup exceeds safe Firestore snapshot size")
    return payload, hashlib.sha256(raw).hexdigest()

def counts(b):
    return ", ".join(str(len(b[k])) + " " + k for k in COLLECTIONS)

class Auth:
    def __init__(self):
        email = input("Calendar login email: ").strip()
        password = getpass.getpass("Calendar password (not saved): ")
        try:
            result = request("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + API_KEY,
                {"email": email, "password": password, "returnSecureToken": True})
        finally:
            del password
        if result.get("localId") != OWNER:
            raise ValueError("This is not the authorized calendar account")
        self.refresh = result["refreshToken"]
        self.id_token = result["idToken"]
        self.expiry = time.monotonic() + int(result["expiresIn"]) - 180
    def token(self):
        if time.monotonic() >= self.expiry:
            result = request("https://securetoken.googleapis.com/v1/token?key=" + API_KEY,
                {"grant_type": "refresh_token", "refresh_token": self.refresh}, form=True)
            if result.get("user_id") != OWNER:
                raise ValueError("Refresh returned a different user")
            self.refresh = result["refresh_token"]
            self.id_token = result["id_token"]
            self.expiry = time.monotonic() + int(result["expires_in"]) - 180
        return self.id_token

def confirm_private():
    try:
        request(DOC)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return
        raise RuntimeError("Cloud privacy check did not return access denied (HTTP " + str(e.code) + ")")
    raise RuntimeError("Cloud privacy check FAILED: signed-out read was allowed. No data sent.")

def current(token):
    try:
        return request(DOC, token=token)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise

def publish(auth, backup, test=False):
    payload, digest = canonical(backup)
    token = auth.token()
    before = current(token)
    if before and before.get("fields",{}).get("digest",{}).get("stringValue") == digest:
        print("Unchanged; no cloud write.", flush=True)
        return
    if test and before:
        raise ValueError("Test cannot overwrite an existing snapshot")
    write = {"update":{"name": NAME,"fields":{
         "payload":{"stringValue":payload},"digest":{"stringValue":digest}}},
         "updateTransforms":[{"fieldPath":"updatedAt","setToServerValue":"REQUEST_TIME"}],
         "currentDocument": {"updateTime":before["updateTime"]} if before else {"exists":False}}
    request(BASE + "/documents:commit", {"writes":[write]}, token=token)
    after = current(auth.token())
    if not after or after.get("fields",{}).get("digest",{}).get("stringValue") != digest:
        raise RuntimeError("Cloud verification failed; snapshot not confirmed")
    print("Verified cloud snapshot: " + counts(backup), flush=True)

def synthetic():
    today = __import__("datetime").date.today().isoformat()
    return {"app":"Board Calendar","notes":[{"id":1,"day":today,"text":"Synthetic sync test — no private data"}],
       "stickers":[],"notepad":[{"title":"Sync test","body":"Synthetic test only."}],"todos":[]}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--check",action="store_true",help="Check the board endpoint without authenticating or uploading")
    group.add_argument("--test",action="store_true",help="Upload synthetic data only if cloud snapshot is empty")
    group.add_argument("--once",action="store_true",help="Publish one real board snapshot")
    group.add_argument("--watch",action="store_true",help="Check board every 60 seconds while Terminal is open")
    parser.add_argument("--subscriptions",action="store_true",help="Also mirror linked HTTPS iCalendar events and RSS headlines; requires board_subscriptions.py and iCalendar packages")
    a=parser.parse_args()
    subscription_module = None
    if a.subscriptions:
        if a.check or a.test: parser.error("--subscriptions requires --watch or --once")
        try:
            import importlib
            subscription_module = importlib.import_module("board_subscriptions")
            subscription_module.require_dependencies()
        except ImportError:
            raise ValueError("Subscription dependencies missing. Install icalendar and recurring-ical-events in the same environment.")
    subscriptions = None
    news = None
    next_refresh = 0
    if a.check:
        data=validate(request(BOARD,max_bytes=MAX_BYTES))
        print("Board connected: "+counts(data)); return
    confirm_private()
    print("Signed-out cloud read denied; authenticating owner.")
    auth=Auth()
    if a.test:
        publish(auth,synthetic(),test=True); return
    existing = current(auth.token())
    if existing:
        previous = json.loads(existing["fields"]["payload"]["stringValue"])
        subscriptions = previous.get("externalSubscriptions")
        news = previous.get("externalNews")
    while True:
        try:
            backup=validate(request(BOARD,max_bytes=MAX_BYTES))
            if subscription_module:
                if time.monotonic() >= next_refresh:
                    subscriptions = subscription_module.update(BOARD,request,subscriptions)
                    news = subscription_module.news_update(BOARD,request,news)
                    next_refresh = time.monotonic() + subscription_module.REFRESH_SECONDS
                    print("Checked subscription feeds: "+str(len(subscriptions["sources"]))+"; RSS headlines: "+str(len(news["headlines"])),flush=True)
            if subscriptions is not None:
                backup["externalSubscriptions"] = subscriptions
            if news is not None:
                backup["externalNews"] = news
            try:
                canonical(backup)
            except ValueError:
                # Preserve the previous mirror rather than silently losing calendar entries.
                raise ValueError("Combined snapshot exceeds the safe size limit; previous mirror retained.")
            publish(auth,backup)
        except (ValueError,RuntimeError,urllib.error.URLError,KeyError) as e:
            # Never print response bodies, credentials, or personal calendar entries.
            print("Sync failed; previous cloud snapshot retained. "+str(e),file=sys.stderr,flush=True)
            if not a.watch: raise SystemExit(1)
        if not a.watch: break
        time.sleep(60)

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nStopped. Board unchanged.")
    except (ValueError,RuntimeError,urllib.error.URLError,KeyError) as e:
        sys.exit("Unable to start: " + str(e))

