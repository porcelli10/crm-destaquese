/**
 * As telas do menu, por grupo — a fonte única de duas coisas:
 *
 * 1. as rotas de cada grupo (`layout/MainListItems`, para abrir o grupo da
 *    tela atual e esconder o grupo inteiro quando nada dele sobra);
 * 2. a lista de caixas em Configurações › Menu, onde o admin desmarca o que a
 *    empresa não usa.
 *
 * Ao criar tela nova no menu: acrescente aqui também, senão ela não aparece
 * em Configurações › Menu (e continua sempre visível).
 *
 * `rotas` é uma lista porque um item pode ser um submenu (Campanhas tem três
 * telas): desmarcar o item esconde as três.
 */
export const GRUPOS_DO_MENU = [
  {
    id: "atendimento",
    titulo: "Atendimento",
    itens: [
      { rotulo: "Atendimentos", rotas: ["/tickets"] },
      { rotulo: "Kanban", rotas: ["/kanban"] },
      { rotulo: "Contatos", rotas: ["/contacts"] },
      { rotulo: "Agendamentos", rotas: ["/schedules"] },
      { rotulo: "Respostas rápidas", rotas: ["/quick-messages"] },
      { rotulo: "Tarefas", rotas: ["/todolist"] },
      { rotulo: "Metas", rotas: ["/metas"] },
      { rotulo: "Etiquetas", rotas: ["/tags"] },
      { rotulo: "Chat interno", rotas: ["/chats"] },
    ],
  },
  {
    id: "loja",
    titulo: "Loja",
    itens: [
      { rotulo: "Ordens de Serviço", rotas: ["/service-orders"] },
      { rotulo: "Estoque", rotas: ["/products"] },
      { rotulo: "Compras", rotas: ["/purchases"] },
      { rotulo: "PDV", rotas: ["/pdv"] },
      { rotulo: "Aparelhos usados", rotas: ["/aparelhos-usados"] },
      { rotulo: "Entregas", rotas: ["/entregas"] },
      { rotulo: "Caixa", rotas: ["/finance"] },
      { rotulo: "Comissão dos técnicos", rotas: ["/comissoes-tecnicos"] },
      { rotulo: "Cobranças", rotas: ["/cobrancas"] },
      { rotulo: "Notas fiscais", rotas: ["/notas-fiscais"] },
    ],
  },
  {
    id: "indicadores",
    titulo: "Indicadores",
    itens: [
      { rotulo: "Relatórios", rotas: ["/reports"] },
      { rotulo: "Dashboard", rotas: ["/"] },
      { rotulo: "Ao vivo", rotas: ["/painel"] },
      { rotulo: "Vendedores", rotas: ["/vendedores"] },
      { rotulo: "Orçamentos", rotas: ["/orcamentos"] },
      { rotulo: "Fechamentos", rotas: ["/fechamentos"] },
      { rotulo: "Margem", rotas: ["/margin"] },
      { rotulo: "DRE", rotas: ["/dre"] },
    ],
  },
  {
    id: "marketing",
    titulo: "Marketing",
    itens: [
      { rotulo: "Campanhas", rotas: ["/campaigns", "/contact-lists", "/campaigns-config"] },
      { rotulo: "Funis de mensagem", rotas: ["/funnels"] },
      { rotulo: "Roleta premiada", rotas: ["/roulettes"] },
      { rotulo: "Anúncios (Meta)", rotas: ["/meta-ads"] },
      { rotulo: "Origem dos leads", rotas: ["/lead-origins"] },
      { rotulo: "SMS", rotas: ["/sms"] },
    ],
  },
  {
    id: "administracao",
    titulo: "Administração",
    itens: [
      { rotulo: "Conexões", rotas: ["/connections"] },
      { rotulo: "Templates", rotas: ["/templates"] },
      { rotulo: "Usuários", rotas: ["/users"] },
      { rotulo: "Integrações", rotas: ["/queue-integration"] },
      { rotulo: "API", rotas: ["/messages-api"] },
      // Fixo: é aqui que o menu se configura. Escondê-lo trancaria o admin
      // do lado de fora, sem caminho de volta pela tela.
      { rotulo: "Configurações", rotas: ["/settings"], fixo: true },
      { rotulo: "Comunicados", rotas: ["/announcements"] },
    ],
  },
];

/** Settings.key onde mora a lista (JSON) das rotas escondidas da empresa. */
export const CHAVE_MENU_OCULTO = "menuItensOcultos";

const ROTAS_FIXAS = new Set(
  GRUPOS_DO_MENU.flatMap((g) => g.itens.filter((i) => i.fixo).flatMap((i) => i.rotas))
);

/** Rotas de cada grupo, por id. */
export const ROTAS_DO_GRUPO = GRUPOS_DO_MENU.reduce((acc, g) => {
  acc[g.id] = g.itens.flatMap((i) => i.rotas);
  return acc;
}, {});

/*
 * "Agendas do Google" é só do super-admin (Empresa 1) e é renderizada à parte
 * em MainListItems com esse gate — por isso não entra em `GRUPOS_DO_MENU.itens`
 * (não deve virar um toggle da tela "Configurações › Menu" de cada empresa).
 * Mas a rota precisa constar no grupo para que Administração abra sozinho
 * quando a tela estiver ativa.
 */
ROTAS_DO_GRUPO.administracao = [
  ...ROTAS_DO_GRUPO.administracao,
  "/agendas-google",
];

/**
 * Lê o valor gravado e devolve o conjunto de rotas escondidas.
 *
 * Guarda-se o que está ESCONDIDO, e não o que está visível: tela nova que
 * entrar no menu depois aparece para todas as empresas, em vez de nascer
 * escondida para quem já configurou a lista.
 *
 * Valor ausente ou ilegível = nada escondido (o menu inteiro). Rota fixa
 * nunca entra, mesmo que alguém a grave por fora da tela.
 */
export const lerMenuOculto = (valor) => {
  let lista = [];
  try {
    const lido = typeof valor === "string" ? JSON.parse(valor) : valor;
    if (Array.isArray(lido)) lista = lido;
  } catch (e) {
    lista = [];
  }
  return new Set(
    lista.filter((r) => typeof r === "string" && r.startsWith("/") && !ROTAS_FIXAS.has(r))
  );
};

/** Todas as rotas escondidas? (grupo ou submenu some inteiro) */
export const todasOcultas = (rotas, ocultos) =>
  Boolean(ocultos && ocultos.size) && rotas.length > 0 && rotas.every((r) => ocultos.has(r));

/** O valor a gravar em Settings: lista ordenada, sem rota fixa. */
export const serializarMenuOculto = (ocultos) =>
  JSON.stringify([...lerMenuOculto([...ocultos])].sort());
