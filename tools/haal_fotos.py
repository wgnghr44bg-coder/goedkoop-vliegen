"""Zoekt per bestemming één vrij te gebruiken foto op Wikimedia Commons (via het Wikipedia-artikel) en
schrijft data/fotos.json: url (800 px breed), maker, licentie en de pagina van de foto voor de bronvermelding.
Eenmalig/met de hand draaien:  python tools/haal_fotos.py
"""
import json, re, sys, time, urllib.parse, urllib.request, urllib.error
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UIT = REPO / "data" / "fotos.json"
UA = {"User-Agent": "GoedkoopWeg/1.0 (https://wgnghr44bg-coder.github.io/goedkoop-vliegen/)"}

# Wikipedia-artikel per bestemming: een plek met een mooie hoofdfoto (strand, skyline, bezienswaardigheid)
ARTIKEL = {
    "PBM": "Fort Zeelandia (Paramaribo)", "CUR": "Willemstad", "AUA": "Eagle Beach", "BON": "Kralendijk", "AYT": "Kaleiçi",
    "AGP": "Málaga", "HER": "Elafonisi", "RAK": "Koutoubia Mosque", "HRG": "El Gouna", "DXB": "Burj Khalifa",
    "BKK": "Wat Arun", "DPS": "Tanah Lot", "JFK": "Manhattan", "CPT": "Table Mountain", "PUJ": "Punta Cana",
    "LPA": "Maspalomas Dunes", "TFS": "Teide", "PMI": "Palma Cathedral", "BCN": "Sagrada Família", "LIS": "Belém Tower",
    "FCO": "Colosseum", "LCA": "Ayia Napa", "SID": "Santa Maria, Cape Verde", "MLE": "Malé", "CUN": "Tulum",
    "MBJ": "Negril", "ZNZ": "Stone Town", "CMB": "Sigiriya", "SGN": "Ha Long Bay", "TYO": "Mount Fuji",
}


def json_van(url):
    for poging in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                time.sleep(1.5)
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429 or poging == 4:
                raise
            time.sleep(15 * (poging + 1))


def kaal(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html or "")).strip()


def foto(artikel):
    s = json_van("https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(artikel.replace(" ", "_")))
    orig = (s.get("originalimage") or {}).get("source")
    if not orig:
        return None
    m = re.search(r"/commons/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/?]+)", orig)
    if not m:
        return None
    bestand = urllib.parse.unquote(m.group(1))
    q = urllib.parse.urlencode({"action": "query", "titles": "File:" + bestand, "prop": "imageinfo", "format": "json",
                                "iiprop": "url|extmetadata", "iiurlwidth": 800})
    d = json_van("https://commons.wikimedia.org/w/api.php?" + q)
    pagina = next(iter(d["query"]["pages"].values()))
    if "imageinfo" not in pagina:
        return None
    ii = pagina["imageinfo"][0]
    meta = ii.get("extmetadata", {})
    return {"url": ii.get("thumburl") or ii["url"], "pagina": ii.get("descriptionurl"),
            "maker": kaal(meta.get("Artist", {}).get("value"))[:80] or "Wikimedia Commons",
            "licentie": kaal(meta.get("LicenseShortName", {}).get("value")) or "zie pagina"}


def main():
    alleen = set(sys.argv[1:])  # bv. "python tools/haal_fotos.py PBM MLE": alleen die opnieuw
    uit = json.loads(UIT.read_text(encoding="utf-8")) if alleen and UIT.exists() else {}
    for code, artikel in ARTIKEL.items():
        if alleen and code not in alleen:
            continue
        try:
            f = foto(artikel)
        except Exception as e:
            f = None
            print(code, artikel, "fout:", e, file=sys.stderr)
        if f:
            uit[code] = f
            print(code, artikel, f["licentie"], f["url"][-60:])
        else:
            print(code, artikel, "geen foto")
    UIT.write_text(json.dumps(uit, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(uit), "foto's")


if __name__ == "__main__":
    main()
