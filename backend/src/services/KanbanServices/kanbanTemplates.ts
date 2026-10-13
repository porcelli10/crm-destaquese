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
}

const MODELOS: ModeloDeKanban[] = [
  {
    id: "assistencia-tecnica",
    name: "Assistência técnica",
    description:
      "O fluxo de quem recebe aparelho para reparo: o cliente chega no suporte, agenda a visita, e o atendimento termina em serviço concluído ou em não comparecimento.",
    columns: [
      { name: "Suporte", color: "#F97316" },
      { name: "Agendado", color: "#2563EB" },
      { name: "Não compareceu", color: "#DC2626" },
      { name: "Serviço finalizado", color: "#16A34A" },
      { name: "Fechado", color: "#047857" },
      // 13/10/2026: o agente move pra cá quem diz que vai à loja sem agendar
      // (registrar_visita_sem_agendar). Criada nos 51 quadros ativos no mesmo dia.
      { name: "Vai sem agendar", color: "#0EA5E9" }
    ],
    automations: [
      {
        coluna: "Serviço finalizado",
        name: "pronto_retirada",
        templateName: "pronto_retirada"
      },
      {
        coluna: "Não compareceu",
        name: "follow_nao_compareceu_1",
        templateName: "follow_nao_compareceu_1"
      },
      {
        coluna: "Fechado",
        name: "avaliacao_google",
        templateName: "avaliacao_google"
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
