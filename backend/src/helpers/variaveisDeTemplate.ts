/**
 * As variáveis `{{1}}`, `{{2}}`… de um message template.
 *
 * Um template aprovado com variável **só é aceito com os parâmetros junto**: a
 * Meta responde `132000` ("Number of parameters does not match") e a mensagem
 * não sai. Medido na produção em 2026-08-19: dos **47 templates aprovados**
 * nas 13 conexões oficiais, **15 têm variável** — quase todos da IBTECH
 * (empresa 9) —, e nenhum caminho do painel mandava parâmetro nenhum. Ou
 * seja, aqueles 15 nunca puderam ser disparados por uma pessoa; só pela API
 * externa, que já montava os parâmetros.
 *
 * Este helper é a implementação única disso. Ele nasceu dentro do
 * `OfficialTemplateController` atendendo só a API externa; virou helper quando
 * o painel passou a precisar do mesmo, porque duas montagens do array de
 * parâmetros divergiriam justamente no que é silencioso — a ordem — e o
 * cliente receberia o valor certo no lugar errado.
 *
 * ## Só o corpo
 *
 * Levantado no mesmo dia: os 47 templates têm apenas os componentes `BODY`
 * (47) e `BUTTONS` (6), **nenhum `HEADER`**, e nenhum botão com variável. Por
 * isso aqui só existe o componente `body`. Cabeçalho de mídia (imagem, vídeo,
 * documento) e botão de URL dinâmica pedem outros formatos de parâmetro — se
 * um template desses aparecer, é acrescentar aqui, não em quem chama.
 */

export interface VariaveisManuais {
  [chave: string]: string;
}

/**
 * A Meta recusa parâmetro de texto com quebra de linha, tabulação ou mais de
 * quatro espaços seguidos (é o `132012`). Como o valor vem de gente digitando
 * — e colar um endereço de duas linhas é o caso mais natural do mundo —,
 * normalizamos em vez de recusar: a mensagem sai, dizendo o que a pessoa quis
 * dizer, em vez de falhar com um código.
 *
 * O MESMO valor normalizado vai para o parâmetro e para o texto gravado no
 * histórico. Normalizar só de um lado faria o CRM mostrar uma mensagem
 * diferente da que o cliente recebeu.
 */
export const normalizarValorDeVariavel = (valor: unknown): string =>
  String(valor ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();

/**
 * Aceita a chave como `"{{1}}"` ou como `"1"` — os dois formatos já circulam
 * na API externa e quebrar um deles derrubaria integração de cliente.
 */
const indiceDaChave = (chave: string): number =>
  parseInt(chave.replace(/\D/g, ""), 10);

const ordenadas = (manualVariables?: VariaveisManuais) => {
  if (!manualVariables || typeof manualVariables !== "object") return [];

  return Object.keys(manualVariables)
    .map(chave => ({
      indice: indiceDaChave(chave),
      valor: normalizarValorDeVariavel(manualVariables[chave])
    }))
    .filter(v => !Number.isNaN(v.indice))
    .sort((a, b) => a.indice - b.indice);
};

/**
 * Monta o array `components` da Graph API a partir das variáveis.
 *
 * `undefined` quando não há variável: template sem parâmetro precisa ir **sem
 * o campo**, e mandar `components: []` é recusado.
 *
 * A ordem é a do NÚMERO do placeholder, não a das chaves do objeto — a Meta
 * casa por posição, então `{{3}}` chegando antes de `{{2}}` entregaria o valor
 * certo no lugar errado, sem erro nenhum.
 */
export const montarComponentesDoCorpo = (
  manualVariables?: VariaveisManuais
): any[] | undefined => {
  const lista = ordenadas(manualVariables);
  if (!lista.length) return undefined;

  return [
    {
      type: "body",
      parameters: lista.map(v => ({ type: "text", text: v.valor }))
    }
  ];
};

/**
 * Troca os `{{n}}` do texto pelos valores, para gravar no histórico do CRM o
 * corpo legível do que foi enviado.
 *
 * Sem isto a conversa mostraria o modelo cru (`Olá, {{1}}!`), e o atendente
 * não teria como saber o que o cliente leu — nem na tela, nem no
 * `lastMessage` da lista.
 */
export const renderizarCorpo = (
  processedText?: string,
  manualVariables?: VariaveisManuais
): string | undefined => {
  if (!processedText) return undefined;

  return ordenadas(manualVariables).reduce((texto, v) => {
    const marcador = new RegExp(`\\{\\{\\s*${v.indice}\\s*\\}\\}`, "g");
    return texto.replace(marcador, v.valor);
  }, processedText);
};
