// Les matchs en direct diffusés sur Winamax TV, lus sur la page publique « live » (sans compte), comme le relevé de
// cotes de paris-sportif (scripts/winamax/winamax.mjs, analyse du 12/10/2026) : la page embarque tout dans
// `PRELOADED_STATE`. Un match diffusé porte tvChannels = "WINAMAXTV" (vu le 28/11/2026 : 18 matchs sur 19 en direct).

export const PAGE_LIVE = "https://www.winamax.fr/paris-sportifs/live";
export const urlMatch = (id) => `https://www.winamax.fr/paris-sportifs/match/${id}`;

const SPORTS = { 1: "Football", 2: "Basket", 3: "Baseball", 4: "Hockey", 5: "Tennis", 6: "Handball", 12: "Rugby", 16: "Football américain", 23: "Volley", 117: "MMA" };

/** L'objet PRELOADED_STATE d'une page (comptage d'accolades hors chaînes), ou null. Pur. */
export function extraireEtat(html) {
  const i = String(html ?? "").indexOf("PRELOADED_STATE");
  if (i < 0) return null;
  const debut = html.indexOf("{", i);
  if (debut < 0) return null;
  let profondeur = 0, dansChaine = false, echappe = false;
  for (let k = debut; k < html.length; k++) {
    const c = html[k];
    if (dansChaine) {
      if (echappe) echappe = false;
      else if (c === "\\") echappe = true;
      else if (c === '"') dansChaine = false;
      continue;
    }
    if (c === '"') dansChaine = true;
    else if (c === "{") profondeur++;
    else if (c === "}" && --profondeur === 0) {
      try {
        return JSON.parse(html.slice(debut, k + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Les matchs diffusés sur Winamax TV, en direct d'abord. Pur. */
export function matchsTv(etat) {
  return Object.values(etat?.matches ?? {})
    .filter((m) => m && m.tvChannels === "WINAMAXTV" && m.competitor1Name && m.competitor2Name)
    .map((m) => ({
      id: m.matchId,
      titre: `${m.competitor1Name} – ${m.competitor2Name}`,
      sport: SPORTS[m.sportId] || `Sport ${m.sportId}`,
      enDirect: m.status === "LIVE",
      score: m.score || null,
      temps: m.matchtime || m.periodName || null,
      debut: m.matchStart ? new Date(m.matchStart * 1000).toISOString() : null,
      url: urlMatch(m.matchId),
    }))
    .sort((a, b) => b.enDirect - a.enDirect || String(a.debut).localeCompare(String(b.debut)));
}

/** Lit la page live (une requête, comme un visiteur). */
export async function lireMatchsTv(chercher = fetch) {
  const r = await chercher(PAGE_LIVE, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134 Safari/537.36" } });
  if (!r.ok) throw new Error(`winamax.fr répond ${r.status}`);
  const etat = extraireEtat(await r.text());
  if (!etat) throw new Error("page Winamax illisible (site changé ou contrôle anti-robot)");
  return matchsTv(etat);
}
