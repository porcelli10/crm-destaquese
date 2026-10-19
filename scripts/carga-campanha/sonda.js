// Imita o healthcheck do Swarm (a cada 5 s, timeout 3 s, 3 falhas seguidas =
// o Swarm mataria o container), mantém 3 "abas" de socket conectadas e lê o
// progresso da campanha no banco.
// uso: node sonda.js <porta> <banco> <duracaoMin> [cancelarAosMin]
const [porta, banco, duracaoMin, cancelarAosMin] = process.argv.slice(2);
const http = require("http");
const path = require("path");
const RAIZ = path.resolve(__dirname, "../..");
const BM = path.join(RAIZ, "backend/node_modules") + "/";
const { io } = require(path.join(RAIZ, "frontend/node_modules/socket.io-client"));
const jwt = require(BM + "jsonwebtoken");
const { Client } = require(BM + "pg");

const token = jwt.sign({ id: 1, companyId: 1, profile: "admin", usuario: "Admin" }, "segredo-de-teste", { expiresIn: "8h" });
const inicio = Date.now();
const min = () => ((Date.now() - inicio) / 60000).toFixed(1);

let bytesSocket = 0, eventos = 0;
for (let i = 0; i < 3; i++) {
  const s = io(`http://localhost:${porta}`, { transports: ["websocket"], query: { token } });
  s.on("company-1-campaign", d => { eventos++; bytesSocket += JSON.stringify(d).length; });
}

let falhasSeguidas = 0, mortes = 0, piorHealth = 0, health = [];
const checar = () => {
  const t = Date.now();
  const req = http.get({ host: "localhost", port: porta, path: "/health", timeout: 3000 }, res => {
    res.resume();
    const ms = Date.now() - t; health.push(ms); piorHealth = Math.max(piorHealth, ms);
    falhasSeguidas = 0;
  });
  req.on("timeout", () => req.destroy(new Error("timeout")));
  req.on("error", () => {
    health.push(3000); falhasSeguidas++;
    if (falhasSeguidas === 3) { mortes++; console.log(`SONDA ${min()}min HEALTHCHECK MATARIA O BACKEND (#${mortes})`); }
  });
};
setInterval(checar, 5000);

const pg = new Client({ host: "localhost", port: 55432, user: "postgres", password: "teste", database: banco });
pg.connect();
let cancelou = false;
setInterval(async () => {
  try {
    const r = await pg.query(`select c.status,
      (select count(*) from "CampaignShipping" s where s."campaignId"=1) envios,
      (select count(*) from "CampaignShipping" s where s."campaignId"=1 and "deliveredAt" is not null) entregues,
      (select count(*) - count(distinct "contactId") from "CampaignShipping" s where s."campaignId"=1) dup
      from "Campaigns" c where c.id=1`);
    const x = r.rows[0] || {};
    const p50 = health.length ? health.slice().sort((a, b) => a - b)[Math.floor(health.length / 2)] : 0;
    console.log(`SONDA ${min()}min status=${x.status} envios=${x.envios} entregues=${x.entregues} duplicados=${x.dup} ` +
      `health_p50=${p50}ms health_pior=${piorHealth}ms mortes=${mortes} socket=${(bytesSocket / 1048576).toFixed(1)}MB/${eventos}ev`);
    health = []; piorHealth = 0;
  } catch (e) { console.log("SONDA erro db " + e.message); }

  if (cancelarAosMin && !cancelou && Date.now() - inicio > cancelarAosMin * 60000) {
    cancelou = true;
    const body = "";
    const req = http.request({ host: "localhost", port: porta, path: "/campaigns/1/cancel", method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Length": 0 } }, res => {
      res.resume(); console.log(`SONDA ${min()}min CANCELOU status_http=${res.statusCode}`);
    });
    req.on("error", e => console.log("SONDA cancelar falhou " + e.message));
    req.end(body);
  }

  if (Date.now() - inicio > duracaoMin * 60000) { console.log(`SONDA FIM mortes=${mortes}`); process.exit(0); }
}, 30000);
