import AppError from "../../errors/AppError";
import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelRun from "../../models/MessageFunnelRun";
import { logger } from "../../utils/logger";

/**
 * Apaga um funil.
 *
 * ## As execuções em andamento são ENCERRADAS, e não deixadas soltas
 *
 * Os passos já agendados continuam na fila do Redis: eles vão acordar, ler a
 * execução e desistir. Sem marcar aqui, cada um leria uma execução ainda
 * "andando" cujo funil não existe mais — e o `DispararPasso` trata funil nulo
 * como "para se responder", o que faria o passo tentar sair. Encerrando agora,
 * a sequência morre junto com o funil, que é o que apagar quer dizer.
 *
 * A execução em si FICA: `funnelId` é SET NULL e `funnelName` está copiado, e é
 * justamente quando alguém apaga que o histórico passa a ser a única fonte.
 */
const ApagarFunilService = async (
  id: number | string,
  companyId: number
): Promise<void> => {
  const funil = await MessageFunnel.findOne({ where: { id, companyId } });

  if (!funil) {
    throw new AppError("ERR_NO_FUNNEL_FOUND", 404);
  }

  const [encerradas] = await MessageFunnelRun.update(
    {
      status: "parado",
      stoppedReason: "o funil foi apagado",
      finishedAt: new Date()
    },
    { where: { funnelId: funil.id, status: "andando" } }
  );

  await funil.destroy();

  logger.info(
    `[funil] "${funil.name}" apagado na empresa ${companyId}${
      encerradas ? ` — ${encerradas} execução(ões) em andamento encerradas` : ""
    }`
  );
};

export default ApagarFunilService;
