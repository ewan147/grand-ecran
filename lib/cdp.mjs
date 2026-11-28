// Client CDP minimal (Chrome DevTools Protocol) sur le WebSocket intégré à Node 22+ : pas de dépendance à installer.

export async function connecterCdp(adresseWs) {
  const ws = new WebSocket(adresseWs);
  await new Promise((ok, ko) => {
    ws.onopen = ok;
    ws.onerror = () => ko(new Error("connexion CDP impossible"));
    setTimeout(() => ko(new Error("connexion CDP : délai dépassé")), 10_000);
  });
  let id = 0;
  const attentes = new Map();
  const ecouteurs = new Set();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && attentes.has(msg.id)) {
      const { ok, ko } = attentes.get(msg.id);
      attentes.delete(msg.id);
      msg.error ? ko(new Error(`${msg.error.message} (${msg.error.code})`)) : ok(msg.result);
    } else if (msg.method) for (const f of ecouteurs) f(msg);
  };
  ws.onclose = () => {
    for (const { ko } of attentes.values()) ko(new Error("navigateur fermé"));
    attentes.clear();
  };
  return {
    envoyer(method, params = {}, sessionId) {
      const n = ++id;
      ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
      return new Promise((ok, ko) => {
        attentes.set(n, { ok, ko });
        setTimeout(() => attentes.has(n) && (attentes.delete(n), ko(new Error(`${method} : délai dépassé`))), 30_000);
      });
    },
    ecouter(f) {
      ecouteurs.add(f);
      return () => ecouteurs.delete(f);
    },
    fermer: () => ws.close(),
  };
}
