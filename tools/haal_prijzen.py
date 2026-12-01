"""Haalt per bestemming en vertrekluchthaven de goedkoopste retourprijs per maand op (Travelpayouts/Aviasales, gratis).
Schrijft data/prijzen.json voor de website. Draait elke dag via GitHub Actions.

Nodig: omgevingsvariabele TRAVELPAYOUTS_TOKEN (gratis sleutel van travelpayouts.com, als GitHub-secret).
  python tools/haal_prijzen.py
"""
import json, os, re, sys, time, datetime as dt
import urllib.request, urllib.parse, urllib.error
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UIT = REPO / "data" / "prijzen.json"
API = "https://api.travelpayouts.com/v1/prices/monthly"


def codes(naam):
    """Leest de luchthavencodes uit bestemmingen.js, zodat er maar één lijst is."""
    tekst = (REPO / "bestemmingen.js").read_text(encoding="utf-8")
    blok = tekst.split(f"const {naam} = [", 1)[1].split("];", 1)[0]
    return re.findall(r'code: "([A-Z]{3})"', blok)


def haal(token, van, naar):
    q = urllib.parse.urlencode({"currency": "EUR", "origin": van, "destination": naar})
    req = urllib.request.Request(f"{API}?{q}", headers={"X-Access-Token": token, "Accept-Encoding": "identity"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    if not d.get("success"):
        raise RuntimeError(d.get("error") or "geen succes")
    uit = {}
    for maand, v in (d.get("data") or {}).items():
        if not v or not v.get("price"):
            continue
        uit[maand[:7]] = {k: v.get(k) for k in ("price", "transfers", "airline", "departure_at", "return_at")}
    return uit


def main():
    token = os.environ.get("TRAVELPAYOUTS_TOKEN", "").strip()
    if not token:
        print("Geen TRAVELPAYOUTS_TOKEN: niets opgehaald.")
        return 0
    vertrek, bestemmingen = codes("VERTREK"), codes("BESTEMMINGEN")
    oud = json.loads(UIT.read_text(encoding="utf-8")) if UIT.exists() else {"prijzen": {}}
    prijzen, fouten, gevonden = {}, 0, 0
    for naar in bestemmingen:
        for van in vertrek:
            data = None
            for poging in range(4):  # bij "te veel verzoeken" (429) even wachten en opnieuw
                try:
                    data = haal(token, van, naar)
                    break
                except urllib.error.HTTPError as e:
                    if e.code != 429 or poging == 3:
                        fout = e
                        break
                    time.sleep(20 * (poging + 1))
                except Exception as e:
                    fout = e
                    break
            if data is None:  # één route mag mislukken; dan houden we de oude prijzen
                fouten += 1
                data = oud.get("prijzen", {}).get(naar, {}).get(van, {})
                print(f"{van}->{naar}: {fout}", file=sys.stderr)
            if data:
                prijzen.setdefault(naar, {})[van] = data
                gevonden += len(data)
            time.sleep(1.1)
    UIT.parent.mkdir(exist_ok=True)
    UIT.write_text(json.dumps({"bijgewerkt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                               "prijzen": prijzen}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Klaar: {gevonden} maandprijzen, {fouten} mislukte routes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
