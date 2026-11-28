// Raccourci du bureau « Grand écran » : démarre le serveur s'il ne tourne pas (sans fenêtre), puis ouvre la page
// dans l'Opera GX habituel d'Ewan.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { trouverOpera } from "./lib/opera.mjs";

const RACINE = dirname(fileURLToPath(import.meta.url));
const ADRESSE = "http://localhost:4390";
const enMarche = () => fetch(`${ADRESSE}/api/etat`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

if (!(await enMarche())) {
  spawn(process.execPath, [join(RACINE, "serveur.mjs")], { cwd: RACINE, detached: true, stdio: "ignore", windowsHide: true }).unref();
  for (let i = 0; i < 40 && !(await enMarche()); i++) await new Promise((r) => setTimeout(r, 250));
}
const opera = trouverOpera();
if (opera) spawn(opera, [ADRESSE], { detached: true, stdio: "ignore" }).unref();
else spawn("cmd.exe", ["/c", "start", "", ADRESSE], { detached: true, stdio: "ignore", windowsHide: true }).unref();
