// Goedkoop Weg: deals, maanden met weer, gekozen reis en vertrekvliegvelden.
// Vluchten komen uit data/prijzen.json (elke dag ververst), foto's uit data/fotos.json.
const $ = (s) => document.querySelector(s);
const euro = (n) => "€" + Math.round(n).toLocaleString("nl-NL");
const uurmin = (m) => (m ? `${Math.floor(m / 60)}u ${String(m % 60).padStart(2, "0")}m` : "");
const overst = (n) => (n === 0 ? "direct" : n === 1 ? "1 overstap" : n + " overstappen");
const icoon = (id, cls = "") => `<svg class="icon ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const vlagUrl = (iso, w = 40) => `https://flagcdn.com/w${w}/${iso}.png`;
const VLAG_LAND = { NL: "nl", BE: "be", DE: "de" };
const WEER = { z: "zon", w: "wisselend", r: "regen", h: "erg heet", k: "fris" };
const VERBLIJF = ["budget hotel", "hotel", "luxe resort", "Airbnb", "alleen vlucht"];
const zonder = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const MAAND_LANG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

let DATA = { vluchten: {} }, FOTOS = {};
let gekozenMaand = null, gekozenBest = "PBM", alleTonen = false;

// vlucht-rij: [prijs, heen, terug, overstappen heen, overstappen terug, min heen, min terug, airline, link]
// Uit de Aviasales-link: per richting vertrek- en aankomsttijd (lokale klok) en de totale tijd onderweg, inclusief overstappen.
function reisUitLink(link) {
  const t = ((link || "").split("t=")[1] || "").slice(2);
  const g = [...t.matchAll(/(\d{10})(\d{10})(\d{6})([A-Z]{6,})/g)];
  const klok = (sec) => { const d = new Date(sec * 1000); return { dag: d.toISOString().slice(0, 10), uur: d.toISOString().slice(11, 16) }; };
  return g.slice(0, 2).map((m) => ({ totaal: +m[3], vertrek: klok(+m[1]), aankomst: klok(+m[2]) }));
}
const V = (r, o) => {
  const [h, t] = reisUitLink(r[8]);
  return { prijs: r[0], heen: r[1], terug: r[2], ovH: r[3], ovT: r[4], minH: r[5], minT: r[6], airline: r[7], link: r[8], van: o,
    totH: h ? h.totaal : r[5], totT: t ? t.totaal : r[6], reisH: h, reisT: t,
    nachten: Math.round((new Date(r[2]) - new Date(r[1])) / 864e5) };
};
// tekst: "21u 05m onderweg, 1 overstap (7u 50m wachten)"
function onderweg(tot, vlieg, ov) {
  if (!tot) return "reistijd onbekend";
  const wacht = vlieg && tot - vlieg >= 30 ? tot - vlieg : 0;
  return `${uurmin(tot)} onderweg, ${overst(ov)}${wacht ? ` (${uurmin(wacht)} wachten)` : ""}`;
}
const lang = (x) => Math.max(x.totH || 0, x.totT || 0) >= 18 * 60;

function opslaan() {
  try { localStorage.setItem("gw4", JSON.stringify({ b: gekozenBest, p: $("#pers").value, d: $("#dagen").value, v: $("#verblijf").value, m: $("#modus").value, a: $("#vanaf").value, x: $("#max").value })); } catch (e) {}
}
function laden() { try { return JSON.parse(localStorage.getItem("gw4") || "{}"); } catch (e) { return {}; } }

function maandenVooruit() {
  const nu = new Date(), uit = [];
  for (let i = 0; i < 12; i++) { const d = new Date(nu.getFullYear(), nu.getMonth() + i, 1); uit.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); }
  return uit;
}

function instellingen() {
  const b = BESTEMMINGEN.find((x) => x.code === gekozenBest) || BESTEMMINGEN[0];
  const pers = +$("#pers").value || 2, dagen = +$("#dagen").value || 7, v = +$("#verblijf").value;
  const landen = [...document.querySelectorAll("#landen input:checked")].map((x) => x.value);
  const vast = $("#vanaf").value;
  const vertrek = vast ? VERTREK.filter((x) => x.code === vast) : VERTREK.filter((x) => landen.includes(x.land));
  return { b, pers, dagen, v, vertrek, modus: $("#modus").value };
}

function verblijfPerNacht(b, v, pers) {
  if (v === 4) return 0;
  if (v === 3) return Math.round(b.hotel[1] * 0.85 * Math.max(1, pers / 2.5)); // appartement voor de hele groep
  return b.hotel[v] * Math.ceil(pers / 2);
}

// Hoe goed is een vlucht? "prijs": alleen de prijs. "tijd": alleen de reistijd heen + terug.
// "beide": de prijs plus €25 voor elk uur onderweg (heen + terug), zodat een lange omweg met veel overstappen
// alleen wint als hij echt veel goedkoper is.
const EURO_PER_UUR = 25;
function waardeer(x, modus) {
  const min = x.totH && x.totT ? x.totH + x.totT : null;
  if (modus === "tijd") return (min ?? 1e6) * 1e4 + x.prijs;
  if (modus === "beide") return x.prijs + (min !== null ? (min / 60) * EURO_PER_UUR : 1e6);
  return x.prijs;
}

// Beste vlucht: eerst die passen bij het aantal dagen (±3), anders de dichtstbijzijnde reisduur.
function beste(lijst, dagen, modus) {
  if (!lijst.length) return null;
  let pas = lijst.filter((x) => Math.abs(x.nachten - dagen) <= 3);
  const past = pas.length > 0;
  if (!past) {
    const afst = Math.min(...lijst.map((x) => Math.abs(x.nachten - dagen)));
    pas = lijst.filter((x) => Math.abs(x.nachten - dagen) === afst);
  }
  const tijd = (x) => (x.minH && x.minT ? x.minH + x.minT : 1e9);
  pas.sort((a, c) => waardeer(a, modus) - waardeer(c, modus) || a.prijs - c.prijs);
  return { ...pas[0], past };
}

function vluchtenVoor(b, o, m) {
  const max = (+(($("#max") || {}).value) || 0) * 60;
  return ((((DATA.vluchten || {})[b.code] || {})[o.code] || {})[m] || []).map((r) => V(r, o))
    .filter((x) => x.nachten >= 1 && (!max || (x.totH && x.totT && x.totH <= max && x.totT <= max)));
}

function perMaand(b, vertrek, dagen, modus) {
  const uit = {};
  for (const m of maandenVooruit()) uit[m] = beste(vertrek.flatMap((o) => vluchtenVoor(b, o, m)), dagen, modus);
  return uit;
}

function links(o, b, heen, terug, pers, link) {
  const kort = (s) => s.slice(2, 4) + s.slice(5, 7) + s.slice(8, 10);
  return {
    avia: link ? "https://www.aviasales.com" + link.replace(/^(\/search\/[A-Z]{3}\d{4}[A-Z]{3}\d{4})\d/, "$1" + pers) : null,
    sky: `https://www.skyscanner.nl/transport/vluchten/${o.toLowerCase()}/${({ TYO: "tyoa" })[b.code] || b.code.toLowerCase()}/${kort(heen)}/${kort(terug)}/?adultsv2=${pers}`,
    gf: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights to ${b.code} from ${o} on ${heen} through ${terug} with ${pers} adults`)}&curr=EUR&hl=nl`,
    booking: `https://www.booking.com/searchresults.nl.html?ss=${encodeURIComponent(b.stad)}&checkin=${heen}&checkout=${terug}&group_adults=${pers}&no_rooms=${Math.ceil(pers / 2)}`,
    airbnb: `https://www.airbnb.nl/s/${encodeURIComponent(b.stad)}/homes?checkin=${heen}&checkout=${terug}&adults=${pers}`,
  };
}

function plusDagen(s, n) { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
const nlDatum = (s) => { const d = new Date(s + "T12:00:00"); return `${d.getDate()} ${MAANDEN[d.getMonth()]}`; };

function weerIcoon(b, i) { const s = (b.soort || "z")[i]; return icoon("w-" + s, "w-" + s); }

// ---------- deals ----------
function dealVoor(b, s) {
  const pm = perMaand(b, s.vertrek, s.dagen, s.modus);
  const r = Object.entries(pm).filter(([, x]) => x).sort((a, c) => waardeer(a[1], s.modus) - waardeer(c[1], s.modus))[0];
  if (!r) return { b, r: null };
  const [m, x] = r, nachten = x.nachten;
  return { b, r: x, maand: m, totaal: x.prijs * s.pers + verblijfPerNacht(b, s.v, s.pers) * nachten };
}

function tekenDeals() {
  const s = instellingen();
  const q = zonder($("#zoek").value.trim());
  let lijst = BESTEMMINGEN.map((b) => dealVoor(b, s));
  if (q) lijst = lijst.filter(({ b }) => zonder(`${b.naam} ${b.stad} ${b.code}`).includes(q));
  lijst.sort((a, c) => (a.totaal ?? 1e9) - (c.totaal ?? 1e9) || a.b.naam.localeCompare(c.b.naam, "nl"));
  const zicht = q || alleTonen ? lijst : lijst.slice(0, 6);
  $("#titelDeals").textContent = q ? `Gevonden voor „${$("#zoek").value.trim()}”` : "Beste deals voor jou";
  $("#dealsSub").textContent = `${s.pers} ${s.pers === 1 ? "persoon" : "personen"}, ${s.dagen} dagen, ${VERBLIJF[s.v]}, ${({ beide: "goedkoop én snel", prijs: "de laagste prijs", tijd: "de kortste reistijd" })[s.modus]}.`;
  const eerste = lijst.find((x) => x.r);
  $("#lijst").innerHTML = zicht.length ? zicht.map((d) => {
    const { b, r } = d, i = r ? +r.heen.slice(5, 7) - 1 : 0, foto = FOTOS[b.code];
    return `<button class="deal ${b.code === gekozenBest ? "gekozen" : ""}" data-b="${b.code}" type="button">
      <div class="beeld">${foto ? `<img src="${foto.url}" alt="${b.stad}" loading="lazy">` : ""}
        ${!q && d === eerste ? `<span class="kroon">${icoon("i-kroon")}Beste deal</span>` : ""}</div>
      <div class="info">
        <div class="kop"><div><h3>${b.stad}</h3><div class="land"><img class="vlag" src="${vlagUrl(b.iso)}" alt="">${b.naam}</div></div>
          ${r ? `<span class="temp" title="${WEER[b.soort[i]]} in ${MAAND_LANG[i]}">${weerIcoon(b, i)}${b.temp[i]}°</span>` : ""}</div>
        <div class="regel">${icoon("i-vliegtuig")}${r && r.totH ? onderweg(r.totH, r.minH, r.ovH) : "Vliegtijd ± " + String(b.uren).replace(".", ",") + " uur"}</div>
        <div class="regel">${icoon("i-kalender")}${r ? `${r.nachten} nachten in ${MAAND_LANG[i]}` : `${s.dagen} dagen`}</div>
        <div class="prijzen">${r
          ? `<div><div class="label">Vlucht vanaf</div><div class="vlucht">${euro(r.prijs)} <small>p.p.</small></div></div>
             <div class="totaal"><div class="label">Totaal vanaf</div><b>${euro(d.totaal)}</b></div>`
          : `<span class="geenprijs">Nog geen vliegprijs bekend</span>`}</div>
      </div></button>`;
  }).join("") : `<p class="sub">Niets gevonden. Probeer een land of stad, bijvoorbeeld Spanje of Bali.</p>`;
  $("#meer").innerHTML = !q && lijst.length > 6 ? `<button class="knop licht" type="button">${alleTonen ? "Minder tonen" : `Alle ${lijst.length} bestemmingen tonen`}</button>` : "";
  const knop = $("#meer button"); if (knop) knop.onclick = () => { alleTonen = !alleTonen; tekenDeals(); };
  document.querySelectorAll(".deal").forEach((el) => el.onclick = () => {
    gekozenBest = el.dataset.b; gekozenMaand = null; teken();
    $("#reis").scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

// ---------- gekozen reis ----------
function tekenReis() {
  const { b, pers, dagen, v, vertrek, modus } = instellingen();
  const pm = perMaand(b, vertrek, dagen, modus), maanden = maandenVooruit();
  const gevonden = maanden.filter((m) => pm[m]);
  const score = (x) => waardeer(x, modus);
  const topMaand = [...gevonden].sort((a, c) => score(pm[a]) - score(pm[c]))[0];

  $("#gVlag").src = vlagUrl(b.iso, 80);
  $("#gNaam").textContent = `${b.stad}, ${b.naam}`;
  $("#kies").value = b.code;
  $("#seizoen").textContent = b.uitleg;
  $("#melding").hidden = gevonden.length > 0;
  if (!gevonden.length) $("#melding").textContent = DATA.bijgewerkt
    ? `Voor ${b.naam} is vanaf de gekozen vliegvelden nog geen vliegprijs bekend. Het weer en het verblijf staan er wel; zoek de vlucht via de knoppen.`
    : "Vliegprijzen worden geladen.";

  if (!gekozenMaand || !maanden.includes(gekozenMaand)) gekozenMaand = topMaand
    || maanden.find((m) => b.soort[+m.slice(5) - 1] === "z" && !b.druk[+m.slice(5) - 1]) || maanden[0];

  $("#maanden").innerHTML = maanden.map((m) => {
    const i = +m.slice(5) - 1, r = pm[m];
    return `<button class="maand ${m === topMaand ? "beste" : ""} ${m === gekozenMaand ? "gekozen" : ""}" data-m="${m}" type="button" aria-pressed="${m === gekozenMaand}">
      <span class="m">${MAANDEN[i]} ${m.slice(0, 4)}${b.druk[i] ? `<span class="druk" title="vakantie, druk">${icoon("i-vuur")}</span>` : ""}</span>
      <span class="temp" title="${WEER[b.soort[i]]}">${weerIcoon(b, i)}${b.temp[i]}°</span>
      <span class="p">${r ? euro(r.prijs) : '<span class="leeg">nog geen prijs</span>'}</span>
      <span class="k">${r ? `${r.van.code}, ${uurmin(r.totH) || "?"} onderweg${lang(r) ? " ⚠" : ""}` : "tik om de prijs op Google te zoeken"}</span>
      ${r && !r.past ? `<span class="k">${r.nachten} nachten</span>` : ""}</button>`;
  }).join("");
  document.querySelectorAll(".maand").forEach((el) => el.onclick = () => { gekozenMaand = el.dataset.m; opslaan(); tekenReis(); });

  const r = pm[gekozenMaand], i = +gekozenMaand.slice(5) - 1;
  const heen = r ? r.heen : gekozenMaand + "-15", terug = r ? r.terug : plusDagen(heen, dagen);
  const nachten = Math.round((new Date(terug) - new Date(heen)) / 864e5);
  const vlucht = r ? r.prijs * pers : null, verblijf = verblijfPerNacht(b, v, pers) * nachten;
  const van = r ? r.van : vertrek[0] || VERTREK[0];
  const L = links(van.code, b, heen, terug, pers, r && r.link);
  $("#detail").innerHTML = `<div>
      <h3>Jouw reis in ${MAAND_LANG[i]} ${gekozenMaand.slice(0, 4)}</h3>
      <div class="groot">${vlucht !== null ? euro(vlucht + verblijf) : euro(verblijf) + " + vlucht"}</div>
      <ul class="lijst">
        ${r ? `<li>${icoon("i-vliegtuig")}<span>Vlucht ${euro(r.prijs)} p.p., samen <b>${euro(vlucht)}</b>, vanaf <img class="vlag" src="${vlagUrl(VLAG_LAND[van.land])}" alt=""> ${van.stad}${r.airline ? " met " + r.airline : ""}</span></li>
          <li>${icoon("i-vertrek")}<span>Heen <b>${nlDatum(heen)}</b>${r.reisH ? ` ${r.reisH.vertrek.uur}, aankomst ${nlDatum(r.reisH.aankomst.dag)} ${r.reisH.aankomst.uur}` : ""}: ${onderweg(r.totH, r.minH, r.ovH)}</span></li>
          <li>${icoon("i-vertrek")}<span>Terug <b>${nlDatum(terug)}</b>${r.reisT ? ` ${r.reisT.vertrek.uur}, aankomst ${nlDatum(r.reisT.aankomst.dag)} ${r.reisT.aankomst.uur}` : ""}: ${onderweg(r.totT, r.minT, r.ovT)}</span></li>
          ${lang(r) ? `<li>${icoon("i-klok")}<span><b>Let op:</b> lange reis door een lange overstap. Kies hierboven "Max. onderweg" of "Prijs én reistijd" voor een snellere vlucht.</span></li>` : ""}`
          : `<li>${icoon("i-vliegtuig")}<span>Voor deze maand is nog geen vliegprijs bekend. Tik op <b>Google Flights</b>: die zoekt de actuele prijs voor ${nlDatum(heen)} tot ${nlDatum(terug)}.</span></li>`}
        <li>${icoon("i-bed")}<span>${VERBLIJF[v]}, ${nachten} nachten: <b>${euro(verblijf)}</b> (schatting)</span></li>
        <li>${weerIcoon(b, i)}<span>${WEER[b.soort[i]]}, gemiddeld ${b.temp[i]} °C overdag${b.druk[i] ? ", vakantietijd dus druk" : ""}</span></li>
        ${r && !r.past ? `<li>${icoon("i-kalender")}<span>Voor ${dagen} dagen is geen prijs bekend; dit is de dichtstbijzijnde reis van ${nachten} nachten.</span></li>` : ""}
      </ul></div>
    <div class="knoppen">
      ${L.avia ? `<a class="knop" href="${L.avia}" target="_blank" rel="noopener">Deze vlucht bekijken</a>` : ""}
      <a class="knop ${L.avia ? "licht" : ""}" href="${L.gf}" target="_blank" rel="noopener">Google Flights</a>
      <a class="knop licht" href="${L.sky}" target="_blank" rel="noopener">Skyscanner</a>
      <a class="knop licht" href="${L.booking}" target="_blank" rel="noopener">Hotels op Booking</a>
      <a class="knop licht" href="${L.airbnb}" target="_blank" rel="noopener">Airbnb</a>
      <p class="noot">De bovenste knop opent precies deze vlucht bij Aviasales. Google en Skyscanner zoeken opnieuw, dus hun prijs kan iets afwijken. Bagage is meestal niet inbegrepen.</p>
    </div>`;

  const rijen = vertrek.map((o) => {
    const zelf = beste(vluchtenVoor(b, o, gekozenMaand), dagen, modus);
    const per = maanden.map((m) => beste(vluchtenVoor(b, o, m), dagen, "prijs")).filter(Boolean).sort((a, c) => a.prijs - c.prijs);
    return { o, zelf, goedkoopst: per[0] };
  }).sort((a, c) => (a.zelf ? score(a.zelf) : 1e15) - (c.zelf ? score(c.zelf) : 1e15) || (a.goedkoopst?.prijs ?? 1e9) - (c.goedkoopst?.prijs ?? 1e9));
  $("#tabel").innerHTML = `<tr><th>Vertrek</th><th>${MAANDEN[i]} p.p.</th><th>Onderweg heen</th><th>Goedkoopste maand</th><th></th></tr>` +
    rijen.map(({ o, zelf, goedkoopst }) => {
      const l = zelf ? links(o.code, b, zelf.heen, zelf.terug, pers, zelf.link) : links(o.code, b, heen, terug, pers);
      return `<tr><td><img class="vlag" src="${vlagUrl(VLAG_LAND[o.land])}" alt=""> ${o.stad}</td>
        <td>${zelf ? "<b>" + euro(zelf.prijs) + "</b>" : '<span class="leeg">geen</span>'}</td>
        <td>${zelf ? (uurmin(zelf.totH) || "?") + ", " + overst(zelf.ovH) : ""}</td>
        <td>${goedkoopst ? MAANDEN[+goedkoopst.heen.slice(5, 7) - 1] + " " + euro(goedkoopst.prijs) : '<span class="leeg">geen</span>'}</td>
        <td><a href="${l.avia || l.gf}" target="_blank" rel="noopener">Bekijk</a></td></tr>`;
    }).join("");
}

function teken() { opslaan(); tekenDeals(); tekenReis(); }

function credits() {
  const regels = BESTEMMINGEN.filter((b) => FOTOS[b.code]).map((b) => {
    const f = FOTOS[b.code];
    return `<li>${b.stad}: <a href="${f.pagina}">${f.maker}</a> (${f.licentie})</li>`;
  }).join("");
  $("#credits").insertAdjacentHTML("beforeend", regels);
}

function start() {
  $("#vanaf").insertAdjacentHTML("beforeend", ["NL", "BE", "DE"].map((l) =>
    `<optgroup label="${({ NL: "Nederland", BE: "België", DE: "Duitsland" })[l]}">${VERTREK.filter((o) => o.land === l).map((o) => `<option value="${o.code}">${o.stad}</option>`).join("")}</optgroup>`).join(""));
  $("#kies").innerHTML = [...BESTEMMINGEN].sort((x, y) => x.naam.localeCompare(y.naam, "nl"))
    .map((b) => `<option value="${b.code}">${b.naam} (${b.stad})</option>`).join("");
  $("#kies").addEventListener("change", (e) => { gekozenBest = e.target.value; gekozenMaand = null; teken(); });
  const s = laden();
  if (s.b && BESTEMMINGEN.some((b) => b.code === s.b)) gekozenBest = s.b;
  for (const [k, id] of [["p", "#pers"], ["d", "#dagen"], ["v", "#verblijf"], ["m", "#modus"], ["a", "#vanaf"], ["x", "#max"]]) {
    if (s[k] !== undefined && [...$(id).options].some((o) => o.value === String(s[k]))) $(id).value = s[k];
  }
  document.querySelectorAll(".velden select, #landen input").forEach((el) => el.addEventListener("change", () => { gekozenMaand = null; teken(); }));
  $("#zoek").addEventListener("input", tekenDeals);
  $("#zoek").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#deals").scrollIntoView({ behavior: "smooth" }); } });
  $("#vind").addEventListener("click", () => { teken(); $("#deals").scrollIntoView({ behavior: "smooth", block: "start" }); });

  // onderbalk: laat zien in welk deel je bent
  const tabs = document.querySelectorAll(".tabbar a");
  const io = new IntersectionObserver((items) => items.forEach((it) => {
    if (it.isIntersecting) tabs.forEach((t) => t.setAttribute("aria-current", String(t.dataset.tab === it.target.id)));
  }), { rootMargin: "-45% 0px -50% 0px" });
  ["zoeken", "deals", "reis"].forEach((id) => io.observe(document.getElementById(id)));

  teken();
  const t = Math.floor(Date.now() / 6e5);
  Promise.all([
    fetch("data/prijzen.json?t=" + t, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch("data/fotos.json?t=" + t).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]).then(([d, f]) => {
    if (d && d.vluchten) DATA = d;
    FOTOS = f || {};
    credits();
    if (DATA.bijgewerkt) $("#bron").textContent = `Vliegprijzen bijgewerkt op ${new Date(DATA.bijgewerkt).toLocaleString("nl-NL")} (Aviasales/Travelpayouts, elke dag ververst). Weer en verblijf zijn gemiddelden en schattingen.`;
    gekozenMaand = null; teken();
  });
}
start();
