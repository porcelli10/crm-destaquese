import TicketCloseReason from "../../models/TicketCloseReason";
import CreateTicketCloseReasonService, {
  mesmoNome
} from "./CreateTicketCloseReasonService";

/**
 * Um ponto de partida para quem abre a tela com a lista vazia.
 *
 * Existe pelo mesmo motivo dos modelos de pipeline do Kanban: sem lista
 * cadastrada a exigência de motivo é vazia, e cada cliente novo digitaria as
 * mesmas cinco frases à mão. Estes cobrem os desfechos que aparecem em qualquer
 * operação; o vocabulário do ramo o admin acrescenta depois.
 *
 * **"Outro" é o último**, e é por isso que a lista tem posição explícita: em
 * ordem alfabética ele cairia no meio, e o desfecho genérico só faz sentido
 * depois dos específicos — senão vira a escolha preguiçosa de todo mundo.
 */
export const MOTIVOS_SUGERIDOS = [
  "Resolvido",
  "Cliente desistiu",
  "Sem resposta do cliente",
  "Orçamento recusado",
  "Contato duplicado",
  "Outro"
];

interface Request {
  companyId: number;
}

interface Resultado {
  criados: string[];
  pulados: string[];
}

/**
 * ACRESCENTA, nunca apaga nem renomeia. Rodar duas vezes não duplica, e quem já
 * tem metade da lista completa o resto num clique.
 *
 * O retorno diz `criados` E `pulados` porque um "pronto!" depois de não criar
 * nada — porque a lista já tinha tudo — leria como sucesso e deixaria o admin
 * procurando o que mudou. Mesma régua do modelo de Kanban.
 */
const SeedTicketCloseReasonsService = async ({
  companyId
}: Request): Promise<Resultado> => {
  const existentes = await TicketCloseReason.findAll({ where: { companyId } });
  const maiorPosicao = existentes.reduce(
    (maior, reason) => Math.max(maior, Number(reason.position) || 0),
    0
  );

  const criados: string[] = [];
  const pulados: string[] = [];

  for (let i = 0; i < MOTIVOS_SUGERIDOS.length; i += 1) {
    const nome = MOTIVOS_SUGERIDOS[i];

    if (existentes.some(reason => mesmoNome(reason.name, nome))) {
      pulados.push(nome);
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    await CreateTicketCloseReasonService({
      companyId,
      name: nome,
      position: maiorPosicao + i + 1
    });
    criados.push(nome);
  }

  return { criados, pulados };
};

export default SeedTicketCloseReasonsService;
