import AppError from "../../errors/AppError";
import TicketCloseReason from "../../models/TicketCloseReason";
import {
  ResultadoDoMotivo,
  normalizarResultado
} from "../../helpers/resultadoDoMotivo";

interface Request {
  companyId: number;
  name: string;
  position?: number;
  /** ganho | perda | neutro — ver helpers/resultadoDoMotivo. */
  outcome?: ResultadoDoMotivo | string;
}

// "Resolvido", "resolvido " e "RESOLVIDO" são a mesma decisão para quem lê a
// tela. Acento conta, pela mesma razão de `marcadorDeOrigem`: "Não compareceu"
// e "Nao compareceu" aparecem diferentes no modal, e tratá-los como iguais
// esconderia um motivo que o admin acha que cadastrou.
export const mesmoNome = (a: string, b: string): boolean =>
  (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();

/**
 * Nome vazio não vira motivo, e nome repetido também não: duas linhas com o
 * mesmo texto produziriam duas barras iguais no relatório e duas opções
 * idênticas no modal, sem ninguém saber qual escolher.
 *
 * A comparação é feita em memória e não por `iLike` porque `%` e `_` são
 * curinga no SQL — um motivo chamado "50% à vista" casaria com meia lista.
 * A lista tem uma dúzia de linhas; carregá-la não custa nada.
 *
 * O índice único do banco é a trava final: dois cliques simultâneos passariam
 * os dois por esta consulta. A checagem aqui existe só para a mensagem na tela
 * ser legível em vez de um erro de constraint.
 */
const CreateTicketCloseReasonService = async ({
  companyId,
  name,
  position,
  outcome
}: Request): Promise<TicketCloseReason> => {
  const nome = (name || "").trim();
  if (!nome) throw new AppError("ERR_CLOSE_REASON_NAME_REQUIRED");

  const existentes = await TicketCloseReason.findAll({ where: { companyId } });
  if (existentes.some(reason => mesmoNome(reason.name, nome))) {
    throw new AppError("ERR_CLOSE_REASON_DUPLICATED");
  }

  // A nova entra no fim da lista. Sem gravar posição, todas nasceriam em 0 e a
  // ordem cairia no id — que é a ordem de criação, não a que o admin escolheu.
  const ultima = existentes.reduce(
    (maior, reason) => Math.max(maior, Number(reason.position) || 0),
    0
  );

  return TicketCloseReason.create({
    companyId,
    name: nome,
    active: true,
    // Fora da lista vira `neutro`, nunca lixo: a coluna alimenta o
    // denominador de uma taxa, e um valor desconhecido ali faria o
    // atendimento sumir da conta sem aparecer como excluído em lugar nenhum.
    outcome: normalizarResultado(outcome),
    position: position !== undefined ? position : ultima + 1
  } as any);
};

export default CreateTicketCloseReasonService;
