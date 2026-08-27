/**
 * A janela de conversação do WhatsApp: 24h a partir da última mensagem do
 * CLIENTE. Passado o prazo, só sai template — a Meta recusa o resto.
 *
 * Aqui mora só a pergunta "este canal TEM janela?", que é a que o servidor
 * precisa responder para decidir se vale a pena consultar a última entrada. A
 * contagem e os limiares ficam no frontend (`helpers/janelaDeConversa.js`),
 * que é quem desenha.
 *
 * Isto era `const TEM_JANELA_DE_24H = "official"` privado dentro do
 * `PainelAoVivoService`; virou helper quando o `ListTicketsService` passou a
 * precisar da mesma pergunta. Duas cópias divergiriam no dia em que outro
 * canal ganhasse janela — e a divergência apareceria como "o painel mostra a
 * bolinha e a lista não", sem erro em lugar nenhum. Mesma extração que o
 * `etiquetaDeSuporte` e o `numeroBrasileiro` já sofreram.
 */
export const CANAL_COM_JANELA = "official";

/**
 * A janela só existe no canal oficial (Meta Cloud API). Nos outros não há
 * bloqueio nenhum, e um indicador ali afirmaria uma regra que não se aplica.
 */
export const canalTemJanela = (channel?: string | null): boolean =>
  channel === CANAL_COM_JANELA;
