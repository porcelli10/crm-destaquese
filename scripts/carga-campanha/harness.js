// Sobe o backend compilado (API + socket + filas) contra o Postgres/Redis de
// teste. A ÚNICA coisa trocada é a chamada à Meta: o envio de template vira
// uma espera de 150 ms que responde "ok". Nada sai da máquina.
// uso: node harness.js <dist> <banco> <porta> <redisDb>
const [dist, banco, porta, redisDb] = process.argv.slice(2);
const path = require("path");
const { monitorEventLoopDelay } = require("perf_hooks");

Object.assign(process.env, {
  NODE_ENV: "production",
  DB_DIALECT: "postgres", DB_HOST: "localhost", DB_PORT: "55432",
  DB_NAME: banco, DB_USER: "postgres", DB_PASS: "teste",
  REDIS_URI: `redis://localhost:56379/${redisDb}`,
  JWT_SECRET: "segredo-de-teste", JWT_REFRESH_SECRET: "segredo-refresh-teste",
  BACKEND_URL: `http://localhost:${porta}`, FRONTEND_URL: "http://localhost:3000",
  PORT: porta, TZ: "America/Sao_Paulo"
});

const canal = require(path.join(dist, "services/CampaignService/EnviarPorCanalService"));
let simulados = 0;
canal.enviarWhatsappDaCampanha = async () => {
  simulados += 1;
  await new Promise(r => setTimeout(r, 150));
  return { ok: true };
};

const app = require(path.join(dist, "app")).default;
const { initIO } = require(path.join(dist, "libs/socket"));
const { startQueueProcess } = require(path.join(dist, "queues"));
const sequelize = require(path.join(dist, "database")).default;

const h = monitorEventLoopDelay({ resolution: 20 });
h.enable();

const server = app.listen(porta, async () => {
  initIO(server);
  await sequelize.query(
    `update "Campaigns" set "scheduledAt" = now() + interval '40 seconds' where id = 1`
  );
  startQueueProcess();
  console.log(`HARNESS pronto porta=${porta} banco=${banco}`);
});

setInterval(() => {
  const m = process.memoryUsage();
  console.log(
    `HARNESS rss=${Math.round(m.rss / 1048576)}MB heap=${Math.round(m.heapUsed / 1048576)}MB ` +
    `loop_p99=${Math.round(h.percentile(99) / 1e6)}ms loop_max=${Math.round(h.max / 1e6)}ms ` +
    `envios_simulados=${simulados}`
  );
  h.reset();
}, 10000);
