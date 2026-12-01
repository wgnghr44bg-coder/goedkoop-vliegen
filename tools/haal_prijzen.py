"""Haalt per bestemming en vertrekluchthaven de goedkoopste retourvluchten op (Travelpayouts/Aviasales, gratis),
mét reistijd, overstappen en de directe Aviasales-link. Schrijft data/prijzen.json voor de website.
Draait elke dag via GitHub Actions.

Per route en maand bewaren we een paar vluchten (goedkoopste + snelste, verschillende reisduren), zodat de site
een vlucht kan kiezen die past bij het aantal dagen dat je weg wilt.
Vlucht = [prijs, heen-datum, terug-datum, overstappen heen, overstappen terug, minuten heen, minuten terug, airline, link]

Nodig: omgevingsvariabele TRAVELPAYOUTS_TOKEN (gratis sleutel van travelpayouts.com, als GitHub-secret).
  python tools/haal_prijzen.py
"""
import json, os, re, sys, time, datetime as dt
import urllib.request, urllib.parse, urllib.error
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UIT = REPO / "data" / "prijzen.json"
API = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates"
PER_MAAND = 8


def codes(naam):
    """Leest de luchthavencodes uit bestemmingen.js, zodat er maar één lijst is."""
    tekst = (REPO / "bestemmingen.js").read_text(encoding="utf-8")
    blok = tekst.split(f"const {naam} = [", 1)[1].split("];", 1)[0]
    return re.findall(r'code: "([A-Z]{3})"', blok)


def haal(token, van, naar, maand=None):
    p = {"origin": van, "destination": naar, "currency": "eur", "one_way": "false",
         "unique": "false", "sorting": "price", "limit": 1000, "page": 1}
    if maand:
        p["departure_at"] = maand  # alleen vertrekken in deze maand (JJJJ-MM)
    q = urllib.parse.urlencode(p)
    req = urllib.request.Request(f"{API}?{q}", headers={"X-Access-Token": token, "Accept-Encoding": "identity"})
    with urllib.request.urlopen(req, timeout=40) as r:
        d = json.load(r)
    if not d.get("success"):
        raise RuntimeError(d.get("error") or "geen succes")
    return d.get("data") or []


def kies(vluchten):
    """Per maand: goedkoopste, snelste en goedkoopste per reisduur-groep, max PER_MAAND."""
    per = {}
    for v in vluchten:
        if not v.get("price") or not v.get("departure_at") or not v.get("return_at"):
            continue
        heen, terug = v["departure_at"][:10], v["return_at"][:10]
        rij = [int(v["price"]), heen, terug, v.get("transfers", 0), v.get("return_transfers", 0),
               v.get("duration_to") or 0, v.get("duration_back") or 0, v.get("airline") or "", v.get("link") or ""]
        per.setdefault(heen[:7], []).append(rij)
    uit = {}
    for maand, lijst in per.items():
        lijst.sort(key=lambda r: r[0])
        gekozen, sleutels = [], set()

        def neem(r):
            k = (r[1], r[2], r[7])
            if k not in sleutels and len(gekozen) < PER_MAAND:
                sleutels.add(k); gekozen.append(r)

        neem(lijst[0])                                                       # goedkoopst
        met_tijd = [r for r in lijst if r[5] and r[6]]
        if met_tijd:
            neem(min(met_tijd, key=lambda r: (r[5] + r[6], r[0])))           # snelst
        groepen = {}
        for r in lijst:                                                      # goedkoopst per reisduur (per 3 dagen)
            dagen = (dt.date.fromisoformat(r[2]) - dt.date.fromisoformat(r[1])).days
            groepen.setdefault(dagen // 3, r)
        for r in sorted(groepen.values(), key=lambda r: r[0]):
            neem(r)
        uit[maand] = gekozen
    return uit


# Voor deze vliegvelden vragen we maanden zonder prijs nog eens apart op (de grote, waar de meeste vluchten zijn)
AANVUL = ["AMS", "EIN", "BRU", "CRL", "DUS", "NRN"]


def komende_maanden():
    nu = dt.date.today().replace(day=1)
    uit = []
    for i in range(12):
        j, m = divmod(nu.month - 1 + i, 12)
        uit.append(f"{nu.year + j}-{m + 1:02d}")
    return uit


def met_herkansing(fn):
    """Voert fn uit; bij 'te veel verzoeken' (429) even wachten en opnieuw."""
    for poging in range(4):
        try:
            return fn(), None
        except urllib.error.HTTPError as e:
            if e.code != 429 or poging == 3:
                return None, e
            time.sleep(20 * (poging + 1))
        except Exception as e:
            return None, e
    return None, "onbekend"


def main():
    token = os.environ.get("TRAVELPAYOUTS_TOKEN", "").strip()
    if not token:
        print("Geen TRAVELPAYOUTS_TOKEN: niets opgehaald.")
        return 0
    vertrek, bestemmingen = codes("VERTREK"), codes("BESTEMMINGEN")
    oud = {}
    if UIT.exists():
        try:
            oud = json.loads(UIT.read_text(encoding="utf-8")).get("vluchten", {})
        except Exception:
            oud = {}
    alles, fouten, aantal, aangevuld = {}, 0, 0, 0
    for naar in bestemmingen:
        for van in vertrek:
            data, fout = None, None
            for poging in range(4):  # bij "te veel verzoeken" (429) even wachten en opnieuw
                try:
                    data = kies(haal(token, van, naar))
                    break
                except urllib.error.HTTPError as e:
                    fout = e
                    if e.code != 429:
                        break
                    time.sleep(20 * (poging + 1))
                except Exception as e:
                    fout = e
                    break
            if data is None:  # één route mag mislukken; dan houden we de oude vluchten
                fouten += 1
                data = oud.get(naar, {}).get(van, {})
                print(f"{van}->{naar}: {fout}", file=sys.stderr)
            time.sleep(1.1)
            if van in AANVUL:  # lege maanden apart opvragen
                for maand in komende_maanden():
                    if (data or {}).get(maand):
                        continue
                    extra, _ = met_herkansing(lambda: kies(haal(token, van, naar, maand)))
                    if extra and extra.get(maand):
                        data = dict(data or {}); data[maand] = extra[maand]; aangevuld += 1
                    time.sleep(1.1)
            if data:
                alles.setdefault(naar, {})[van] = data
                aantal += sum(len(x) for x in data.values())
    UIT.parent.mkdir(exist_ok=True)
    UIT.write_text(json.dumps({"bijgewerkt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                               "vluchten": alles}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Klaar: {aantal} vluchten, {aangevuld} maanden aangevuld, {fouten} mislukte routes, {UIT.stat().st_size // 1024} kB.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
