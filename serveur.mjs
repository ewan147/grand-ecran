// Grand écran : regarder un match de Winamax TV en grand, plus net, avec le son. http://localhost:4390
//
//   GET  /api/matchs     matchs diffusés sur Winamax TV (page publique, sans compte)
//   POST /api/regarder   { id } → l'Opera robot ouvre le match, trouve le flux tout seul → { flux, site }
//   POST /api/connexion  ouvre l'Opera du projet, VISIBLE, sur Winamax : Ewan s'y connecte lui-même, une fois
//   POST /api/arreter    ferme l'onglet du match dans l'Opera robot
//   GET  /api/etat       ce que fait le robot
//   GET  /flux?u=…       relais du flux pour le lecteur (lib/flux.mjs : DRM refusé, appels d'autres sites refusés)
//
// N'écoute que la machine (127.0.0.1). Journal : data/grand-ecran.log (jamais d'adresse complète : elle porte un jeton).

import { createServer } from "node:http";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { relayer } from "./lib/flux.mjs";
import { creerOpera } from "./lib/opera.mjs";
import { trouverFlux } from "./lib/chasseur.mjs";
import { lireMatchsTv, urlMatch } from "./lib/winamax.mjs";
import { reserverPort } from "./lib/port.mjs";
import { etatFenetre, verifierCompte } from "./lib/compte.mjs";

const RACINE = dirname(fileURLToPath(import.meta.url));
const DATA = join(RACINE, "data");
const PORT = Number(process.env.GRAND_ECRAN_PORT || 4390);
mkdirSync(DATA, { recursive: true });

function journal(ligne) {
  const l = `${new Date().toLocaleString("fr-FR")} ${ligne}`;
  console.log(l);
  try { appendFileSync(join(DATA, "grand-ecran.log"), l + "\n", "utf8"); } catch {}
}

const opera = creerOpera({ profil: join(DATA, "profil-opera"), port: reserverPort("grand-ecran:winamax") });
const robot = { occupe: false, message: "prêt", ouvert: null };
let cacheMatchs = { quand: 0, matchs: [] };

// ── État de la connexion Winamax, affiché sur la page : connecte / non-connecte / en-cours / verification / inconnu ──
const FICHIER_COMPTE = join(DATA, "compte.json");
let compte = (() => { try { return JSON.parse(readFileSync(FICHIER_COMPTE, "utf8")); } catch { return { etat: "inconnu" }; } })();
function noterCompte(etat, detail = "") {
  if (compte.etat === etat && compte.detail === detail) return;
  compte = { etat, detail, quand: new Date().toISOString() };
  try { writeFileSync(FICHIER_COMPTE, JSON.stringify(compte), "utf8"); } catch {}
  journal(`compte Winamax : ${etat}${detail ? ` (${detail})` : ""}`);
}

/** Vérifie dans l'Opera robot caché (≈ 15 s) si la connexion est toujours là. */
async function verifierEnFond() {
  if (robot.occupe || (await opera.connexionOuverte())) return;
  robot.occupe = true;
  noterCompte("verification");
  try {
    noterCompte(await verifierCompte(await opera.navigateur()));
  } catch (e) {
    noterCompte("inconnu", e.message);
  } finally {
    robot.occupe = false;
  }
}

/** Fenêtre de connexion ouverte : on regarde toutes les 3 s si Ewan est connecté ; à sa fermeture, on revérifie. */
let surveillance = null;
function surveillerConnexion() {
  clearInterval(surveillance);
  noterCompte("en-cours", "connecte-toi dans la fenêtre Opera, puis ferme-la");
  surveillance = setInterval(async () => {
    if (await opera.connexionOuverte()) {
      const ws = await opera.adresseWs();
      const e = ws ? await etatFenetre(ws).catch(() => "inconnu") : "inconnu";
      if (e === "connecte") noterCompte("en-cours", "connexion vue ✓ ferme maintenant la fenêtre");
      return;
    }
    clearInterval(surveillance);
    surveillance = null;
    await verifierEnFond(); // la connexion a-t-elle survécu à la fermeture de la fenêtre ?
  }, 3000);
}

async function regarder(id) {
  if (!/^\d+$/.test(String(id))) throw Object.assign(new Error("identifiant de match invalide"), { code: 400 });
  if (robot.occupe) throw Object.assign(new Error("une recherche est déjà en cours"), { code: 409 });
  robot.occupe = true;
  try {
    if (robot.ouvert) { await robot.ouvert.fermer(); robot.ouvert = null; }
    robot.message = "ouverture de l'Opera robot (invisible)…";
    const ws = await opera.navigateur();
    robot.message = "recherche de la vidéo du match…";
    const r = await trouverFlux({
      adresseWs: ws, url: urlMatch(id),
      journal: (l) => { robot.message = l; journal(`match ${id} : ${l}`); },
      capture: (octets) => writeFileSync(join(DATA, "derniere-page.jpg"), octets),
    });
    robot.ouvert = r;
    robot.message = "flux trouvé";
    noterCompte("connecte");
    return { flux: r.flux, site: "https://www.winamax.fr" };
  } catch (e) {
    robot.message = `échec : ${e.message}`;
    if (/te connecter/.test(e.message)) noterCompte("non-connecte");
    journal(`match ${id} : échec — ${e.message}`);
    throw e;
  } finally {
    robot.occupe = false;
  }
}

const routes = {
  "GET /api/matchs": async () => {
    if (Date.now() - cacheMatchs.quand > 60_000) cacheMatchs = { quand: Date.now(), matchs: await lireMatchsTv() };
    return { matchs: cacheMatchs.matchs };
  },
  "POST /api/regarder": (corps) => regarder(corps.id),
  "POST /api/connexion": async () => {
    if (robot.occupe) throw Object.assign(new Error("une recherche de vidéo est en cours : attends sa fin, puis reclique."), { code: 409 });
    if (await opera.connexionOuverte()) return { ok: true, message: "La fenêtre de connexion est déjà ouverte (regarde dans la barre des tâches)." };
    if (robot.ouvert) { await robot.ouvert.fermer(); robot.ouvert = null; }
    await opera.ouvrirConnexion("https://www.winamax.fr/paris-sportifs");
    journal("fenêtre de connexion ouverte (visible)");
    surveillerConnexion();
    return { ok: true, message: "Dans la fenêtre Opera : clique « Se connecter » en haut de Winamax, connecte-toi, coche « Se souvenir de moi » si proposé, puis ferme la fenêtre." };
  },
  "POST /api/arreter": async () => {
    if (robot.ouvert) { await robot.ouvert.fermer(); robot.ouvert = null; }
    return { ok: true };
  },
  "POST /api/verifier": async () => {
    if (robot.occupe) throw Object.assign(new Error("le robot est occupé : réessaie dans un instant"), { code: 409 });
    verifierEnFond();
    return { ok: true };
  },
  "GET /api/etat": async () => ({ occupe: robot.occupe, message: robot.message, robotEnMarche: await opera.enMarche(), connexionOuverte: await opera.connexionOuverte(), compte }),
};

const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png" };

function lireCorps(req) {
  return new Promise((ok) => {
    let s = "";
    req.on("data", (d) => (s += d)).on("end", () => { try { ok(JSON.parse(s || "{}")); } catch { ok({}); } });
  });
}

createServer(async (req, res) => {
  const chemin = new URL(req.url, "http://x").pathname;
  const json = (code, o) => res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(o));
  if (req.method === "GET" && chemin === "/flux") {
    try {
      await relayer(req, res, { journal: (l) => journal(`relais : ${l}`) });
    } catch (e) {
      journal(`relais : erreur ${e.message}`);
      if (!res.headersSent) res.writeHead(500).end(e.message);
      else res.end();
    }
    return;
  }
  const route = routes[`${req.method} ${chemin}`];
  if (route) {
    // Les actions (POST) ne viennent que de la page elle-même.
    const site = req.headers["sec-fetch-site"];
    if (req.method === "POST" && site && site !== "same-origin") return json(403, { erreur: "appel refusé" });
    try {
      return json(200, await route(req.method === "POST" ? await lireCorps(req) : {}));
    } catch (e) {
      return json(e.code === 400 || e.code === 409 ? e.code : 500, { erreur: e.message });
    }
  }
  const fichier = chemin === "/" ? "index.html" : chemin.slice(1);
  const ext = fichier.split(".").pop();
  if (req.method === "GET" && /^[\w.-]+$/.test(fichier) && TYPES[ext]) {
    try {
      return res.writeHead(200, { "content-type": `${TYPES[ext]}; charset=utf-8`, "cache-control": "no-store" }).end(readFileSync(join(RACINE, "public", fichier)));
    } catch {}
  }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1", () => journal(`Grand écran prêt : http://localhost:${PORT}`));
