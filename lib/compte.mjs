// Est-on connecté à Winamax dans l'Opera du projet ? On lit les boutons de la page, comme un humain :
// « Se connecter / S'inscrire » visibles = pas connecté ; « Mon compte », « Déconnexion » ou un solde en € = connecté.
// Lecture seule : aucun clic.

import { connecterCdp } from "./cdp.mjs";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
export const PAGE_TEST = "https://www.winamax.fr/paris-sportifs";

export const SCRIPT_COMPTE = `(() => {
  const textes = [...document.querySelectorAll('button, a, [role="button"]')]
    .map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim()).filter((t) => t && t.length < 40);
  return JSON.stringify({
    url: location.href, nb: textes.length,
    motsConnexion: textes.some((t) => /^(se connecter|connexion|s'identifier|s'inscrire|inscription|créer un compte)$/i.test(t)),
    motsCompte: textes.some((t) => /mon compte|d[ée]connexion|se d[ée]connecter|mon profil|\\d[\\d\\s]*[,.]\\d{2}\\s?€|€\\s?\\d/i.test(t)),
  });
})()`;

/** Pur : « connecte », « non-connecte » ou « inconnu » (page pas encore chargée, ou interface changée). */
export function etatDepuis(diag) {
  if (!diag || diag.nb < 5) return "inconnu";
  if (diag.motsConnexion) return "non-connecte";
  if (diag.motsCompte) return "connecte";
  return "inconnu";
}

async function evaluer(cdp, sessionId) {
  const r = await cdp.envoyer("Runtime.evaluate", { expression: SCRIPT_COMPTE, returnByValue: true }, sessionId).catch(() => null);
  return r?.result?.value ? JSON.parse(r.result.value) : null;
}

/** Dans la fenêtre de connexion ouverte : l'état de son onglet Winamax, sans rien ouvrir. */
export async function etatFenetre(adresseWs) {
  const cdp = await connecterCdp(adresseWs);
  try {
    const { targetInfos = [] } = await cdp.envoyer("Target.getTargets");
    const page = targetInfos.find((t) => t.type === "page" && /winamax\.fr/.test(t.url));
    if (!page) return "inconnu";
    const { sessionId } = await cdp.envoyer("Target.attachToTarget", { targetId: page.targetId, flatten: true });
    const etat = etatDepuis(await evaluer(cdp, sessionId));
    await cdp.envoyer("Target.detachFromTarget", { sessionId }).catch(() => {});
    return etat;
  } finally {
    cdp.fermer();
  }
}

/** Dans l'Opera robot (caché) : ouvre une page Winamax, attend qu'elle soit lue (20 s au plus), la referme. */
export async function verifierCompte(adresseWs) {
  const cdp = await connecterCdp(adresseWs);
  const { targetId } = await cdp.envoyer("Target.createTarget", { url: "about:blank" });
  try {
    const { sessionId } = await cdp.envoyer("Target.attachToTarget", { targetId, flatten: true });
    await cdp.envoyer("Page.enable", {}, sessionId);
    await cdp.envoyer("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId).catch(() => {});
    await cdp.envoyer("Page.navigate", { url: PAGE_TEST }, sessionId);
    let etat = "inconnu";
    for (let i = 0; i < 20 && etat === "inconnu"; i++) {
      await dormir(1000);
      etat = etatDepuis(await evaluer(cdp, sessionId));
    }
    return etat;
  } finally {
    await cdp.envoyer("Target.closeTarget", { targetId }).catch(() => {});
    cdp.fermer();
  }
}
