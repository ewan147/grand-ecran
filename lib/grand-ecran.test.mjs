import { test } from "node:test";
import assert from "node:assert/strict";
import { choisirFlux, estLicenceDrm, estListe, fluxDansTexte } from "./chasseur.mjs";
import { extraireEtat, matchsTv } from "./winamax.mjs";
import { choisirPort } from "./port.mjs";
import { etatDepuis, SCRIPT_COMPTE } from "./compte.mjs";
import { SCRIPT_CLIC, SCRIPT_DIAGNOSTIC } from "./chasseur.mjs";

test("les scripts envoyés dans la page sont du JavaScript valide", () => {
  for (const [nom, s] of Object.entries({ SCRIPT_CLIC, SCRIPT_DIAGNOSTIC, SCRIPT_COMPTE })) assert.doesNotThrow(() => new Function(`return ${s}`), nom);
});

test("compte : connecté, pas connecté, ou inconnu si la page n'est pas lue", () => {
  assert.equal(etatDepuis({ nb: 40, motsConnexion: true, motsCompte: false }), "non-connecte");
  assert.equal(etatDepuis({ nb: 40, motsConnexion: false, motsCompte: true }), "connecte");
  assert.equal(etatDepuis({ nb: 40, motsConnexion: false, motsCompte: false }), "inconnu");
  assert.equal(etatDepuis({ nb: 2, motsConnexion: false, motsCompte: true }), "inconnu");
  assert.equal(etatDepuis(null), "inconnu");
});
import { argumentsOpera, reglerPreferences } from "./opera.mjs";

test("profil : « reprendre là où j'en étais », pour garder le cookie de session de Winamax", () => {
  const p = reglerPreferences({ session: { autre: 1 }, profile: { exit_type: "Crashed", nom: "x" } });
  assert.equal(p.session.restore_on_startup, 1);
  assert.equal(p.session.autre, 1);
  assert.equal(p.profile.exit_type, "Normal");
  assert.equal(p.profile.nom, "x");
});

test("chasseur : reconnaît les listes HLS, les licences DRM et les adresses écrites dans du JSON", () => {
  assert.equal(estListe("https://cdn.x/live/master.m3u8?token=a"), true);
  assert.equal(estListe("https://cdn.x/live/seg12.ts"), false);
  assert.equal(estListe("pas une adresse"), false);
  assert.equal(estListe("https://euw13.playlist.ttvnw.net/v1/playlist/abc.m3u8"), false, "Twitch n'est pas le match");
  assert.equal(estLicenceDrm("https://lic.x/widevine/license", "POST"), true);
  assert.equal(estLicenceDrm("https://cdn.x/live/master.m3u8", "GET"), false);
  const json = '{"hlsUrl":"https:\\/\\/cdn.perform.x\\/live\\/index.m3u8?t=1\\u0026h=2","autre":"https://a.b/c.mp4"}';
  assert.deepEqual(fluxDansTexte(json), ["https://cdn.perform.x/live/index.m3u8?t=1&h=2"]);
  assert.equal(choisirFlux(["https://c/v/720p.m3u8", "https://c/v/master.m3u8"]), "https://c/v/master.m3u8");
  assert.equal(choisirFlux(["https://c/v/720p.m3u8"]), "https://c/v/720p.m3u8");
  assert.equal(choisirFlux([]), null);
});

test("winamax : seuls les matchs Winamax TV, en direct d'abord", () => {
  const etat = { matches: {
    1: { matchId: 1, tvChannels: "WINAMAXTV", status: "PREMATCH", competitor1Name: "A", competitor2Name: "B", sportId: 16, matchStart: 2000000000 },
    2: { matchId: 2, tvChannels: null, status: "LIVE", competitor1Name: "C", competitor2Name: "D", sportId: 1, matchStart: 1 },
    3: { matchId: 3, tvChannels: "WINAMAXTV", status: "LIVE", competitor1Name: "E", competitor2Name: "F", sportId: 4, matchStart: 1900000000 },
  } };
  const m = matchsTv(etat);
  assert.deepEqual(m.map((x) => [x.id, x.enDirect, x.sport]), [[3, true, "Hockey"], [1, false, "Football américain"]]);
  assert.equal(m[0].url, "https://www.winamax.fr/paris-sportifs/match/3");
  const html = `<script>var PRELOADED_STATE = {"matches":{"9":{"matchId":9,"title":"x } y"}}};</script>`;
  assert.equal(extraireEtat(html).matches[9].title, "x } y");
  assert.equal(extraireEtat("<html>rien</html>"), null);
});

test("port : réutilise celui de la clé, sinon le premier libre", () => {
  const reg = { apps: { a: { port: 9370 }, "grand-ecran:winamax": { port: 9372 } } };
  assert.equal(choisirPort(reg, "grand-ecran:winamax"), 9372);
  assert.equal(choisirPort(reg, "neuf"), 9371);
});

test("opera : robot muet, profil dédié, port de débogage", () => {
  const a = argumentsOpera({ profil: "D:\\p", port: 9371, url: "https://x", visible: false });
  assert.ok(a.includes("--mute-audio") && a.includes("--user-data-dir=D:\\p") && a.includes("--remote-debugging-port=9371"));
  assert.equal(a.at(-1), "https://x");
  assert.ok(!argumentsOpera({ profil: "p", port: 1, url: "u", visible: true }).includes("--mute-audio"));
});
