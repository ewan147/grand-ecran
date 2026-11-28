// Opera GX du projet : un profil DÉDIÉ (data/profil-opera), jamais l'Opera de tous les jours d'Ewan.
// Robot : lancé sur le bureau Windows caché « PontIA-robots » (bureau-cache.ps1, recette du Pont IA du 12/11),
// donc aucune fenêtre ni animation ; son coupé (--mute-audio) : le son sort de la page Grand écran.
// Connexion : la même fenêtre, VISIBLE, où Ewan se connecte lui-même à Winamax (jamais de mot de passe tapé par un robot).

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_BUREAU = fileURLToPath(new URL("./bureau-cache.ps1", import.meta.url));
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export function trouverOpera() {
  const chemins = [
    process.env.OPERA_PATH,
    join(process.env.LOCALAPPDATA || "", "Programs", "Opera GX", "opera.exe"),
    join(process.env.LOCALAPPDATA || "", "Programs", "Opera", "opera.exe"),
  ].filter(Boolean);
  return chemins.find((p) => existsSync(p)) || null;
}

/** Arguments d'Opera. Pur, testé. */
export function argumentsOpera({ profil, port, url, visible }) {
  const a = [
    `--user-data-dir=${profil}`,
    `--remote-debugging-port=${port}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-blink-features=AutomationControlled",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--autoplay-policy=no-user-gesture-required",
  ];
  if (!visible) a.push("--mute-audio", "--window-size=1280,900");
  a.push(url);
  return a;
}

/**
 * Réglages du profil, écrits Opera fermé. « Reprendre là où j'en étais » (restore_on_startup = 1) : sans lui, Opera
 * jette au démarrage les cookies « de session » — or la connexion Winamax tient dans PHPSESSID, un cookie de session
 * (vu dans le profil le 28/11 : connexion faite à 12:31, perdue au lancement suivant du robot). Pur sur l'objet.
 */
export function reglerPreferences(prefs) {
  prefs.session = { ...(prefs.session || {}), restore_on_startup: 1 };
  prefs.profile = { ...(prefs.profile || {}), exit_type: "Normal", exited_cleanly: true };
  return prefs;
}

function ecrirePreferences(profil) {
  const dossier = join(profil, "Default");
  const fichier = join(dossier, "Preferences");
  mkdirSync(dossier, { recursive: true });
  let prefs = {};
  try { prefs = JSON.parse(readFileSync(fichier, "utf8")); } catch {}
  writeFileSync(fichier, JSON.stringify(reglerPreferences(prefs)), "utf8");
}

/** Les opera.exe de CE profil seulement (jamais ceux d'Ewan ni des autres robots). */
function pidsDuProfil(profil) {
  const cle = profil.replace(/'/g, "''");
  try {
    const sortie = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `Get-CimInstance Win32_Process -Filter "Name='opera.exe'" | Where-Object { $_.CommandLine -like '*${cle}*' } | ForEach-Object { $_.ProcessId }`],
    { encoding: "utf8", windowsHide: true });
    return sortie.split(/\s+/).filter(Boolean).map(Number);
  } catch {
    return [];
  }
}

export function creerOpera({ profil, port }) {
  const base = `http://127.0.0.1:${port}`;

  async function versionCdp() {
    try {
      const r = await fetch(`${base}/json/version`, { signal: AbortSignal.timeout(2000) });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  }

  /** Fermeture propre (cookies de session écrits), puis arrêt forcé de CE profil s'il traîne. */
  async function fermer() {
    const v = await versionCdp();
    if (v?.webSocketDebuggerUrl) {
      try {
        const ws = new WebSocket(v.webSocketDebuggerUrl);
        await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; setTimeout(ko, 3000); });
        ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
        await dormir(1500);
        ws.close();
      } catch {}
    }
    for (let i = 0; i < 10; i++) {
      const pids = pidsDuProfil(profil);
      if (!pids.length) return;
      if (i >= 4) for (const p of pids) try { process.kill(p); } catch {}
      await dormir(500);
    }
  }

  /** Lance Opera (caché par défaut) et attend son port de débogage. Rend l'adresse WebSocket du navigateur. */
  async function lancer({ visible = false, url = "about:blank" } = {}) {
    const exe = trouverOpera();
    if (!exe) throw new Error("Opera GX introuvable (définis OPERA_PATH vers opera.exe).");
    mkdirSync(profil, { recursive: true });
    await fermer();
    ecrirePreferences(profil);
    const args = argumentsOpera({ profil, port, url, visible });
    if (visible) spawn(exe, args, { detached: true, stdio: "ignore" }).unref();
    else {
      const demande = Buffer.from(JSON.stringify({ exe, args }), "utf8").toString("base64");
      spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT_BUREAU, "-Demande", demande],
        { stdio: "ignore", windowsHide: true }).unref();
    }
    for (let i = 0; i < 80; i++) {
      const v = await versionCdp();
      if (v?.webSocketDebuggerUrl) return v.webSocketDebuggerUrl;
      await dormir(500);
    }
    throw new Error(`Opera n'a pas ouvert son port de débogage (${port}) en 40 s.`);
  }

  /**
   * Le navigateur robot déjà lancé, ou un nouveau (caché). Jamais la fenêtre de connexion d'Ewan : la fermer en
   * pleine connexion la ferait échouer (vu le 28/11 : connexion et recherche se coupaient l'une l'autre).
   */
  async function navigateur() {
    const v = await versionCdp();
    if (v && etat.connexionOuverte) throw Object.assign(new Error("la fenêtre de connexion Winamax est encore ouverte : connecte-toi, ferme-la, puis reclique le match."), { code: 409 });
    etat.connexionOuverte = false;
    return v?.webSocketDebuggerUrl || lancer({ visible: false });
  }

  const etat = { connexionOuverte: false };
  async function ouvrirConnexion(url) {
    await lancer({ visible: true, url });
    etat.connexionOuverte = true;
  }

  return {
    lancer, fermer, navigateur, ouvrirConnexion,
    enMarche: async () => !!(await versionCdp()),
    adresseWs: async () => (await versionCdp())?.webSocketDebuggerUrl || null,
    connexionOuverte: async () => (etat.connexionOuverte = etat.connexionOuverte && !!(await versionCdp())),
  };
}
