/*
 * Modelos de pipeline do Kanban.
 *
 * POR QUE ISTO EXISTE — medido na base de producao em 2026-08-13: das 11
 * empresas com quadro montado, 10 tinham o MESMO pipeline
 * ("Suporte > Agendado > Nao compareceu > Servico finalizado > Fechado"),
 * digitado a mao uma coluna de cada vez a cada cliente novo. O nome das
 * colunas se repetia; a COR nao, porque era escolhida no seletor toda vez —
 * havia 11 verdes diferentes para "Fechado" e 10 laranjas para "Suporte".
 *
 * O catalogo mora no backend, e nao no frontend, porque quem aplica o modelo e
 * o servidor: e la que se decide a posicao de cada coluna e o que ja existe.
 * Catalogo no frontend obrigaria a tela a mandar a lista de volta, e duas
 * copias da mesma lista divergem.
 *
 * As cores foram calibradas a partir dos matizes que a operacao ja usava
 * (laranja para o inicio, azul para o agendamento, vermelho para a perda,
 * verde para a conclusao). Nao ha problema de legibilidade em nenhuma: quem
 * desenha a etiqueta e `helpers/tagTones` no frontend, que escurece a escrita
 * ate 4,5:1 sobre o fundo claro derivado da propria cor.
 */

export interface ColunaDoModelo {
  name: string;
  color: string;
  /** Papel declarado da coluna (vence o nome). Só usado onde o nome não basta. */
  papel?: "lost";
  /** Coluna que segura o agente pausado enquanto o card estiver nela (Tag.manterAgentePausado). */
  holdsAgent?: boolean;
}

/**
 * Template oficial da Meta que o modelo leva junto (13/10/2026). Aplicar o
 * modelo envia estes templates para aprovação na WABA da empresa, para as
 * automações do modelo e o agente (lembrete, follow-up) já terem o que mandar.
 *
 * `precisa` = dados do cliente que entram no TEXTO (a Meta recusa [colchetes]):
 * sem eles o template é pulado e a resposta diz o que falta. Quem tem esses
 * dados (o Rafael, pelo briefing) manda no corpo da aplicação em `loja`.
 */
export interface TemplateMetaDoModelo {
  name: string;
  category: "UTILITY" | "MARKETING";
  body: string;
  buttons: string[];
  bodyExamples?: string[];
  precisa?: Array<"loja" | "endereco" | "linkGoogle">;
}

/** Dados do cliente para preencher os templates que os pedem. */
export interface DadosDaLoja {
  loja?: string;
  endereco?: string;
  linkGoogle?: string;
}

/**
 * Automação "ao entrar na coluna": manda UM template, sem variáveis.
 *
 * Só serve template SEM `{{n}}`: a ação de template do Kanban envia o nome e o
 * idioma e nada mais, e a Meta recusa (132000) template com variável sem
 * parâmetro — nenhum cliente receberia. Os três abaixo são os que as empresas
 * já usam na mão, com botão de resposta rápida.
 *
 * O template precisa estar APROVADO na WABA da empresa (o "Criar template" tem
 * os três como modelo). Antes disso a automação existe e falha no primeiro
 * envio, e a gaveta de execuções mostra o motivo.
 */
export interface AutomacaoDoModelo {
  /** Nome da coluna do modelo onde a automação fica. */
  coluna: string;
  /** Nome da automação, igual ao template — é como as empresas já nomeiam. */
  name: string;
  templateName: string;
}

export interface ModeloDeKanban {
  id: string;
  name: string;
  description: string;
  columns: ColunaDoModelo[];
  automations?: AutomacaoDoModelo[];
  metaTemplates?: TemplateMetaDoModelo[];
}

const MODELOS: ModeloDeKanban[] = [
  {
    id: "assistencia-tecnica",
    name: "Assistência técnica",
    description:
      "O fluxo de quem recebe aparelho para reparo: o cliente chega no suporte, agenda a visita, e o atendimento termina em serviço concluído ou em não comparecimento.",
    columns: [
      // "Em aberto" NÃO é coluna: é a raia do funil, que já existe em todo quadro.
      // "Suporte" TAMBÉM não é coluna desde 2026-10-17: é a etiqueta da aba
      // Suporte. Fica listada para o modelo contar a história inteira do fluxo
      // (e para as automações se pendurarem nela); o ApplyKanbanTemplate
      // garante a etiqueta em vez de criar coluna.
      { name: "Suporte", color: "#F97316" },
      { name: "Agendado", color: "#2563EB" },
      // 13/10/2026: ao lado de "Agendado" — o agente move pra cá quem diz que vai
      // à loja sem agendar (registrar_visita_sem_agendar).
      { name: "Vai sem agendar", color: "#0EA5E9" },
      // 16/10/2026 (Fábio): orçamento logo depois do agendamento. As duas colunas
      // são as da recuperação de orçamento do sistema de agentes, mas aqui nascem
      // PARADAS: o agente só move card pra cá e o funil de follow-up só roda depois
      // de ligado lá (interruptor na aba CRM + scripts/kanban-orcamento.mjs, que
      // cria templates, funil e automações). Os nomes são os que o script procura.
      { name: "Orçamento enviado", color: "#F59E0B" },
      // 23/11/2026: deixou de segurar o agente. O card entra, a IA volta a responder e o funil "Recuperação de
      // orçamento" (rollout de orçamento do agente) manda os templates de recuperação. Pausada, a coluna virava
      // depósito: 2.597 cards em 28 empresas e a loja falou em só 14% deles.
      { name: "Recuperar orçamento", color: "#EF4444" },
      { name: "Não compareceu", color: "#DC2626" },
      // 13/10/2026 (Fábio): do comparecimento ao orçamento e à O.S.
      { name: "Compareceu/Não fechou", color: "#CA8A04" },
      { name: "OS Aberta", color: "#0D9488" },
      { name: "Perdido", color: "#B91C1C", papel: "lost" },
      { name: "Serviço finalizado", color: "#16A34A" },
      { name: "Fechado", color: "#047857" }
    ],
    automations: [
      {
        coluna: "Serviço finalizado",
        name: "pronto_retirada",
        templateName: "pronto_retirada"
      },
      // "Não compareceu" não tem automação de template desde 2026-11-18: ela
      // dispara o funil "Reagendamento" (3 templates), instalado pelo
      // InstalarFunilDeReagendamentoService no fim do ApplyKanbanTemplate.
      {
        coluna: "Fechado",
        name: "avaliacao_google",
        templateName: "avaliacao_google"
      }
    ],
    // Os 5 do doc "Processo para aprovação e configuração dos templates - CRM".
    metaTemplates: [
      {
        name: "pronto_retirada",
        category: "UTILITY",
        precisa: ["loja", "endereco"],
        body: "Olá! ✅\n\nSeu aparelho já está pronto para retirada na {{loja}} - {{endereco}} 📱\n\nPode vir no horário de atendimento da loja.\n\nQualquer dúvida, estamos à disposição!",
        buttons: ["Confirmado!"]
      },
      {
        name: "avaliacao_google",
        category: "UTILITY",
        precisa: ["linkGoogle"],
        body: "Olá, 😊.\n\nSeu atendimento referente ao seu aparelho foi finalizado!\n\nPara concluirmos o registro interno de qualidade do serviço, você pode confirmar sua experiência pelo link abaixo:\n\n{{linkGoogle}}\n\nObrigado.",
        buttons: ["Conta comigo!"]
      },
      {
        name: "confirmacao_agendamento",
        category: "UTILITY",
        body: "Olá, {{1}}. Este é um lembrete do seu agendamento para {{2}}, às {{3}}.\n\nPor favor, confirme sua presença pelo botão abaixo.",
        buttons: ["Confirmar presença"],
        bodyExamples: ["Maria", "15/10", "14:00"]
      },
      {
        name: "follow1dia",
        category: "UTILITY",
        body: "Oi, {{1}}. Seu atendimento sobre {{2}} está pausado. Quer continuar ou podemos finalizar por aqui?",
        buttons: ["Continuar", "Finalizar"],
        bodyExamples: ["Maria", "troca de tela"]
      }
    ]
  },
  {
    id: "funil-de-vendas",
    name: "Funil de vendas",
    description:
      "Funil comercial clássico, para quem vende em vez de consertar: do primeiro contato até o fechamento, com uma coluna para o que se perdeu pelo caminho.",
    columns: [
      { name: "Novo lead", color: "#2563EB" },
      { name: "Em atendimento", color: "#F97316" },
      { name: "Proposta enviada", color: "#7C3AED" },
      { name: "Negociação", color: "#CA8A04" },
      { name: "Fechado", color: "#047857" },
      { name: "Perdido", color: "#DC2626" }
    ]
  }
];

export const listarModelos = (): ModeloDeKanban[] => MODELOS;

export const acharModelo = (id: string): ModeloDeKanban | undefined =>
  MODELOS.find(modelo => modelo.id === id);

/**
 * Nome comparavel: sem espaco sobrando e sem diferenca de maiuscula.
 *
 * Nao removemos acento de proposito. "Nao compareceu" e "Não compareceu" sao
 * colunas com nomes diferentes na tela, e tratar as duas como a mesma faria o
 * modelo pular uma coluna que o usuario nao tem — deixando o quadro incompleto
 * sem dizer por que.
 */
export const nomeComparavel = (nome: string): string =>
  String(nome || "").trim().toLowerCase();
