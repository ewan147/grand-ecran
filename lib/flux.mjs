// Relais local d'un flux vidéo HLS (.m3u8) pour la page « Grand écran » (public/match.html). Demande d'Ewan du 28/11/2026.
//
// Pourquoi : le lecteur de la page tourne sur http://localhost:4380 ; les serveurs vidéo n'acceptent souvent les lectures
// que depuis leur propre site (règle CORS du navigateur). Le Pont relit donc le flux lui-même et le repasse à la page.
// Ce relais ne fait que transmettre : un flux protégé contre la copie (DRM Widevine / PlayReady / FairPlay, ou
// SAMPLE-AES) est REFUSÉ, jamais contourné. Il n'écoute que la machine (127.0.0.1) et refuse les appels venus
// d'autres sites. Le journal (data/flux.log) note l'hôte et le code de réponse, jamais l'adresse complète
// (elle contient le jeton d'accès).

const LISTE = /mpegurl|m3u8/i;

/** Hôtes interdits : la machine et le réseau local (le relais ne doit pas servir de porte d'entrée). */
export function adresseAutorisee(texte) {
  let u;
  try {
    u = new URL(texte);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const h = u.hostname.replace(/^\[|\]$/g, "");
  return !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|::1$|fc|fd|fe80)/i.test(h) && !h.endsWith(".local");
}

/** Le flux est-il protégé contre la copie ? Rend la raison, ou null. (AES-128 « identity » = chiffrement HLS simple, pas un DRM.) */
export function protectionDrm(liste) {
  for (const l of String(liste).split(/\r?\n/)) {
    if (!/^#EXT-X-(SESSION-)?KEY:/i.test(l)) continue;
    const methode = l.match(/METHOD=([^,\s]+)/i)?.[1] ?? "";
    const format = l.match(/KEYFORMAT="([^"]*)"/i)?.[1] ?? "identity";
    if (/^NONE$/i.test(methode)) continue;
    if (/SAMPLE-AES/i.test(methode) || !/^identity$/i.test(format)) return `protégé contre la copie (${methode}${format !== "identity" ? `, ${format}` : ""})`;
  }
  return null;
}

/** Réécrit chaque adresse d'une liste .m3u8 (lignes et attributs URI="…") pour qu'elle repasse par le relais. */
export function reecrireListe(liste, urlListe, prefixe = "/flux?u=") {
  const relais = (x) => prefixe + encodeURIComponent(new URL(x, urlListe).href);
  return String(liste)
    .split(/\r?\n/)
    .map((l) => {
      const t = l.trim();
      if (!t) return l;
      if (t.startsWith("#")) return l.replace(/URI="([^"]+)"/gi, (_, x) => `URI="${relais(x)}"`);
      return relais(t);
    })
    .join("\n");
}

/** Un appel vient-il de la page du Pont elle-même ? (et pas d'un autre site ouvert dans le navigateur) */
export function appelLocal(entetes, hote) {
  const site = entetes["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const origine = entetes.origin;
  return !origine || origine === `http://${hote}`;
}

/**
 * Sert GET /flux?u=<adresse>. deps : fetch, journal(ligne).
 * Essai 1 : requête simple. Si le serveur refuse (401/403) : essai 2 avec l'en-tête de provenance que le navigateur
 * enverrait en regardant le match sur le site d'origine (`referer`, donné par la page).
 */
export async function relayer(req, res, { fetch: chercher = fetch, journal = () => {} } = {}) {
  const params = new URL(req.url, "http://x").searchParams;
  const adresse = params.get("u") || "";
  const provenance = params.get("r") || "";
  const repondre = (code, texte) => res.writeHead(code, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }).end(texte);
  if (!appelLocal(req.headers, req.headers.host)) return repondre(403, "Appel refusé : seule la page du Pont peut utiliser ce relais.");
  if (!adresseAutorisee(adresse)) return repondre(400, "Adresse refusée (http/https public seulement).");
  const hote = new URL(adresse).host;
  const entetes = { "user-agent": req.headers["user-agent"] || "Mozilla/5.0", accept: "*/*" };
  if (req.headers.range) entetes.range = req.headers.range;
  let r;
  try {
    r = await chercher(adresse, { headers: entetes, redirect: "follow" });
    if ((r.status === 401 || r.status === 403) && adresseAutorisee(provenance)) {
      journal(`${hote} : ${r.status} sans provenance, nouvel essai avec celle du site d'origine`);
      const o = new URL(provenance).origin;
      r = await chercher(adresse, { headers: { ...entetes, referer: o + "/", origin: o }, redirect: "follow" });
    }
  } catch (e) {
    journal(`${hote} : injoignable (${e.message})`);
    return repondre(502, `Serveur vidéo injoignable : ${e.message}`);
  }
  const type = r.headers.get("content-type") || "";
  if (!r.ok) {
    journal(`${hote} : refus ${r.status}`);
    return repondre(r.status, `Le serveur vidéo répond ${r.status}.`);
  }
  if (LISTE.test(type) || /\.m3u8(\?|$)/i.test(new URL(r.url || adresse).pathname)) {
    const texte = await r.text();
    const drm = protectionDrm(texte);
    if (drm) {
      journal(`${hote} : liste ${drm} → refusée`);
      return repondre(451, `Flux ${drm} : il ne se lit que sur le site d'origine.`);
    }
    const suffixe = provenance ? `&r=${encodeURIComponent(provenance)}` : "";
    const corps = reecrireListe(texte, r.url || adresse).replace(/(\/flux\?u=[^\s"]+)/g, `$1${suffixe}`);
    journal(`${hote} : liste ${texte.split("\n").length} lignes, ok`);
    return res.writeHead(200, { "content-type": "application/vnd.apple.mpegurl", "cache-control": "no-store" }).end(corps);
  }
  const sortie = { "content-type": type || "application/octet-stream", "cache-control": "no-store" };
  for (const k of ["content-length", "content-range", "accept-ranges"]) if (r.headers.get(k)) sortie[k] = r.headers.get(k);
  res.writeHead(r.status, sortie);
  if (!r.body) return res.end();
  for await (const morceau of r.body) res.write(morceau);
  res.end();
}
