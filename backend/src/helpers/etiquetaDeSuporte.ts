/**
 * O nome da etiqueta que decide a fila de **Suporte**, sozinho e sem banco.
 *
 * **Não há coluna no banco marcando "esta é a etiqueta de suporte".** A aba da
 * lista de atendimentos (`TicketsManagerTabs`, no frontend) acha a etiqueta
 * pelo NOME, comparando em minúsculas e sem espaços nas pontas, e todo mundo
 * que fala dessa fila tem de usar exatamente a mesma regra — senão a aba
 * mostra um ticket que o Retornar não consegue tirar de lá, ou que o relatório
 * não conta.
 *
 * Estava dentro de `RemoverEtiquetaDeSuporteService`, que importa os models
 * `Tag` e `TicketTag`. Quem só precisa do NOME — o relatório de espera na fila,
 * e os testes dele — carregava o Sequelize inteiro junto. Mesma extração que o
 * `numeroBrasileiro` já sofreu por sair de `FindContactByNumber`; aquele
 * serviço reexporta a constante, então nada de quem já a importava mudou.
 */
export const NOME_DA_ETIQUETA_DE_SUPORTE = "suporte";

/** A comparação, para os dois lados nunca divergirem. */
export const ehEtiquetaDeSuporte = (nome?: string | null): boolean =>
  String(nome ?? "").trim().toLowerCase() === NOME_DA_ETIQUETA_DE_SUPORTE;

export default NOME_DA_ETIQUETA_DE_SUPORTE;
