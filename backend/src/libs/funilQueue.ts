import BullQueue from "bull";

/**
 * A fila dos passos do funil de mensagens disparado por coluna do Kanban.
 *
 * Mora aqui, e nao em `queues.ts`, para nao fechar um CICLO de import: o
 * `queues.ts` importa o servico que agenda as etapas, e o servico precisa da
 * fila para agendar. Com a fila num modulo proprio, os dois a importam e
 * nenhum importa o outro.
 *
 * O `queues.ts` continua sendo quem registra o processador — e por isso quem
 * agenda nao precisa saber quem consome.
 */
const funilQueue = new BullQueue(
  "FunilQueue",
  process.env.REDIS_URI || ""
);

export default funilQueue;
