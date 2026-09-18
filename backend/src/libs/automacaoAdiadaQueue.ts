import BullQueue from "bull";

/**
 * A fila das automações de coluna ADIADAS para o expediente.
 *
 * Mora aqui, e não em `queues.ts`, pelo mesmo motivo da `funilQueue`: o
 * `queues.ts` importa os serviços de automação, e o serviço que adia precisa
 * da fila para agendar. Num módulo próprio, os dois a importam e nenhum
 * importa o outro. O `queues.ts` continua registrando o processador.
 */
const automacaoAdiadaQueue = new BullQueue(
  "AutomacaoAdiadaQueue",
  process.env.REDIS_URI || ""
);

export default automacaoAdiadaQueue;
