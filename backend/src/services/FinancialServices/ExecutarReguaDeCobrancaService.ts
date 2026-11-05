import { Op } from "sequelize";

import ChargeDispatch from "../../models/ChargeDispatch";
import Company from "../../models/Company";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import {
  canaisDaEtapa,
  decidirCobranca,
  DecisaoDaRegua,
  diferencaEmDias,
  EtapaDaRegua,
  MotivoDePular
} from "../../helpers/reguaDeCobranca";
import { renderizarCobranca } from "../../helpers/mensagemDeCobranca";
import { logger } from "../../utils/logger";
import { obterMensagemDeCobranca } from "./CobrancaSettingsService";
import {
  etapasAtivas,
  maxDiasDeAtraso,
  reguaLigada,
  tetoPorRodada
} from "./ChargeRuleService";
import {
  enviarPelosCanais,
  ResultadoDeCanal
} from "./EnviarCobrancaService";

/**
 * A régua rodando: percorre o contas a receber em aberto e cobra o que a
 * régua manda cobrar.
 *
 * ## Ele NUNCA lança
 *
 * Roda dentro de um job que atende 31 empresas em série. Uma empresa com SMTP
 * fora do ar, um contato apagado no meio da rodada, um template recusado — nada
 * disso pode derrubar a cobrança das outras trinta. Mesma regra do
 * `RegistrarEventoDoTicketService` e do `SendSmsService`.
 *
 * ## O resumo é devolvido, não só logado
 *
 * É o que a tela usa para mostrar a última rodada, e o que torna o modo
 * simulação possível sem um segundo caminho.
 */

export interface ResumoDaRodada {
  companyId: number;
  /** Lançamentos olhados. */
  avaliados: number;
  /** Cobranças que saíram (ao menos um canal entregou). */
  cobrados: number;
  /** Tentadas e nenhum canal entregou. */
  falharam: number;
  /** Por que os outros ficaram de fora — é o número que a loja precisa ver. */
  pulados: Record<string, number>;
  /** Bateu no teto da rodada e o resto fica para a próxima. */
  atingiuTeto: boolean;
  simulacao: boolean;
}

const contar = (mapa: Record<string, number>, chave: string) => {
  mapa[chave] = (mapa[chave] || 0) + 1;
};

/**
 * Os offsets que já saíram para este lançamento.
 *
 * É o que impede a etapa de D+7 de disparar todo dia enquanto a conta segue
 * vencida — a condição "venceu há 7 dias ou mais" continua verdadeira para
 * sempre, então sem isto a régua viraria uma cobrança diária.
 *
 * Lido em LOTE, uma consulta para a rodada inteira: um `findAll` por
 * lançamento seriam centenas de idas ao banco a cada dez minutos.
 */
const offsetsJaDisparados = async (
  entryIds: number[]
): Promise<Map<number, number[]>> => {
  const mapa = new Map<number, number[]>();

  if (!entryIds.length) return mapa;

  const disparos = await ChargeDispatch.findAll({
    where: {
      financialEntryId: { [Op.in]: entryIds },
      stepOffsetDays: { [Op.ne]: null }
    },
    attributes: ["financialEntryId", "stepOffsetDays"]
  });

  disparos.forEach(d => {
    const lista = mapa.get(d.financialEntryId) || [];
    lista.push(d.stepOffsetDays as number);
    mapa.set(d.financialEntryId, lista);
  });

  return mapa;
};

const algumEntregou = (resultados: Record<string, ResultadoDeCanal>): boolean =>
  Object.values(resultados).some(r => r?.ok);

/**
 * Roda a régua de UMA empresa.
 *
 * `simulacao` percorre e decide sem mandar nada e sem gravar disparo — é o que
 * responde "o que aconteceria se eu ligasse isto?" antes de a loja ligar, e é
 * o mesmo `--simular` dos scripts de importação deste projeto.
 */
export const executarReguaDaEmpresa = async ({
  companyId,
  simulacao = false,
  hoje = new Date()
}: {
  companyId: number;
  simulacao?: boolean;
  hoje?: Date;
}): Promise<ResumoDaRodada> => {
  const resumo: ResumoDaRodada = {
    companyId,
    avaliados: 0,
    cobrados: 0,
    falharam: 0,
    pulados: {},
    atingiuTeto: false,
    simulacao
  };

  const etapas = (await etapasAtivas(companyId)) as unknown as EtapaDaRegua[];

  if (!etapas.length) return resumo;

  const teto = await tetoPorRodada(companyId);
  const maxAtraso = await maxDiasDeAtraso(companyId);
  const modeloDaEmpresa = await obterMensagemDeCobranca(companyId);

  /*
   * O recorte sai do banco já apertado: só receita em aberto e só com cliente
   * vinculado. Trazer o resto para decidir em JavaScript custaria carregar
   * lançamento que nunca poderia ser cobrado — e são a maioria (medido em
   * 2026-08-31: 0 dos 136 lançamentos tinham contato).
   *
   * `dueDate` nulo fica de fora aqui em vez de virar `sem_vencimento` no laço,
   * pela mesma razão: sem data não há régua possível.
   */
  const candidatos = await FinancialEntry.findAll({
    where: {
      companyId,
      type: "receita",
      paidAt: null,
      contactId: { [Op.ne]: null },
      dueDate: { [Op.ne]: null },
      /*
       * Receita que veio de um card do Kanban não é dívida: pendente ela quer
       * dizer "o card ainda não chegou à coluna de fechamento" — orçamento,
       * não venda. Cobrar isso mandou "Lembrete: R$ 4.500 vence hoje" para um
       * lead da Empresa 1 minutos depois de o valor ser lançado (05/11).
       * Quem cobra uma venda do card é uma pessoa, pelo botão Cobrar.
       */
      ticketId: null
    },
    include: [
      { model: Contact, attributes: ["id", "name", "number", "email"] },
      { model: Company, attributes: ["id", "name"] }
    ],
    /*
     * Do mais vencido para o menos. Se o teto cortar a rodada, o que fica para
     * a próxima é o menos urgente — o contrário deixaria a dívida mais velha
     * esperando dez minutos a mais a cada rodada, indefinidamente, numa
     * empresa com fila grande.
     */
    order: [["dueDate", "ASC"]],
    // Uma folga sobre o teto: parte dos candidatos vai ser pulada pela decisão
    // (já cobrado hoje, nenhuma etapa aplicável), e sem a folga uma rodada
    // encheria de pulados e não cobraria ninguém. Mesma lição do job de
    // despausar, que lê 4x o teto pelo mesmo motivo.
    limit: teto * 4
  });

  const jaDisparados = await offsetsJaDisparados(candidatos.map(c => c.id));

  for (const entry of candidatos) {
    if (resumo.cobrados + resumo.falharam >= teto) {
      resumo.atingiuTeto = true;
      break;
    }

    resumo.avaliados += 1;

    const decisao: DecisaoDaRegua = decidirCobranca({
      lancamento: {
        id: entry.id,
        type: entry.type,
        dueDate: entry.dueDate,
        paidAt: entry.paidAt,
        contactId: entry.contactId,
        lastChargedAt: entry.lastChargedAt
      },
      etapas,
      offsetsJaDisparados: jaDisparados.get(entry.id) || [],
      maxDiasDeAtraso: maxAtraso,
      hoje
    });

    if (!decisao.cobrar || !decisao.etapa) {
      contar(resumo.pulados, decisao.motivo as MotivoDePular);
      continue;
    }

    const etapa = decisao.etapa;
    const atraso = decisao.diasDesdeVencimento ?? 0;

    /*
     * O texto da etapa vence o da empresa, e o da empresa vence o padrão. É a
     * mesma precedência já escrita no `EnviarCobrancaService` — e o motivo de
     * o modelo da empresa sair de UM lugar só: duas fontes fariam o cliente
     * receber uma frase pelo botão e outra pelo job.
     */
    const texto = renderizarCobranca(etapa.message || modeloDaEmpresa, {
      clienteNome: entry.contact?.name,
      valor: entry.amount,
      vencimento: entry.dueDate,
      descricao: entry.description,
      empresaNome: entry.company?.name,
      hoje
    });

    if (simulacao) {
      resumo.cobrados += 1;
      continue;
    }

    let resultados: Record<string, ResultadoDeCanal> = {};

    try {
      const enviado = await enviarPelosCanais({
        alvo: {
          companyId,
          contactId: entry.contactId,
          contact: entry.contact,
          referencia: `lancamento ${entry.id} (regua ${etapa.offsetDays}d)`
        },
        texto,
        canais: canaisDaEtapa(etapa),
        cascata: etapa.cascade !== false,
        /*
         * Com a janela aberta, texto livre; só fora dela é que o template
         * entra. A diferença é dinheiro: o template abre conversa cobrada, e
         * numa régua ele valeria para TODA cobrança — inclusive a dos clientes
         * que escreveram hoje, que sairia de graça.
         */
        templateSoForaDaJanela: true,
        contextoDoEmail: {
          empresaNome: entry.company?.name,
          descricao: entry.description,
          atraso
        },
        template: etapa.templateName
          ? {
              name: etapa.templateName,
              languageCode: etapa.templateLanguage || "pt_BR",
              processedText: texto
            }
          : null
      });

      resultados = {
        ...(enviado.email ? { email: enviado.email } : {}),
        ...(enviado.whatsapp ? { whatsapp: enviado.whatsapp } : {}),
        ...(enviado.sms ? { sms: enviado.sms } : {})
      };
    } catch (err: any) {
      /*
       * Uma exceção aqui é falha de pré-condição (conexão sumiu, contato
       * apagado no meio da rodada). Ela vira um disparo REGISTRADO como falho
       * em vez de sumir: o disparo é o histórico, e um lançamento que a régua
       * tentou e não conseguiu precisa aparecer na tela como tal — senão a
       * loja acha que ele nunca foi tentado.
       */
      logger.warn(
        `[regua] lancamento ${entry.id} (empresa ${companyId}) falhou: ${err.message}`
      );
      resultados = { erro: { ok: false, motivo: "erro", detalhe: err.message } };
    }

    const entregou = algumEntregou(resultados);

    await registrarDisparo({
      entry,
      etapa,
      resultados,
      entregou,
      texto,
      atraso
    });

    if (entregou) resumo.cobrados += 1;
    else resumo.falharam += 1;
  }

  const pulados = Object.entries(resumo.pulados)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  logger.info(
    `[regua] empresa ${companyId}${simulacao ? " (simulacao)" : ""} — ` +
      `${resumo.cobrados} cobrada(s), ${resumo.falharam} falha(s), ` +
      `${resumo.avaliados} avaliado(s)${pulados ? ` — pulados: ${pulados}` : ""}` +
      `${resumo.atingiuTeto ? " — TETO da rodada atingido" : ""}`
  );

  return resumo;
};

/**
 * Grava o disparo — inclusive o que falhou.
 *
 * ## O carimbo do lançamento só sobe se ALGO entregou
 *
 * `lastChargedAt`/`chargeCount` são o que a lista mostra como "já cobrado". Um
 * disparo que a Meta recusou não pode marcar a linha como cobrada: o lojista,
 * confiando na coluna, não reenviaria. Mesmo cuidado do `conversionSentAt`.
 *
 * ## Mas o DISPARO é gravado dos dois jeitos
 *
 * E isso não contradiz o de cima: o disparo registra a TENTATIVA — é ele que
 * responde "por que este cliente não recebeu?" com o motivo por canal. Sem a
 * linha da falha, a régua tentaria de novo na próxima rodada, todo dia, contra
 * um e-mail que não existe.
 */
const registrarDisparo = async ({
  entry,
  etapa,
  resultados,
  entregou,
  texto,
  atraso
}: {
  entry: FinancialEntry;
  etapa: EtapaDaRegua;
  resultados: Record<string, ResultadoDeCanal>;
  entregou: boolean;
  texto: string;
  atraso: number;
}): Promise<void> => {
  try {
    await ChargeDispatch.create({
      companyId: entry.companyId,
      financialEntryId: entry.id,
      chargeRuleStepId: etapa.id ?? null,
      stepOffsetDays: etapa.offsetDays,
      stepName: etapa.name,
      origin: "regua",
      userId: null,
      results: resultados,
      delivered: entregou,
      message: texto,
      daysOverdue: atraso
    } as any);

    if (entregou) {
      await entry.update({
        lastChargedAt: new Date(),
        chargeCount: (entry.chargeCount || 0) + 1
      });
    }
  } catch (err: any) {
    logger.error(
      `[regua] falha ao registrar disparo do lancamento ${entry.id}: ${err.message}`
    );
  }
};

/**
 * A rodada de todas as empresas, para o job.
 *
 * **Em série e ordenadas por id**, pela mesma razão do
 * `handleSincronizarCatalogos`: em paralelo, N empresas ligadas disparariam
 * N × teto mensagens ao mesmo tempo contra a Meta e contra os provedores — e
 * ordem estável é o que torna o log de uma rodada comparável com o da
 * anterior.
 */
export const executarReguaDeTodasAsEmpresas = async (): Promise<
  ResumoDaRodada[]
> => {
  const empresas = await Company.findAll({
    where: { status: true },
    attributes: ["id"],
    order: [["id", "ASC"]]
  });

  const resumos: ResumoDaRodada[] = [];

  for (const empresa of empresas) {
    try {
      if (!(await reguaLigada(empresa.id))) continue;

      resumos.push(await executarReguaDaEmpresa({ companyId: empresa.id }));
    } catch (err: any) {
      logger.error(
        `[regua] rodada da empresa ${empresa.id} falhou: ${err.message}`
      );
    }
  }

  return resumos;
};

export { diferencaEmDias };
