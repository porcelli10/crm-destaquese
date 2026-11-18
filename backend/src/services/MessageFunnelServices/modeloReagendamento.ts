/**
 * O modelo "Reagendamento" (2026-11-18): o funil que a coluna "Não compareceu"
 * do Kanban dispara, e os três templates que ele usa.
 *
 * Nasceu na IBTECH (funil 45, 07/11), montado à mão, e virou padrão a pedido do
 * Fabio: toda empresa ganha os templates quando a conexão oficial é criada, e o
 * funil fica ligado à coluna "Não compareceu".
 *
 * Os TEXTOS ficam aqui, e não num cadastro: são os que vão para a revisão da
 * Meta em cada WABA. Mudar um texto aqui não muda o template já aprovado nas
 * contas — só o das próximas conexões.
 */

export const IDIOMA_DO_MODELO = "pt_BR";

export const NOME_DO_FUNIL = "Reagendamento";

/** A coluna do Kanban que dispara o funil (maiúscula, espaço e acento não contam). */
export const COLUNA_GATILHO = "nao compareceu";

const BOTOES_MANHA_TARDE = {
  type: "BUTTONS",
  buttons: [
    { type: "QUICK_REPLY", text: "Manhã" },
    { type: "QUICK_REPLY", text: "Tarde" }
  ]
};

export interface TemplateDoModelo {
  name: string;
  category: "UTILITY" | "MARKETING";
  components: any[];
}

export const TEMPLATES_DO_REAGENDAMENTO: TemplateDoModelo[] = [
  {
    name: "nao_compareceu",
    category: "UTILITY",
    components: [
      {
        type: "BODY",
        text:
          "Olá, 😊\nPercebemos que você não conseguiu comparecer ao seu diagnóstico agendado. Eu entendo\n\n" +
          "Qual período fica melhor pra você pra gente encontrar um horário melhor?\n\n" +
          "De manha ou tarde fica melhor?"
      },
      BOTOES_MANHA_TARDE
    ]
  },
  {
    name: "follow_reagendamento_1",
    category: "UTILITY",
    components: [
      {
        type: "BODY",
        text:
          "Olá! Sentimos sua falta no atendimento de hoje, mas entendemos que imprevistos acontecem. 😊\n" +
          "Ainda podemos encontrar um novo horário para te atender.\n" +
          "Qual período fica melhor: manhã ou tarde?"
      },
      BOTOES_MANHA_TARDE
    ]
  },
  {
    // MARKETING: é a "última chamada", e foi nessa categoria que a Meta
    // aprovou o da IBTECH. Mandar como UTILITY só faria a Meta reclassificar.
    name: "follow_reagendamento_2",
    category: "MARKETING",
    components: [
      {
        type: "BODY",
        text:
          "Oi, {{1}}! Não quero ser inconveniente, então essa é a última vez que eu te chamo pra falar sobre resolver o problema do seu aparelho. 😊\n\n" +
          "Ainda podemos te ajudar! Nossa equipe conta com técnicos especializados para avaliar seu aparelho, identificar o problema e apresentar a melhor solução. Você aprova o orçamento antes de qualquer reparo.\n\n" +
          "Tenho 2 horários aqui pra você, você prefere de manha ou a tarde?",
        example: { body_text: [["João"]] }
      },
      BOTOES_MANHA_TARDE
    ]
  }
];

/**
 * {{1}} do último passo = primeiro nome do contato. Sem nome de verdade (o
 * contato que é só o número), "tudo bem": "Oi, tudo bem!" — variável vazia faz
 * a Meta recusar o template inteiro, e foi assim que o 3º passo da IBTECH não
 * saiu nenhuma vez entre 07/11 e 18/11.
 */
export const VARIAVEIS_DO_ULTIMO_PASSO = {
  "1": { origem: "contato", campo: "primeiroNome", padrao: "tudo bem" }
};

/** Os passos, nos tempos do funil da IBTECH: na hora, +1 h, +4 h. */
export const PASSOS_DO_REAGENDAMENTO = [
  { templateName: "nao_compareceu", delayMinutes: 0 },
  { templateName: "follow_reagendamento_1", delayMinutes: 60 },
  {
    templateName: "follow_reagendamento_2",
    delayMinutes: 240,
    templateVariables: VARIAVEIS_DO_ULTIMO_PASSO
  }
].map(p => ({
  channel: "whatsapp",
  body: null,
  subject: null,
  templateLanguage: IDIOMA_DO_MODELO,
  mediaId: null,
  active: true,
  templateVariables: null as any,
  ...p
}));

/** Maiúscula, espaço nas pontas e acento não contam. */
export const chaveDeNome = (nome: unknown): string =>
  String(nome ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");

export const ehColunaGatilho = (nome: unknown): boolean =>
  chaveDeNome(nome) === COLUNA_GATILHO;

/**
 * As automações antigas da coluna que o funil SUBSTITUI: as que mandam o
 * template follow_nao_compareceu* (a do modelo de Kanban de agosto). Outras
 * ações na mesma coluna ("Retomar IA", aviso no painel) ficam como estão.
 */
export const ehAutomacaoAntigaDeNaoCompareceu = (actions: unknown): boolean => {
  const lista = lerAcoes(actions);
  return (
    lista.length > 0 &&
    lista.every(
      a =>
        a?.type === "template" &&
        /^follow_nao_compareceu/i.test(String(a?.templateName || ""))
    )
  );
};

export const temAcaoDeFunil = (actions: unknown): boolean =>
  lerAcoes(actions).some(a => a?.type === "funnel");

const lerAcoes = (actions: unknown): any[] => {
  if (Array.isArray(actions)) return actions;
  if (typeof actions === "string") {
    try {
      const v = JSON.parse(actions);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  return [];
};
