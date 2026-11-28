import { test } from "node:test";
import assert from "node:assert/strict";
import { adresseAutorisee, appelLocal, protectionDrm, reecrireListe, relayer } from "./flux.mjs";

test("adresses : public oui, machine et réseau local non", () => {
  assert.equal(adresseAutorisee("https://cdn.exemple.com/a.m3u8?token=x"), true);
  for (const a of ["http://localhost:4380/x", "http://127.0.0.1/x", "http://192.168.1.2/x", "http://10.0.0.1/x", "file:///c:/x", "pas une adresse"]) assert.equal(adresseAutorisee(a), false, a);
});

test("DRM détecté, chiffrement HLS simple accepté", () => {
  assert.equal(protectionDrm("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k.bin\"\nseg.ts"), null);
  assert.equal(protectionDrm("#EXTM3U\nseg.ts"), null);
  assert.match(protectionDrm('#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x",KEYFORMAT="com.apple.streamingkeydelivery"'), /protégé/);
  assert.match(protectionDrm('#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES-CTR,KEYFORMAT="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"'), /protégé/);
});

test("réécriture : segments, sous-listes et clés repassent par le relais", () => {
  const l = reecrireListe('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="cle.bin"\n#EXTINF:6,\nseg1.ts?t=1\nhttps://autre.cdn/seg2.ts', "https://cdn.ex/live/index.m3u8?token=abc");
  const lignes = l.split("\n");
  assert.equal(lignes[2], "#EXTINF:6,");
  assert.equal(decodeURIComponent(lignes[3].slice("/flux?u=".length)), "https://cdn.ex/live/seg1.ts?t=1");
  assert.equal(decodeURIComponent(lignes[4].slice("/flux?u=".length)), "https://autre.cdn/seg2.ts");
  assert.match(lignes[1], /URI="\/flux\?u=https%3A%2F%2Fcdn\.ex%2Flive%2Fcle\.bin"/);
});

test("appels d'autres sites refusés", () => {
  assert.equal(appelLocal({}, "localhost:4380"), true);
  assert.equal(appelLocal({ "sec-fetch-site": "same-origin" }, "localhost:4380"), true);
  assert.equal(appelLocal({ "sec-fetch-site": "cross-site", origin: "https://mechant.com" }, "localhost:4380"), false);
});

function fausseReponse() {
  const r = { code: 0, entetes: {}, corps: "" };
  return Object.assign(r, {
    writeHead(c, e) { r.code = c; r.entetes = e || {}; return r; },
    write(m) { r.corps += Buffer.from(m).toString(); },
    end(m) { if (m) r.corps += m; return r; },
  });
}
const reponse = (status, type, texte, url) => ({ status, ok: status < 300, url, headers: new Headers({ "content-type": type }), text: async () => texte, body: [Buffer.from(texte)] });

test("relais : liste réécrite ; 403 puis essai avec la provenance ; DRM refusé en 451 ; journal sans jeton", async () => {
  const journal = [];
  const vus = [];
  const chercher = async (u, o) => {
    vus.push(o.headers.referer || "-");
    if (!o.headers.referer) return reponse(403, "text/plain", "non");
    return reponse(200, "application/vnd.apple.mpegurl", "#EXTM3U\nseg.ts", u);
  };
  const res = fausseReponse();
  const u = encodeURIComponent("https://cdn.ex/index.m3u8?token=SECRET");
  await relayer({ url: `/flux?u=${u}&r=${encodeURIComponent("https://www.site.fr/match/1")}`, headers: { host: "localhost:4380" } }, res, { fetch: chercher, journal: (l) => journal.push(l) });
  assert.equal(res.code, 200);
  assert.deepEqual(vus, ["-", "https://www.site.fr/"]);
  assert.match(res.corps, /\/flux\?u=https%3A%2F%2Fcdn\.ex%2Fseg\.ts&r=/);
  assert.ok(journal.every((l) => !l.includes("SECRET")));

  const res2 = fausseReponse();
  await relayer({ url: `/flux?u=${u}`, headers: { host: "localhost:4380" } }, res2, { fetch: async (x) => reponse(200, "application/x-mpegURL", '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.widevine"\nseg.ts', x) });
  assert.equal(res2.code, 451);
});
