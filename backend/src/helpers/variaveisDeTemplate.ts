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
 * Levantado em 2026-08-19: os 47 templates aprovados tinham apenas os
 * componentes `BODY` (47) e `BUTTONS` (6), **nenhum `HEADER`** — por isso aqui
 * só existia o componente `body`.
 *
 * **Deixou de valer em 2026-09-10**, quando o envio da Ordem de Serviço passou a
 * precisar de cabeçalho de DOCUMENTO: é a única forma de a Meta entregar um PDF
 * com a janela de 24h fechada, e essa é a situação em 13 das 15 O.S. medidas.
 * Ver `componenteDeDocumento`. Botão de URL dinâmica continua de fora — pede
 * outro formato de parâmetro, e nenhum template da base usa.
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

/**
 * O cabeçalho de DOCUMENTO de um template — o PDF que vai colado nele.
 *
 * É o único jeito de a Meta entregar um arquivo fora da janela de 24h: mídia
 * livre é recusada, e o template só carrega o documento se o modelo aprovado
 * tiver um header do tipo DOCUMENT. Se o header aprovado for de outro tipo (ou
 * não existir), a Meta responde `132000` e a mensagem não sai — não há como o
 * CRM adivinhar isso, então quem cadastra o template é quem tem de acertar.
 *
 * **Por `id`, e não por `link`.** Os dois são aceitos, e o `link` seria mais
 * curto: o PDF da O.S. já mora na raiz de `public/`, com URL pública. Mas aí a
 * entrega passa a depender de a Meta ALCANÇAR o nosso host no instante do
 * envio — um servidor lento, um Traefik reiniciando no meio de um deploy, e a
 * mensagem falha por um motivo que não tem nada a ver com ela. Com o `id` o
 * arquivo já está lá dentro antes de o template ser disparado, e é o mesmo
 * caminho (`uploadOfficialMedia`) que todo anexo do painel já usa.
 *
 * **O `filename` é o que o cliente vê no balão.** Sem ele o WhatsApp mostra o
 * nome interno da mídia na Meta — um hash —, e o cliente recebe um anexo que
 * não diz que é a ordem de serviço dele.
 */
export const componenteDeDocumento = (
  mediaId: string,
  filename?: string
): any[] => componenteDeMidia("document", mediaId, filename);

/** O que a Meta aceita no cabeçalho de mídia de um template. */
export type TipoDeCabecalho = "image" | "video" | "document";

/**
 * O cabeçalho de mídia de um template — imagem, vídeo ou documento — pelo ID da
 * mídia já subida à Meta (pelos mesmos motivos de `componenteDeDocumento`: o
 * `id` não depende de a Meta alcançar o nosso host no instante do envio).
 *
 * O `filename` só existe no documento: é o que o cliente vê no balão. Imagem e
 * vídeo com `filename` são recusados.
 */
export const componenteDeMidia = (
  tipo: TipoDeCabecalho,
  mediaId: string,
  filename?: string
): any[] => {
  if (!mediaId) return [];

  const midia: any = { id: mediaId };
  if (tipo === "document" && filename) midia.filename = filename;

  return [{ type: "header", parameters: [{ type: tipo, [tipo]: midia }] }];
};

/**
 * Header + body no mesmo array, que é o formato que a Graph API espera.
 *
 * A ORDEM entre os componentes não importa para a Meta (ela casa por `type`), e
 * também não importa para o histórico: `parametrosDoCorpo` acha o `body` pelo
 * tipo, não pela posição. O header vem primeiro porque é assim que se lê o
 * template — mas nada depende disso, e é bom que não dependa.
 *
 * Devolve `undefined` quando não há nem um nem outro: `sendOfficialTemplate` só
 * acrescenta `components` ao corpo quando o array tem item, e um `[]` viajaria
 * até lá para ser descartado.
 */
export const montarComponentes = ({
  documento,
  cabecalho,
  manualVariables
}: {
  documento?: { mediaId: string; filename?: string } | null;
  /** Cabeçalho de imagem, vídeo ou documento (campanha). `documento` é o atalho da O.S. */
  cabecalho?: { tipo: TipoDeCabecalho; mediaId: string; filename?: string } | null;
  manualVariables?: VariaveisManuais;
}): any[] | undefined => {
  const header = cabecalho?.mediaId
    ? componenteDeMidia(cabecalho.tipo, cabecalho.mediaId, cabecalho.filename)
    : documento?.mediaId
    ? componenteDeDocumento(documento.mediaId, documento.filename)
    : [];
  const body = montarComponentesDoCorpo(manualVariables) || [];
  const todos = [...header, ...body];

  return todos.length ? todos : undefined;
};
