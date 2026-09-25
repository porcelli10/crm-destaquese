/**
 * A saudação que sai ao aceitar um atendimento — só as regras, sem banco e sem
 * rede, para poderem ser testadas sem subir meio sistema.
 *
 * ## Por que existe
 *
 * O atendechat já trazia uma saudação ao aceitar, e ela era inalcançável: o
 * texto estava CRAVADO no bundle do frontend (`TicketListItemCustom`), em
 * português, atrás da chave `Settings.sendGreetingAccepted` — que nenhuma tela
 * mostrava. Medido em 2026-09-25: **57 empresas com a chave, todas
 * `disabled`**, e os outros dois botões Aceitar (cabeçalho da conversa e
 * gaveta do Kanban) nem tentavam mandar.
 *
 * Enquanto isso as lojas faziam à mão, com RESPOSTA RÁPIDA — 516 mensagens
 * medidas no mesmo dia, e o formato delas é o que desenhou este helper:
 *
 * | empresa | atalhos |
 * |---|---|
 * | Dionisio - DicaCell | `BD HELLEN`, `BT HELLEN`, `BD BIA`, `BT BIA` — 435 envios |
 * | Renan - Rc Tech | `a02` (Gabriel), `a11` (Adriana), `apr` |
 * | Richardson - Ritech | `SAUDAÇÃO KARINE`, `saudação` (Evillyn) |
 *
 * Duas coisas ficam evidentes ali: o texto varia **por atendente** (a Hellen
 * usa emoji, a Karine não) e **por turno** (bom dia / boa tarde). O turno o
 * `{{ms}}` do Mustache já resolve sozinho; a pessoa é o que a escolha abaixo
 * resolve.
 */

/**
 * O texto do ATENDENTE vence o da empresa.
 *
 * É a mesma forma da comissão sobre vendas (`Users.commissionRate` sobre
 * `Settings.salesCommissionRate`), e pelo mesmo motivo: o padrão é o que faz a
 * loja inteira ter saudação sem ninguém configurar nada, e a sobrescrita é o
 * que atende quem quer texto próprio — que na base medida é a maioria de quem
 * já usava resposta rápida.
 *
 * **Texto em branco no atendente NÃO é "não mandar nada"**, é "não configurei"
 * — e cai no padrão. Quem quiser silêncio para uma pessoa não tem como dizer
 * isso aqui; o interruptor é da empresa. Foi a escolha deliberada: um campo de
 * texto vazio lido como proibição seria impossível de adivinhar, e o caso
 * comum é justamente o atendente que nunca abriu o próprio cadastro.
 */
export const escolherSaudacao = (
  textoDoAtendente?: string | null,
  textoDaEmpresa?: string | null
): string | null => {
  const doAtendente = (textoDoAtendente ?? "").trim();
  if (doAtendente) return doAtendente;

  const daEmpresa = (textoDaEmpresa ?? "").trim();
  return daEmpresa || null;
};

/**
 * Ausente = DESLIGADO.
 *
 * Só o `"enabled"` dito com todas as letras liga. É o oposto do
 * `assignmentAlert`, que nasce ligado porque no máximo mostra um aviso a mais
 * na tela: isto **manda mensagem para o cliente da loja**, e ligar em 57
 * empresas por efeito de um deploy é a surpresa cara que este projeto evita em
 * toda parte. Mesma régua da régua de cobrança e do "criar a O.S. ao agendar".
 *
 * As 57 linhas existentes já estão em `disabled`, então na prática o deploy
 * não muda nada em lugar nenhum — e as 2 empresas que não têm a chave também
 * ficam de fora, por esta função e não por sorte.
 */
export const saudacaoHabilitada = (valorDoSetting?: string | null): boolean =>
  (valorDoSetting ?? "").trim() === "enabled";

/**
 * Teto de caracteres do texto configurado.
 *
 * A Meta recusa acima de 4.096, mas o limite aqui é de PRODUTO: uma saudação é
 * a primeira frase de uma conversa, e um texto de mil caracteres chegando
 * antes de qualquer pergunta do cliente é o oposto do que ela existe para
 * fazer. Quem precisa de mais tem a resposta rápida.
 */
export const LIMITE_DE_CARACTERES = 500;

/**
 * Recusa o que não cabe, aceita o vazio (que quer dizer "não configurado").
 *
 * `undefined` passa de propósito: quem chama distingue "não mandou o campo" de
 * "mandou em branco", e só o segundo apaga o que está gravado.
 */
export const saudacaoAceitavel = (texto?: string | null): boolean => {
  if (texto === undefined || texto === null) return true;
  if (typeof texto !== "string") return false;
  return texto.trim().length <= LIMITE_DE_CARACTERES;
};

/** Em branco vira NULO, nunca string vazia — a coluna significa "sem texto". */
export const saudacaoValida = (texto?: string | null): string | null => {
  const limpo = (texto ?? "").trim();
  return limpo || null;
};
