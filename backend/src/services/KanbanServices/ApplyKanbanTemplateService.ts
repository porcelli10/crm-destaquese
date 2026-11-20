import { instalarReagendamentoSemEsperar } from "../MessageFunnelServices/InstalarFunilDeReagendamentoService";
import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import Pipeline from "../../models/Pipeline";
import KanbanAutomation from "../../models/KanbanAutomation";
import { posicionarColunaDepois } from "./posicionarColuna";
import { garantirPipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { CriarTemplateViaApi } from "../TicketServices/ConfigurarFunilViaApiService";
import { listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import {
  acharModelo,
  nomeComparavel,
  ModeloDeKanban,
  DadosDaLoja
} from "./kanbanTemplates";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import { etiquetaDeSuporteDaEmpresa } from "../TicketServices/EnviarParaSuporteService";

interface Request {
  templateId: string;
  companyId: number;
  /** Em qual funil o modelo é aplicado. Ausente = o padrão da empresa. */
  pipelineId?: number | null;
  /** Dados da loja para os templates que levam nome/endereço/link no texto. */
  loja?: DadosDaLoja;
}

export interface ResultadoDaAplicacao {
  template: { id: string; name: string };
  criadas: Tag[];
  puladas: string[];
  automacoesCriadas: string[];
  automacoesPuladas: string[];
  /** Das criadas agora, as que nasceram DESLIGADAS porque o template ainda não está aprovado na Meta. */
  automacoesAguardandoTemplate: string[];
  /** Templates da Meta enviados para aprovação agora. */
  templatesCriados: string[];
  /** Já existiam na WABA. */
  templatesPulados: string[];
  /** Não enviados, com o motivo (sem conexão oficial, falta dado da loja, Meta recusou…). */
  templatesPendentes: { name: string; motivo: string }[];
}

/**
 * Mesmos valores das automações que as empresas montavam à mão (30 s entre envios) — exceto o horário comercial:
 * desde 26/10/2026 nasce LIGADO. Card movido à noite mandava template de madrugada pro cliente final; a conferência
 * do Rafael (21/10) já apontava isso como erro em todo funil montado à mão.
 */
const AJUSTES = {
  retroactive: false,
  intervalActive: true,
  intervalValue: 30,
  intervalUnit: "segundos",
  respectBusinessHours: true
};
const AJUSTES_DA_AUTOMACAO = JSON.stringify(AJUSTES);
/*
 * 20/11/2026: automação cujo template ainda NÃO está aprovado nasce DESLIGADA, com esta marca. Antes nascia ligada
 * e falhava em silêncio a cada card (o cliente final não recebia o "pronto para retirada" e o motivo só aparecia
 * na gaveta de execuções) — e ficava assim para sempre quando o template nem era enviado (loja sem link do Google).
 * Quem liga depois: a revisão final do Rafael (POST /api/kanban/automations/active) quando a Meta aprova, ou a
 * loja, no painel. A marca separa "esperando template" de "a loja desligou de propósito".
 */
const AJUSTES_AGUARDANDO_TEMPLATE = JSON.stringify({ ...AJUSTES, aguardandoTemplate: true });

/** A conexão por onde os templates da empresa saem (oficial com WABA, ou iaSolution). */
async function conexaoDeTemplates(companyId: number) {
  const conexoes = await Whatsapp.findAll({ where: { companyId } });
  return (
    conexoes.find(
      c =>
        (c.channel === "official" && (c as any).officialWabaId) ||
        c.channel === "iasolution"
    ) || null
  );
}

/**
 * Templates que a WABA da empresa tem (qualquer status). `null` = não dá para saber (iaSolution, ou a Meta não
 * respondeu) — aí nada muda em relação a antes: envia-se tudo e a automação nasce ligada.
 */
async function templatesDaWaba(conexao: Whatsapp | null): Promise<any[] | null> {
  if (!conexao || conexao.channel !== "official") return null;
  try {
    return await listOfficialTemplates(conexao);
  } catch (e) {
    logger.warn(
      `[kanban-modelo] não consegui listar os templates da WABA: ${
        e instanceof Error ? e.message : e
      }`
    );
    return null;
  }
}

const DADO_ROTULO: Record<string, string> = {
  loja: "nome da loja",
  endereco: "endereço da loja",
  linkGoogle: "link de avaliação do Google"
};

/**
 * Templates da Meta do modelo (13/10/2026): envia para aprovação os que a
 * WABA da empresa ainda não tem. NUNCA derruba a aplicação do modelo — colunas
 * e automações já foram gravadas; o que não deu para enviar volta em
 * `templatesPendentes` com o motivo, e reaplicar o modelo tenta de novo só
 * esses (o que já existe é pulado).
 */
async function enviarTemplatesDaMeta(
  modelo: ModeloDeKanban,
  conexao: Whatsapp | null,
  daWaba: any[] | null,
  loja?: DadosDaLoja
) {
  const templatesCriados: string[] = [];
  const templatesPulados: string[] = [];
  const templatesPendentes: { name: string; motivo: string }[] = [];
  const lista = modelo.metaTemplates || [];
  if (!lista.length) {
    return { templatesCriados, templatesPulados, templatesPendentes };
  }

  if (!conexao) {
    lista.forEach(t =>
      templatesPendentes.push({
        name: t.name,
        motivo: "a empresa não tem conexão oficial (API da Meta) conectada"
      })
    );
    return { templatesCriados, templatesPulados, templatesPendentes };
  }

  // Quem a WABA já tem (qualquer status) não é enviado de novo.
  const existentes: Set<string> | null = daWaba
    ? new Set(daWaba.map((t: any) => String(t.name)))
    : null;

  for (const t of lista) {
    if (existentes?.has(t.name)) {
      templatesPulados.push(t.name);
      continue;
    }

    const falta = (t.precisa || []).filter(
      k => !String(loja?.[k] || "").trim()
    );
    if (falta.length) {
      templatesPendentes.push({
        name: t.name,
        motivo: `falta ${falta.map(k => DADO_ROTULO[k]).join(" e ")} da loja`
      });
      continue;
    }

    const body = t.body.replace(
      /\{\{(loja|endereco|linkGoogle)\}\}/g,
      (_m, k) => String(loja?.[k as keyof DadosDaLoja] || "").trim()
    );

    try {
      // eslint-disable-next-line no-await-in-loop
      await CriarTemplateViaApi({
        whatsappId: conexao.id,
        name: t.name,
        category: t.category,
        language: "pt_BR",
        body,
        buttons: t.buttons,
        bodyExamples: t.bodyExamples
      });
      templatesCriados.push(t.name);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/already exist|j[aá] existe|2388023/i.test(msg)) {
        templatesPulados.push(t.name);
      } else {
        templatesPendentes.push({ name: t.name, motivo: msg.slice(0, 200) });
      }
    }
  }

  return { templatesCriados, templatesPulados, templatesPendentes };
}

/**
 * Aplica um modelo de pipeline ao quadro da empresa.
 *
 * A regra e ACRESCENTAR, nunca apagar:
 *
 * - Coluna cujo nome ja existe no quadro e PULADA. Aplicar o mesmo modelo duas
 *   vezes nao duplica nada, e quem ja tem meio pipeline montado completa o
 *   resto num clique.
 * - Nada e excluido. Apagar uma coluna faz os cards perderem a etapa em que
 *   estao, e isso nao tem volta — nao e efeito aceitavel para um botao que o
 *   usuario aperta para "ganhar tempo".
 *
 * A resposta diz o que foi criado E o que foi pulado, para a tela poder
 * relatar o que realmente aconteceu. Um "pronto!" depois de nao criar nada
 * seria mentira.
 */
const ApplyKanbanTemplateService = async ({
  templateId,
  companyId,
  pipelineId,
  loja
}: Request): Promise<ResultadoDaAplicacao> => {
  const modelo: ModeloDeKanban | undefined = acharModelo(templateId);

  if (!modelo) {
    throw new AppError("ERR_KANBAN_TEMPLATE_NOT_FOUND", 404);
  }

  /*
   * O modelo é aplicado a UM funil.
   *
   * As colunas já existentes conferidas são as DAQUELE funil, não as da
   * empresa: com dois funis, comparar contra a empresa inteira faria o modelo
   * pular "Fechado" no funil novo porque o funil de vendas já tem uma — e o
   * quadro nasceria incompleto, sem dizer por quê.
   */
  /*
   * Funil escolhido é CONFERIDO contra a empresa; sem escolha, o padrão é
   * criado se ainda não existir — ver `garantirPipelinePadrao`. Sem a
   * conferência, um id de outra empresa criaria as colunas apontando para o
   * funil dela: elas não apareceriam em quadro nenhum, e o modelo diria que
   * aplicou.
   */
  let funil: number;

  if (pipelineId) {
    const escolhido = await Pipeline.findOne({
      where: { id: pipelineId, companyId }
    });
    if (!escolhido) throw new AppError("ERR_PIPELINE_NOT_FOUND", 404);
    funil = escolhido.id;
  } else {
    funil = (await garantirPipelinePadrao(companyId)).id;
  }

  const existentes = await Tag.findAll({
    where: { companyId, kanban: 1, pipelineId: funil },
    order: [
      ["position", "ASC"],
      ["id", "ASC"]
    ]
  });

  const jaNoQuadro = new Set(existentes.map(tag => nomeComparavel(tag.name)));

  /*
   * As colunas novas entram DEPOIS das que ja estao la, na ordem do modelo.
   *
   * O `position` precisa ser gravado na mao: o `Tag.position` tem default 0, e
   * quadros montados antes da reordenacao existir tem todas as colunas em 0
   * (a ordenacao cai no `id`). Sem isto, as colunas do modelo nasceriam todas
   * em 0 e se embaralhariam com as antigas.
   */
  const maiorPosicao = existentes.reduce(
    (maior, tag) => Math.max(maior, Number(tag.position) || 0),
    0
  );

  const criadas: Tag[] = [];
  const puladas: string[] = [];

  // Toda coluna do funil, existente ou criada agora, pelo nome comparável: é
  // nela que as automações do modelo se penduram.
  const colunasPorNome = new Map<string, Tag>();
  existentes.forEach(tag => colunasPorNome.set(nomeComparavel(tag.name), tag));

  for (const coluna of modelo.columns) {
    if (jaNoQuadro.has(nomeComparavel(coluna.name))) {
      puladas.push(coluna.name);
      continue;
    }

    // "Suporte" não é coluna (2026-10-17): garante a etiqueta da aba Suporte e
    // segue. As automações do modelo que apontassem para ela se penduram na
    // etiqueta (o `EnviarParaSuporteService` dispara "ao entrar").
    if (ehEtiquetaDeSuporte(coluna.name)) {
      // eslint-disable-next-line no-await-in-loop
      const etiqueta = await etiquetaDeSuporteDaEmpresa(companyId);
      colunasPorNome.set(nomeComparavel(coluna.name), etiqueta);
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    const tag = await Tag.create({
      name: coluna.name,
      color: coluna.color,
      kanban: 1,
      companyId,
      pipelineId: funil,
      position: maiorPosicao + criadas.length + 1,
      ...(coluna.papel ? { papel: coluna.papel } : {}),
      ...(coluna.holdsAgent ? { manterAgentePausado: true } : {})
    } as any);

    /*
     * Quadro que já existia: a coluna nova entra logo depois da coluna que a
     * precede no modelo, se o quadro tiver essa (16/10/2026 — "Orçamento
     * enviado" caía depois de "Fechado", longe de "Vai sem agendar"). Sem a
     * vizinha no quadro, fica no fim como antes.
     */
    const idx = modelo.columns.indexOf(coluna);
    const anterior = idx > 0 ? colunasPorNome.get(nomeComparavel(modelo.columns[idx - 1].name)) : undefined;
    if (existentes.length && anterior) {
      // eslint-disable-next-line no-await-in-loop
      await posicionarColunaDepois(companyId, funil, tag.id, anterior.id);
    }

    // Uma coluna criada agora conta para as proximas do mesmo modelo: um
    // modelo com "Fechado" duas vezes nao criaria duas.
    jaNoQuadro.add(nomeComparavel(coluna.name));
    colunasPorNome.set(nomeComparavel(coluna.name), tag);
    criadas.push(tag);
  }

  /*
   * Automações do modelo. A regra é a mesma das colunas: ACRESCENTAR, nunca
   * mexer no que existe. Coluna que já tem automação com aquele template é
   * PULADA — aplicar de novo não duplica, e o template não sai em dobro para
   * o mesmo cliente. Automação que a empresa montou diferente na mesma coluna
   * é respeitada: só se compara o template.
   */
  const automacoesCriadas: string[] = [];
  const automacoesPuladas: string[] = [];
  const automacoesAguardandoTemplate: string[] = [];

  // Uma leitura só da WABA serve às duas decisões: automação nasce ligada? template já existe?
  const temAlgoDaMeta = Boolean((modelo.automations || []).length || (modelo.metaTemplates || []).length);
  const conexao = temAlgoDaMeta ? await conexaoDeTemplates(companyId) : null;
  const daWaba = await templatesDaWaba(conexao);
  // Sem conexão de template nenhuma, nada está aprovado; com conexão que não dá para ler (`null`), não se sabe.
  const aprovados: Set<string> | null = !conexao
    ? new Set<string>()
    : daWaba
      ? new Set(daWaba.filter((t: any) => t.status === "APPROVED").map((t: any) => String(t.name)))
      : null;

  for (const auto of modelo.automations || []) {
    const coluna = colunasPorNome.get(nomeComparavel(auto.coluna));
    if (!coluna) {
      automacoesPuladas.push(auto.name);
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    const daColuna = await KanbanAutomation.findAll({
      where: { companyId, tagId: coluna.id },
      attributes: ["id", "actions"]
    });

    const jaTem = daColuna.some(a => {
      const texto =
        typeof a.actions === "string" ? a.actions : JSON.stringify(a.actions);
      return String(texto || "").includes(`"${auto.templateName}"`);
    });

    if (jaTem) {
      automacoesPuladas.push(auto.name);
      continue;
    }

    const aguardando = aprovados !== null && !aprovados.has(auto.templateName);

    // eslint-disable-next-line no-await-in-loop
    await KanbanAutomation.create({
      companyId,
      tagId: coluna.id,
      name: auto.name,
      triggers: JSON.stringify([{ type: "on_enter" }]),
      actions: JSON.stringify([
        { type: "template", body: "", templateName: auto.templateName }
      ]),
      settings: aguardando ? AJUSTES_AGUARDANDO_TEMPLATE : AJUSTES_DA_AUTOMACAO,
      active: !aguardando,
      alertaValidoDesde: new Date()
    } as any);

    automacoesCriadas.push(auto.name);
    if (aguardando) automacoesAguardandoTemplate.push(auto.name);
  }

  const { templatesCriados, templatesPulados, templatesPendentes } =
    await enviarTemplatesDaMeta(modelo, conexao, daWaba, loja);

  // "Não compareceu" dispara o funil Reagendamento (templates + funil +
  // automação). Sem esperar: são chamadas à Meta, e o serviço nunca lança.
  if (modelo.id === "assistencia-tecnica") {
    instalarReagendamentoSemEsperar(companyId);
  }

  return {
    template: { id: modelo.id, name: modelo.name },
    criadas,
    puladas,
    automacoesCriadas,
    automacoesPuladas,
    automacoesAguardandoTemplate,
    templatesCriados,
    templatesPulados,
    templatesPendentes
  };
};

export default ApplyKanbanTemplateService;
