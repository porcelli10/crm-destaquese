import Whatsapp from "../../models/Whatsapp";
import Tag from "../../models/Tag";
import KanbanAutomation from "../../models/KanbanAutomation";
import MessageFunnel from "../../models/MessageFunnel";
import { logger } from "../../utils/logger";
import {
  createOfficialTemplate,
  listOfficialTemplates
} from "../WABAServices/whatsappOfficialApi";
import SalvarFunilService from "./SalvarFunilService";
import {
  IDIOMA_DO_MODELO,
  NOME_DO_FUNIL,
  PASSOS_DO_REAGENDAMENTO,
  TEMPLATES_DO_REAGENDAMENTO,
  TemplateDoModelo,
  chaveDeNome,
  ehAutomacaoAntigaDeNaoCompareceu,
  ehColunaGatilho,
  temAcaoDeFunil
} from "./modeloReagendamento";
import { TEMPLATE_PRONTO_RETIRADA } from "./templateProntoRetirada";
import {
  linkGoogleDaEmpresa,
  templateAvaliacaoGoogle
} from "./templateAvaliacaoGoogle";

/**
 * Instala o modelo "Reagendamento" (ver modeloReagendamento.ts).
 *
 * Três partes, e cada uma é idempotente — rodar de novo não duplica nada:
 *
 * 1. **Templates na WABA** de cada conexão oficial: só os que faltam (pelo
 *    nome, em pt_BR). Template é da CONTA, então duas conexões da mesma WABA
 *    criam uma vez só.
 * 2. **O funil** "Reagendamento": só se a empresa não tiver nenhum funil com
 *    esse nome. Um que alguém já montou (a IBTECH) não é tocado.
 * 3. **A automação** "ao entrar" em cada coluna "Não compareceu": só se a
 *    coluna ainda não tiver ação de funil. As automações antigas que mandam
 *    o template follow_nao_compareceu* são DESATIVADAS (não apagadas) — sem
 *    isso o cliente receberia as duas mensagens ao mesmo tempo.
 *
 * NUNCA lança: roda na criação da conexão e no modelo de Kanban, e falhar aqui
 * não pode derrubar nenhum dos dois. O resultado diz o que aconteceu.
 */

export interface ResultadoDaInstalacao {
  companyId: number;
  templates: { whatsappId: number; criados: string[]; jaExistiam: string[]; falhas: string[] }[];
  funilId: number | null;
  funilCriado: boolean;
  automacoesCriadas: number[];
  automacoesDesativadas: number[];
  erros: string[];
}

interface Opcoes {
  /** Simular: não cria nada, só diz o que faria. */
  simular?: boolean;
  /** Só a conexão recém-criada (no lugar de todas as oficiais da empresa). */
  whatsappId?: number;
  /** Pular os templates (o Kanban, por exemplo, não precisa refazê-los). */
  semTemplates?: boolean;
  /**
   * Criar também o `pronto_retirada` (sem endereço). Só a criação da conexão
   * pede: o backfill do Reagendamento e o modelo de Kanban não — o modelo cria
   * o dele, com o endereço que a pessoa digitou.
   */
  comProntoRetirada?: boolean;
  /**
   * Criar também o `avaliacao_google`, com o link do cadastro da empresa
   * (2026-12-04). Sem link no cadastro, não cria. Só a criação da conexão pede.
   */
  comAvaliacaoGoogle?: boolean;
}

const motivoDaMeta = (err: any): string =>
  err?.response?.data?.error?.error_user_msg ||
  err?.response?.data?.error?.message ||
  err?.message ||
  String(err);

export const criarTemplatesNaConexao = async (
  whatsapp: Whatsapp,
  simular = false,
  extras: TemplateDoModelo[] = []
): Promise<{ criados: string[]; jaExistiam: string[]; falhas: string[] }> => {
  const resultado = { criados: [] as string[], jaExistiam: [] as string[], falhas: [] as string[] };

  let existentes: any[];
  try {
    existentes = await listOfficialTemplates(whatsapp);
  } catch (err) {
    resultado.falhas.push(`listar: ${motivoDaMeta(err)}`);
    return resultado;
  }

  const nomes = new Set(
    existentes
      .filter(t => t?.language === IDIOMA_DO_MODELO)
      .map(t => String(t?.name || ""))
  );

  for (const t of [...TEMPLATES_DO_REAGENDAMENTO, ...extras]) {
    if (nomes.has(t.name)) {
      resultado.jaExistiam.push(t.name);
      continue;
    }
    if (simular) {
      resultado.criados.push(t.name);
      continue;
    }
    try {
      await createOfficialTemplate({
        whatsapp,
        name: t.name,
        category: t.category,
        language: IDIOMA_DO_MODELO,
        components: t.components
      });
      resultado.criados.push(t.name);
    } catch (err) {
      resultado.falhas.push(`${t.name}: ${motivoDaMeta(err)}`);
    }
  }

  return resultado;
};

const InstalarFunilDeReagendamentoService = async (
  companyId: number,
  opcoes: Opcoes = {}
): Promise<ResultadoDaInstalacao> => {
  const { simular = false } = opcoes;
  const r: ResultadoDaInstalacao = {
    companyId,
    templates: [],
    funilId: null,
    funilCriado: false,
    automacoesCriadas: [],
    automacoesDesativadas: [],
    erros: []
  };

  try {
    // 1. templates
    if (!opcoes.semTemplates) {
      const conexoes = await Whatsapp.findAll({
        where: {
          companyId,
          channel: "official",
          ...(opcoes.whatsappId ? { id: opcoes.whatsappId } : {})
        }
      });
      const extras: TemplateDoModelo[] = [];
      if (opcoes.comProntoRetirada) extras.push(TEMPLATE_PRONTO_RETIRADA);
      if (opcoes.comAvaliacaoGoogle) {
        const avaliacao = templateAvaliacaoGoogle(
          await linkGoogleDaEmpresa(companyId)
        );
        if (avaliacao) extras.push(avaliacao);
      }
      const wabasFeitas = new Set<string>();
      for (const w of conexoes) {
        if ((w as any).somentePonte) continue;
        if (!w.officialWabaId || !w.officialAccessToken) continue;
        if (wabasFeitas.has(w.officialWabaId)) continue;
        wabasFeitas.add(w.officialWabaId);
        const t = await criarTemplatesNaConexao(
          w,
          simular,
          extras
        );
        r.templates.push({ whatsappId: w.id, ...t });
      }
    }

    // 2. funil
    const funis = await MessageFunnel.findAll({ where: { companyId } });
    let funil = funis.find(f => chaveDeNome(f.name) === chaveDeNome(NOME_DO_FUNIL));
    if (funil) {
      r.funilId = funil.id;
    } else if (!simular) {
      funil = await SalvarFunilService({
        companyId,
        name: NOME_DO_FUNIL,
        description:
          "Disparado ao entrar na coluna Não compareceu: na hora, depois de 1 h e depois de 4 h. Para quando o cliente responde.",
        stopOnReply: true,
        passos: PASSOS_DO_REAGENDAMENTO as any
      });
      r.funilId = funil.id;
      r.funilCriado = true;
    } else {
      r.funilCriado = true;
    }

    // 3. automação nas colunas "Não compareceu"
    const colunas = (
      await Tag.findAll({ where: { companyId, kanban: 1 } })
    ).filter(t => ehColunaGatilho(t.name));

    for (const coluna of colunas) {
      const automacoes = await KanbanAutomation.findAll({
        where: { companyId, tagId: coluna.id }
      });

      if (automacoes.some(a => a.active && temAcaoDeFunil(a.actions))) continue;

      for (const a of automacoes) {
        if (a.active && ehAutomacaoAntigaDeNaoCompareceu(a.actions)) {
          if (!simular) await a.update({ active: false });
          r.automacoesDesativadas.push(a.id);
        }
      }

      if (simular) {
        r.automacoesCriadas.push(0);
        continue;
      }

      const nova = await KanbanAutomation.create({
        companyId,
        tagId: coluna.id,
        pipelineId: coluna.pipelineId ?? null,
        name: "reagendamento",
        triggers: JSON.stringify([{ type: "on_enter" }]),
        actions: JSON.stringify([{ type: "funnel", body: "", funnelId: r.funilId }]),
        settings: JSON.stringify({ respectBusinessHours: false }),
        active: true,
        alertaValidoDesde: new Date()
      } as any);
      r.automacoesCriadas.push(nova.id);
    }
  } catch (err: any) {
    r.erros.push(err?.message || String(err));
    logger.error(`[reagendamento] empresa ${companyId}: ${err?.message || err}`);
  }

  return r;
};

/** Para quem só quer disparar e esquecer (criação da conexão, modelo de Kanban). */
export const instalarReagendamentoSemEsperar = (
  companyId: number,
  opcoes: Opcoes = {}
): void => {
  InstalarFunilDeReagendamentoService(companyId, opcoes)
    .then(r =>
      logger.info(
        `[reagendamento] empresa ${companyId}: ${JSON.stringify({
          templates: r.templates,
          funil: r.funilId,
          funilCriado: r.funilCriado,
          automacoes: r.automacoesCriadas,
          desativadas: r.automacoesDesativadas,
          erros: r.erros
        })}`
      )
    )
    .catch(err => logger.error(`[reagendamento] ${err}`));
};

export default InstalarFunilDeReagendamentoService;
