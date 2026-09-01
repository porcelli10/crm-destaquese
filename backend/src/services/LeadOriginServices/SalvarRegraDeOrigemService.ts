import AppError from "../../errors/AppError";
import LeadOriginRule from "../../models/LeadOriginRule";
import TicketOrigin from "../../models/TicketOrigin";
import { normalizarMarcador, MINIMO_DE_CARACTERES } from "../../helpers/marcadorDeOrigem";
import {
  ehPlataformaValida,
  ehStatusValido
} from "../../helpers/plataformasDeOrigem";
import { esquecerRegrasDaEmpresa } from "./cacheDeRegras";
import { esquecerSugestoesDaEmpresa } from "./cacheDeSugestoes";
import AplicarRegraAoHistoricoService from "./AplicarRegraAoHistoricoService";

/**
 * A decisão de uma pessoa sobre uma frase sugerida.
 *
 * Confirmar grava a regra E aplica ao histórico na mesma chamada — ver
 * `AplicarRegraAoHistoricoService`. Ignorar só grava a regra, para a frase
 * sumir da lista de sugestões.
 *
 * ## O marcador é normalizado AQUI, não na tela
 *
 * A tela manda o texto como a pessoa viu. Se ela normalizasse, teríamos duas
 * réguas — e a divergência apareceria como uma regra que nunca casa com a
 * mensagem que a originou, sem erro em lugar nenhum.
 */

interface Request {
  companyId: number;
  userId?: number;
  marcador: string;
  exemplo?: string;
  plataforma: string;
  campanha?: string;
  status?: string;
}

export interface ResultadoDaRegra {
  rule: LeadOriginRule;
  atendimentosMarcados: number;
}

const SalvarRegraDeOrigemService = async ({
  companyId,
  userId,
  marcador,
  exemplo,
  plataforma,
  campanha,
  status = "confirmada"
}: Request): Promise<ResultadoDaRegra> => {
  const normalizado = normalizarMarcador(marcador);

  if (normalizado.length < MINIMO_DE_CARACTERES) {
    // Uma frase curta casaria com cumprimento comum ("bom dia", "ola") e
    // atribuiria campanha a quem só disse oi. O mesmo limite que filtra as
    // sugestões vale na gravação, senão a tela seria a única defesa.
    throw new AppError("ERR_LEAD_ORIGIN_MARKER_TOO_SHORT");
  }

  if (!ehStatusValido(status)) {
    throw new AppError("ERR_LEAD_ORIGIN_INVALID_STATUS");
  }

  // A plataforma só é exigida de quem confirma. Ignorar uma frase é dizer "não
  // é origem" — pedir a plataforma nesse caso seria pedir para classificar o
  // que a pessoa acabou de dizer que não classifica.
  if (status === "confirmada" && !ehPlataformaValida(plataforma)) {
    throw new AppError("ERR_LEAD_ORIGIN_INVALID_PLATFORM");
  }

  const [rule] = await LeadOriginRule.findOrCreate({
    where: { companyId, marcador: normalizado },
    defaults: {
      companyId,
      marcador: normalizado,
      exemplo: exemplo || marcador,
      plataforma: status === "confirmada" ? plataforma : "outro",
      campanha: campanha || null,
      status,
      confirmedByUserId: userId || null
    } as any
  });

  // Já existia: é reclassificação (a pessoa mudou de ideia, corrigiu o nome da
  // campanha, ou desfez um "ignorar"). Atualiza em vez de recusar — recusar
  // deixaria a tela sem como corrigir o próprio erro.
  await rule.update({
    exemplo: exemplo || rule.exemplo,
    plataforma: status === "confirmada" ? plataforma : rule.plataforma,
    campanha: campanha !== undefined ? campanha || null : rule.campanha,
    status,
    confirmedByUserId: userId || rule.confirmedByUserId
  });

  esquecerRegrasDaEmpresa(companyId);

  /*
   * Decidir uma frase — confirmar OU ignorar — tira ela das sugestões, e é a
   * lista de sugestões que o `MarcarLeadOrganicoService` consulta para não
   * afirmar "orgânico" no que está pendente. Sem isto, uma frase ignorada
   * continuaria suprimindo a etiqueta pelos 10 minutos do cache, e uma
   * confirmada continuaria contando como pendente.
   */
  esquecerSugestoesDaEmpresa(companyId);

  if (status === "confirmada") {
    const atendimentosMarcados = await AplicarRegraAoHistoricoService(rule);
    return { rule, atendimentosMarcados };
  }

  // Virou "ignorada" depois de já ter marcado atendimentos: a atribuição é
  // desfeita. Deixar as origens de pé com a regra desligada faria o relatório
  // continuar contando uma campanha que alguém acabou de dizer que não existe.
  await TicketOrigin.destroy({ where: { ruleId: rule.id, companyId } });

  return { rule, atendimentosMarcados: 0 };
};

export default SalvarRegraDeOrigemService;
