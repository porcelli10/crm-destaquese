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

/**
 * 24 horas, em milissegundos. É o número da META, não escolha nossa.
 *
 * Ele também existe em `frontend/src/helpers/janelaDeConversa.js`, e os dois
 * arquivos não podem se importar (builds separados). A duplicação é aceitável
 * porque o valor é de terceiro e fixo há anos; o que NÃO pode voltar a existir
 * é o mesmo limiar escrito em dois componentes do MESMO lado, que foi o defeito
 * de 2026-08-26 — o painel dizendo "está acabando" enquanto a conversa ao lado
 * mostrava o selo verde.
 */
export const JANELA_MS = 24 * 60 * 60 * 1000;

/**
 * Dá para mandar texto livre agora?
 *
 * Só o SERVIDOR pode responder isso para valer: a tela desenha um indicador, e
 * uma aba aberta há horas desenha um indicador velho. Quem decide entre texto
 * e template no instante do envio é esta função.
 *
 * **Sem entrada nenhuma a janela está FECHADA.** Cliente que nunca escreveu
 * nunca abriu janela — e é exatamente o caso da cobrança, em que a loja fala
 * primeiro. Tratar "não sei" como aberta faria o CRM tentar texto livre e levar
 * a recusa da Meta, com o lojista achando que a mensagem saiu.
 */
export const janelaAberta = (
  ultimaEntrada?: Date | string | null,
  agora: number = Date.now()
): boolean => {
  if (!ultimaEntrada) return false;

  const base = new Date(ultimaEntrada).getTime();
  if (!Number.isFinite(base)) return false;

  return base + JANELA_MS > agora;
};

/**
 * A última entrada que CONTA para a janela: a recebida depois que a conexão
 * existe.
 *
 * Ao conectar um número em Coexistência, o CRM importa até 180 dias de conversa
 * do app do celular, com a data original. Para a Meta, a janela só abre com
 * mensagem recebida pela Cloud API — o que o cliente mandou pelo app antes do
 * onboarding não conta. Sem este corte, nas primeiras 24h de toda conexão nova a
 * tela dizia "janela aberta" e a Meta recusava o texto (Rei do Celular,
 * 20/10/2026: 10 recusas em 3 atendimentos).
 *
 * Vale para quem pega o MAX das recebidas: se houver uma entrada depois da
 * conexão, ela é o MAX e passa; se o MAX é anterior, nenhuma passa. Sem a data
 * da conexão, devolve a entrada como veio.
 */
export const entradaQueAbreJanela = (
  ultimaEntrada?: Date | string | null,
  conexaoCriadaEm?: Date | string | null
): Date | string | null => {
  if (!ultimaEntrada) return null;
  if (!conexaoCriadaEm) return ultimaEntrada;

  const entrada = new Date(ultimaEntrada).getTime();
  const conexao = new Date(conexaoCriadaEm).getTime();
  if (!Number.isFinite(conexao)) return ultimaEntrada;

  return entrada < conexao ? null : ultimaEntrada;
};
