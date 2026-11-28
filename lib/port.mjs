// Port de débogage de l'Opera robot, réservé dans le registre partagé des applis (%LOCALAPPDATA%\arena-bridge\apps.json,
// le même que le Pont IA et les autres projets) : jamais deux robots sur le même port. Plage 9330–9399.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

/** Pur : le port de `cle`, ou le premier libre de la plage. */
export function choisirPort(registre, cle, debut = 9370, fin = 9399) {
  if (registre.apps?.[cle]?.port) return registre.apps[cle].port;
  const pris = new Set(Object.values(registre.apps || {}).map((a) => a.port));
  for (let p = debut; p <= fin; p++) if (!pris.has(p)) return p;
  for (let p = 9330; p < debut; p++) if (!pris.has(p)) return p;
  throw new Error("aucun port libre entre 9330 et 9399");
}

export function reserverPort(cle, dossier = process.env.ARENA_BRIDGE_DIR || join(process.env.LOCALAPPDATA || tmpdir(), "arena-bridge")) {
  const fichier = join(dossier, "apps.json");
  const registre = existsSync(fichier) ? JSON.parse(readFileSync(fichier, "utf8")) : { apps: {} };
  registre.apps ??= {};
  const port = choisirPort(registre, cle);
  if (!registre.apps[cle]) {
    registre.apps[cle] = { port, enregistreeLe: new Date().toISOString() };
    mkdirSync(dossier, { recursive: true });
    writeFileSync(`${fichier}.tmp`, JSON.stringify(registre, null, 2) + "\n", "utf8");
    renameSync(`${fichier}.tmp`, fichier);
  }
  return port;
}
