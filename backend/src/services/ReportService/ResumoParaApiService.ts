import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import {
  PeriodoResolvido,
  resolverPeriodo
} from "../../helpers/periodoDoRelatorio";
import { resumoDoRelatorio } from "./TicketsReportService";

interface Request {
  /** Vem do `tokenAuth`: a conexão cujo token autenticou a chamada. */
  whatsappId: number | string;
  periodo?: any;
  dateFrom?: any;
  dateTo?: any;
  /** `"atual"` recorta na conexão que autenticou. Ver `escopoDaConexao`. */
  conexao?: any;
  status?: any;
  tagIds?: any;
  tagMode?: any;
  queueIds?: any;
  userIds?: any;
  whatsappIds?: any;
  closeReasonIds?: any;
  platforms?: any;
  campaigns?: any;
  pages?: any;
  outcome?: string;
  answeredVia?: any;
  scheduled?: any;
  supportWait?: any;
}

export interface ResumoParaApi {
  escopo: {
    companyId: number;
    /** A conexão que autenticou — não necessariamente o recorte dos números. */
    whatsappId: number;
    /** true = os números são só desta conexão; false = da empresa inteira. */
    apenasEstaConexao: boolean;
  };
  periodo: {
    /** O atalho que valeu, ou `null` quando as datas vieram à mão. */
    atalho: string | null;
    /** `null` em `periodo=tudo`: não há corte de data nenhum. */
    de: string | null;
    ate: string | null;
  };
  resumo: any;
}

/**
 * Quanto tempo a mesma pergunta devolve a resposta guardada.
 *
 * Esta consulta é a mais cara do sistema — **1,4 s** na IBTECH (1.295
 * atendimentos, 441 mil mensagens), medido em 2026-08-20 — e esta rota nasce
 * para ser CHAMADA EM LAÇO: o n8n roda de minuto em minuto e o agente de IA
 * repete a mesma pergunta dentro de uma conversa. Sem cache, dezesseis empresas
 * pesquisando de perto acordam o Postgres que atende o painel inteiro.
 *
 * 60 s porque a resposta descreve o dia, e um número de um minuto atrás e o de
 * agora dizem a mesma coisa a quem pergunta "como foi hoje?". Não é o lugar de
 * uma métrica ao vivo — para isso existe o painel, que consulta sem cache.
 */
const VALIDADE_EM_SEGUNDOS = 60;

/**
 * Teto de entradas guardadas.
 *
 * O cache é em MEMÓRIA do processo, e a chave inclui os filtros: sem teto, um
 * chamador variando parâmetros faria o Map crescer sem parar dentro do backend
 * que também atende o painel. Passando do teto, a entrada mais velha sai.
 */
const MAX_ENTRADAS = 200;

const cache = new Map<string, { em: number; valor: ResumoParaApi }>();

const guardar = (chave: string, valor: ResumoParaApi): ResumoParaApi => {
  if (cache.size >= MAX_ENTRADAS) {
    const maisVelha = cache.keys().next().value;
    if (maisVelha !== undefined) cache.delete(maisVelha);
  }
  cache.set(chave, { em: Date.now(), valor });
  return valor;
};

const guardado = (chave: string): ResumoParaApi | null => {
  const linha = cache.get(chave);
  if (!linha) return null;
  if (Date.now() - linha.em > VALIDADE_EM_SEGUNDOS * 1000) {
    cache.delete(chave);
    return null;
  }
  return linha.valor;
};

/** Só para o teste — o cache é do processo e sobrevive entre casos. */
export const limparCacheDoResumo = (): void => cache.clear();

/**
 * O recorte por conexão, dito sem o chamador saber ids.
 *
 * Quem chama esta API não conhece `whatsappId` nenhum: o agente de IA recebe um
 * prompt e o n8n guarda um token. `conexao=atual` é como ele pede "só o meu
 * número", e existe por causa da Ritech — duas conexões (Varejo e Atacado) com
 * **dois agentes diferentes**, cada um respondendo por um número. Sem isto, o
 * agente do Varejo relataria os atendimentos das duas pontas como se fossem
 * dele — medido em 2026-08-24: 68 no Varejo, 54 no Atacado, 122 na empresa.
 *
 * O padrão continua sendo a EMPRESA INTEIRA, para o número casar com o painel:
 * a tela de Relatórios não recorta por conexão, e uma API que recortasse
 * sozinha faria o dono comparar dois números diferentes sem nada explicando a
 * diferença.
 */
const escopoDaConexao = (
  conexao: any,
  whatsappId: number,
  whatsappIds: any
): { whatsappIds: any; apenasEstaConexao: boolean } => {
  if (conexao === undefined || conexao === null || conexao === "") {
    return { whatsappIds, apenasEstaConexao: false };
  }

  if (String(conexao) === "atual") {
    // Escolher explicitamente outras conexões E pedir "só a atual" é
    // contradição, não algo a resolver por precedência calada.
    if (whatsappIds !== undefined && whatsappIds !== "") {
      throw new AppError(
        "Mande conexao=atual OU whatsappIds, não os dois.",
        400
      );
    }
    return { whatsappIds: [whatsappId], apenasEstaConexao: true };
  }

  if (String(conexao) === "empresa") {
    return { whatsappIds, apenasEstaConexao: false };
  }

  throw new AppError(
    `conexao inválida: "${conexao}". Use "atual" (só este número) ou "empresa" (padrão).`,
    400
  );
};

/**
 * O resumo dos Relatórios para quem chama de fora — agente de IA, n8n, BI.
 *
 * ## A empresa vem da CONEXÃO, nunca do chamador
 *
 * É a mesma régua de `/api/products/search` e `/api/kanban/lead`, e é o que
 * impede o token de uma loja ler o movimento de outra. Não há parâmetro de
 * empresa nesta rota, de propósito: um `companyId` aceito da query string
 * transformaria um token qualquer numa chave para o faturamento de todos os
 * clientes do CRM.
 *
 * ## Só o resumo, e não a lista
 *
 * São números agregados: total, situação, tempos, celular x CRM, taxa de
 * agendamento, espera no Suporte, motivos de finalização. A lista de
 * atendimentos fica fora — ela é paginada, custa três consultas a mais por
 * página e ninguém que pergunta "quantos hoje?" vai ler 30 linhas. Quem precisa
 * das linhas usa a tela.
 *
 * ## Os números são os MESMOS do painel
 *
 * Por construção, não por conferência: quem calcula é `resumoDoRelatorio`, a
 * função que a tela de Relatórios também chama. Uma segunda consulta aqui
 * divergiria — e a divergência apareceria como "o painel diz 1.295 e o robô diz
 * 1.301", com o dono do negócio sem saber em qual acreditar.
 */
const ResumoParaApiService = async (params: Request): Promise<ResumoParaApi> => {
  const whatsapp = await Whatsapp.findByPk(params.whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_NO_WHATSAPP_FOUND", 404);
  }

  let periodo: PeriodoResolvido;
  try {
    periodo = resolverPeriodo(params);
  } catch (err: any) {
    // O motivo vai para o chamador, com a lista de opções dentro. Um 400 mudo
    // faria o agente tentar a mesma coisa de novo, e o n8n registrar "falhou"
    // sem dizer o que corrigir.
    throw new AppError(err?.message || "período inválido", 400);
  }

  const { whatsappIds, apenasEstaConexao } = escopoDaConexao(
    params.conexao,
    whatsapp.id,
    params.whatsappIds
  );

  const filtros = {
    companyId: whatsapp.companyId,
    dateFrom: periodo.dateFrom,
    dateTo: periodo.dateTo,
    // Os filtros vão CRUS para o serviço de sempre, e é lá que eles são
    // validados: `toIds` derruba o que não é inteiro positivo, e status,
    // plataforma, canal, agendamento e espera são comparados contra listas
    // fechadas. Uma segunda validação aqui é o caminho para as duas
    // discordarem — e a cláusula WHERE daquele serviço é SQL cru.
    status: params.status,
    tagIds: params.tagIds,
    tagMode: params.tagMode,
    queueIds: params.queueIds,
    userIds: params.userIds,
    // Id de conexão de OUTRA empresa não vaza nada: ele entra num
    // `whatsappId IN (...)` que convive com o `companyId` da conexão que
    // autenticou, então a resposta vem zerada em vez de vazar.
    whatsappIds,
    closeReasonIds: params.closeReasonIds,
    platforms: params.platforms,
    campaigns: params.campaigns,
    pages: params.pages,
    outcome: params.outcome,
    answeredVia: params.answeredVia,
    scheduled: params.scheduled,
    supportWait: params.supportWait
  };

  const chave = JSON.stringify(filtros);
  const jaTemos = guardado(chave);
  if (jaTemos) return jaTemos;

  // As SÉRIES temporais (por dia, por mês, por atendente, por etiqueta) saem da
  // MESMA consulta e são descartadas aqui. Não é desperdício a corrigir com um
  // segundo SQL: elas são colunas do mesmo SELECT, e um caminho enxuto separado
  // voltaria a ser uma segunda conta — exatamente o que esta rota existe para
  // não ter. Se um dia precisarem sair por aqui, já estão calculadas.
  const { summary, charts } = await resumoDoRelatorio(filtros);

  return guardar(chave, {
    escopo: {
      companyId: whatsapp.companyId,
      whatsappId: whatsapp.id,
      apenasEstaConexao
    },
    periodo: {
      atalho: periodo.atalho,
      // `null` e não a data de hoje: em `periodo=tudo` não há corte nenhum, e
      // preencher uma data aqui afirmaria um recorte que a consulta não fez.
      de: periodo.dateFrom ?? null,
      ate: periodo.dateTo ?? null
    },
    resumo: {
      ...summary,
      // A repartição por motivo de finalização vem de `charts` na organização
      // interna, mas é agregado e não série: uma linha por motivo, e o cadastro
      // tem meia dúzia deles. O `closedWithReason` que já está no resumo é só a
      // COBERTURA — quantos finalizados têm motivo —, e sozinho ele não responde
      // "por que os atendimentos foram fechados", que é a pergunta.
      byCloseReason: charts.byCloseReason,
      // O que foi agendado, por produto e marca: agregado, uma linha por par.
      scheduledByEquipment: charts.scheduledByEquipment,
      // Pela MESMA régua: os dois são agregados, não série temporal. Uma linha
      // por (plataforma, motivo) e uma por campanha — o cadastro tem meia dúzia
      // de motivos e a base inteira tinha 36 anúncios distintos em 2026-08-19.
      //
      // É o que permite ao agente responder "qual anúncio está fechando mais?".
      // O `originOutcome` já sai pelo espalhamento do resumo acima, e sozinho
      // ele diz a taxa por plataforma sem dizer por que ela é o que é.
      originCloseReason: charts.originCloseReason,
      campaignOutcome: charts.campaignOutcome,
      // Por página do site da landing (só leads que vieram pelo clique).
      pageOutcome: charts.pageOutcome,
      originsWithoutPage: charts.originsWithoutPage
    }
  });
};

export default ResumoParaApiService;
