import { instalarReagendamentoSemEsperar } from "../MessageFunnelServices/InstalarFunilDeReagendamentoService";
import { papelPadraoPeloNome } from "../../helpers/papelDaColuna";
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
import { linkGoogleDaEmpresa } from "../MessageFunnelServices/templateAvaliacaoGoogle";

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

/**
 * As conexões por onde os templates da empresa saem: UMA por conta da Meta (WABA) entre as oficiais, ou a iaSolution.
 *
 * 20/11/2026 (Top Phone, empresa com 2 números em contas diferentes): pegava-se só a PRIMEIRA conexão oficial. Os
 * templates do modelo iam para uma conta e a outra ficava sem — e a automação é da empresa, dispara pelo número em
 * que o card está. Card do número sem template não tinha o que enviar. Agora cada conta recebe os seus.
 * A ordem de antes continua valendo para a primeira: se ela é iaSolution, é só ela (como era).
 */
async function conexoesDeTemplates(companyId: number): Promise<Whatsapp[]> {
  const conexoes = await Whatsapp.findAll({ where: { companyId } });
  const servem = conexoes.filter(
    c =>
      (c.channel === "official" && (c as any).officialWabaId) ||
      c.channel === "iasolution"
  );
  if (!servem.length) return [];
  if (servem[0].channel !== "official") return [servem[0]];
  const porWaba = new Map<string, Whatsapp>();
  servem
    .filter(c => c.channel === "official")
    .forEach(c => {
      const waba = String((c as any).officialWabaId);
      if (!porWaba.has(waba)) porWaba.set(waba, c);
    });
  return Array.from(porWaba.values());
}

/** Nome que aparece no motivo quando a pendência é de UMA das conexões. */
const rotuloDaConexao = (c: Whatsapp) => String((c as any).name || `#${c.id}`);

/**
 * Junta o resultado do envio em cada conta: criado em qualquer uma conta como criado; "já existia" só se não foi
 * criado em nenhuma; pendência igual em todas aparece uma vez, e a que é de uma conta só diz qual.
 */
export function juntarEnvios(
  conexoes: { rotulo: string }[],
  envios: {
    templatesCriados: string[];
    templatesPulados: string[];
    templatesPendentes: { name: string; motivo: string }[];
  }[]
) {
  const criados: string[] = [];
  const pulados: string[] = [];
  const porChave = new Map<string, { name: string; motivo: string; rotulos: string[] }>();
  envios.forEach((r, i) => {
    r.templatesCriados.forEach(n => { if (!criados.includes(n)) criados.push(n); });
    r.templatesPulados.forEach(n => { if (!pulados.includes(n)) pulados.push(n); });
    r.templatesPendentes.forEach(p => {
      const chave = `${p.name}|${p.motivo}`;
      const item = porChave.get(chave) || { name: p.name, motivo: p.motivo, rotulos: [] };
      item.rotulos.push(conexoes[i]?.rotulo || "");
      porChave.set(chave, item);
    });
  });
  const templatesPendentes: { name: string; motivo: string }[] = [];
  porChave.forEach(p => {
    const deTodas = envios.length <= 1 || p.rotulos.length === envios.length;
    templatesPendentes.push({
      name: p.name,
      motivo: deTodas ? p.motivo : `${p.motivo} (conexão ${p.rotulos.join(", ")})`
    });
  });
  return {
    templatesCriados: criados,
    templatesPulados: pulados.filter(n => !criados.includes(n)),
    templatesPendentes
  };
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
      ...((coluna.papel || papelPadraoPeloNome(coluna.name))
        ? { papel: coluna.papel || papelPadraoPeloNome(coluna.name) }
        : {}),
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
  const conexoes = temAlgoDaMeta ? await conexoesDeTemplates(companyId) : [];
  const leituras = await Promise.all(conexoes.map(c => templatesDaWaba(c)));
  // Sem conexão de template nenhuma, nada está aprovado; com conexão que não dá para ler (`null`), não se sabe.
  // Com mais de uma conta, "aprovado" é aprovado em TODAS: o card pode estar em qualquer um dos números.
  const aprovadosDe = (lista: any[]) =>
    new Set(lista.filter((t: any) => t.status === "APPROVED").map((t: any) => String(t.name)));
  let aprovados: Set<string> | null = new Set<string>();
  if (conexoes.length) {
    if (leituras.some(l => l === null)) aprovados = null;
    else {
      const sets = (leituras as any[][]).map(aprovadosDe);
      aprovados = new Set(Array.from(sets[0]).filter(n => sets.every(s => s.has(n))));
    }
  }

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

  // Cada conta da Meta recebe os templates que ainda não tem (sem conexão: tudo volta pendente, com o motivo).
  // O link do Google vem do cadastro da empresa quando o pedido não traz um.
  const lojaComLink: DadosDaLoja = {
    ...(loja || {}),
    linkGoogle:
      String(loja?.linkGoogle || "").trim() ||
      (await linkGoogleDaEmpresa(companyId)) ||
      undefined
  };
  const envios = [];
  if (!conexoes.length) envios.push(await enviarTemplatesDaMeta(modelo, null, null, lojaComLink));
  for (let i = 0; i < conexoes.length; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    envios.push(await enviarTemplatesDaMeta(modelo, conexoes[i], leituras[i], lojaComLink));
  }
  const { templatesCriados, templatesPulados, templatesPendentes } = juntarEnvios(
    conexoes.map(c => ({ rotulo: rotuloDaConexao(c) })),
    envios
  );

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
