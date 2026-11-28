// Trouve tout seul l'adresse du flux vidéo (.m3u8) d'une page de match : ce qu'Ewan faisait à la main dans
// « Réseau » (Ctrl+Maj+I). La page est ouverte dans l'Opera robot (profil dédié, bureau caché, son coupé) ; on écoute
// ses requêtes réseau, y compris celles du lecteur dans son iframe, et les réponses JSON qui contiennent l'adresse.
//
// Garde-fous : on ne clique QUE sur un bouton dont le texte parle de TV / vidéo et qui ne porte aucune cote ; jamais
// de pari, jamais de formulaire. Si le lecteur demande une licence DRM (Widevine, PlayReady, FairPlay), on le dit et
// on s'arrête : un flux protégé contre la copie n'est pas contourné.

import { connecterCdp } from "./cdp.mjs";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Une liste HLS (.m3u8) du match ? Pur. Pas celles de Twitch : la page de match Winamax affiche aussi, à côté,
 * la chaîne Twitch « winamaxsport » (vu le 28/11 : ttvnw.net), qui n'est pas le match.
 */
export function estListe(url) {
  try {
    const u = new URL(url);
    return /\.m3u8$/i.test(u.pathname) && !/(^|\.)(ttvnw\.net|twitch\.tv|jtvnw\.net)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/** Une demande de licence DRM ? Pur. */
export function estLicenceDrm(url, methode = "GET") {
  return /widevine|playready|fairplay|drmtoday|\/licen[cs]e|\/drm\//i.test(url) && methode === "POST";
}

/** Adresses .m3u8 écrites dans un texte (JSON, HTML, JavaScript), « \/ » compris. Pur. */
export function fluxDansTexte(texte) {
  const t = String(texte).replace(/\\\//g, "/").replace(/\\u0026/g, "&");
  return [...new Set([...t.matchAll(/https?:\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/gi)].map((m) => m[0]))];
}

/** Parmi les listes vues, la principale (« master » : celle qui annonce les qualités), sinon la première. Pur. */
export function choisirFlux(vues) {
  const maitre = vues.find((v) => /master|index|playlist|manifest/i.test(new URL(v).pathname));
  return maitre || vues[0] || null;
}

// Exécuté DANS la page : un clic prudent sur le bouton qui lance la vidéo du match.
export const SCRIPT_CLIC = `(() => {
  const texte = (e) => (e.innerText || e.getAttribute("aria-label") || e.title || "").trim();
  const els = [...document.querySelectorAll('button, a, [role="button"], [class*="tv" i], [class*="stream" i], [class*="video" i]')];
  const bon = (e) => { const t = texte(e); return t.length > 0 && t.length < 40 && /winamax\\s*tv|regarder|voir le match|streaming|live tv|vid[ée]o/i.test(t) && !/\\d+[.,]\\d{2}/.test(t); };
  const cible = els.find(bon);
  const vus = els.map(texte).filter((t) => t && t.length < 40 && /tv|live|stream|vid|regard/i.test(t)).slice(0, 12);
  if (!cible) return JSON.stringify({ clic: null, vus });
  cible.click();
  return JSON.stringify({ clic: texte(cible), vus });
})()`;

// Exécuté DANS la page en cas d'échec : titre, et y a-t-il des boutons « Se connecter / S'inscrire » (donc pas connecté) ?
export const SCRIPT_DIAGNOSTIC = `(() => {
  const boutons = [...document.querySelectorAll('button, a')].map((e) => (e.innerText || '').trim()).filter((t) => t && t.length < 30);
  return JSON.stringify({ titre: document.title, motsConnexion: boutons.some((t) => /^(se connecter|connexion|s'inscrire|inscription)$/i.test(t)) });
})()`;

/**
 * @param {object} o
 * @param {string} o.adresseWs  WebSocket CDP du navigateur (opera.mjs)
 * @param {string} o.url        page du match
 * @returns {{ flux: string, site: string, fermer: () => Promise<void> }}
 */
export async function trouverFlux({ adresseWs, url, delaiMs = 45_000, journal = () => {}, capture = null }) {
  const cdp = await connecterCdp(adresseWs);
  const vues = []; // listes réellement demandées par le lecteur : les plus sûres
  const lues = []; // adresses seulement écrites dans une réponse (JSON du fournisseur…) : en secours
  const requetes = new Map(); // requestId → { url, sessionId } pour lire les réponses JSON
  let drm = null;
  const { targetId } = await cdp.envoyer("Target.createTarget", { url: "about:blank" });
  // Opera rouvre les onglets de la fois d'avant (réglage « reprendre là où j'en étais », voulu pour garder la
  // connexion) : on les ferme, sinon d'anciennes pages de match tourneraient en fond.
  const { targetInfos = [] } = await cdp.envoyer("Target.getTargets").catch(() => ({}));
  for (const t of targetInfos) if (t.type === "page" && t.targetId !== targetId) await cdp.envoyer("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
  const fermer = async () => {
    await cdp.envoyer("Target.closeTarget", { targetId }).catch(() => {});
    cdp.fermer();
  };
  try {
    const { sessionId } = await cdp.envoyer("Target.attachToTarget", { targetId, flatten: true });
    const preparer = async (sid) => {
      await cdp.envoyer("Network.enable", {}, sid).catch(() => {});
      // Les iframes d'autres sites (le lecteur vidéo) sont des cibles à part : on s'y attache aussi.
      await cdp.envoyer("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sid).catch(() => {});
      await cdp.envoyer("Runtime.runIfWaitingForDebugger", {}, sid).catch(() => {});
    };
    cdp.ecouter(async (m) => {
      const p = m.params || {};
      if (m.method === "Target.attachedToTarget") return preparer(p.sessionId);
      if (m.method === "Network.requestWillBeSent") {
        const u = p.request?.url || "";
        if (estListe(u) && !vues.includes(u)) { vues.push(u); journal(`liste vue : ${new URL(u).host}`); }
        if (estLicenceDrm(u, p.request?.method)) drm = new URL(u).host;
        return;
      }
      // Seulement les petites réponses JSON des appels XHR/fetch : lire TOUTES les réponses (scripts, textes) bloquait
      // la page Winamax (mesuré le 28/11 : Runtime.evaluate sans réponse pendant 30 s, flux jamais vu).
      if (m.method === "Network.responseReceived" && /json/i.test(p.response?.mimeType || "") && /XHR|Fetch/.test(p.type) && !estListe(p.response?.url || "")) {
        requetes.set(p.requestId, m.sessionId);
        return;
      }
      if (m.method === "Network.loadingFinished" && requetes.has(p.requestId)) {
        const sid = requetes.get(p.requestId);
        requetes.delete(p.requestId);
        if (p.encodedDataLength > 300_000) return;
        try {
          const r = await cdp.envoyer("Network.getResponseBody", { requestId: p.requestId }, sid);
          const corps = r.base64Encoded ? Buffer.from(r.body, "base64").toString("utf8") : r.body;
          for (const u of fluxDansTexte(corps)) if (!lues.includes(u)) { lues.push(u); journal(`adresse lue dans une réponse : ${new URL(u).host}`); }
        } catch {}
      }
    });
    await preparer(sessionId);
    await cdp.envoyer("Page.enable", {}, sessionId);
    await cdp.envoyer("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId).catch(() => {});
    journal(`ouverture de la page du match`);
    await cdp.envoyer("Page.navigate", { url }, sessionId);

    const debut = Date.now();
    let premiereLue = 0;
    const clics = [12_000, 24_000];
    while (Date.now() - debut < delaiMs) {
      await dormir(1000);
      // Une adresse seulement lue dans une réponse : on laisse 6 s au lecteur pour la demander vraiment.
      if (lues.length && !premiereLue) premiereLue = Date.now();
      if (vues.length || (premiereLue && Date.now() - premiereLue > 6_000)) {
        await dormir(2500); // laisse arriver la liste principale ET ses qualités
        const flux = choisirFlux(vues) || choisirFlux(lues);
        journal(`flux trouvé en ${Math.round((Date.now() - debut) / 1000)} s (${vues.length} liste(s) demandée(s), ${lues.length} lue(s))`);
        return { flux, site: url, fermer, vues: [...vues], lues: [...lues] };
      }
      if (drm) throw new Error(`le lecteur demande une licence DRM (${drm}) : vidéo protégée contre la copie, lisible seulement sur le site.`);
      if (clics.length && Date.now() - debut > clics[0]) {
        clics.shift();
        const r = await cdp.envoyer("Runtime.evaluate", { expression: SCRIPT_CLIC, returnByValue: true }, sessionId).catch((e) => (journal(`lecture de la page impossible : ${e.message}`), null));
        if (r?.exceptionDetails) journal(`script de clic en erreur : ${r.exceptionDetails.exception?.description?.slice(0, 120) ?? r.exceptionDetails.text}`);
        const v = r?.result?.value ? JSON.parse(r.result.value) : null;
        journal(v?.clic ? `clic sur « ${v.clic} »` : `aucun bouton vidéo trouvé (vus : ${(v?.vus || []).join(" | ") || "rien"})`);
      }
    }
    // Diagnostic : ce que le robot voyait (capture + début du texte de la page), pour comprendre sans deviner.
    const d = await cdp.envoyer("Runtime.evaluate", { expression: SCRIPT_DIAGNOSTIC, returnByValue: true }, sessionId).catch((e) => (journal(`lecture de la page impossible : ${e.message}`), null));
    if (d?.exceptionDetails) journal(`script de diagnostic en erreur : ${d.exceptionDetails.exception?.description?.slice(0, 120) ?? d.exceptionDetails.text}`);
    const diag = d?.result?.value ? JSON.parse(d.result.value) : null;
    if (capture) {
      const img = await cdp.envoyer("Page.captureScreenshot", { format: "jpeg", quality: 70 }, sessionId).catch(() => null);
      if (img?.data) capture(Buffer.from(img.data, "base64"));
    }
    journal(`aucun flux en ${delaiMs / 1000} s · page « ${diag?.titre ?? "?"} » · ${diag?.motsConnexion ? "boutons de connexion visibles" : "pas de bouton de connexion vu"}`);
    if (diag?.motsConnexion) throw new Error("Winamax te demande de te connecter : clique « Se connecter à Winamax », connecte-toi dans la fenêtre, ferme-la, puis reclique le match.");
    throw new Error("aucune vidéo trouvée sur la page du match (capture enregistrée : data/derniere-page.jpg). Ce match a-t-il le logo Winamax TV ?");
  } catch (e) {
    await fermer();
    throw e;
  }
}
