/**
 * O texto que o cliente REALMENTE leu quando o CRM disparou um template.
 *
 * O corpo de um message template não mora aqui: ele vive aprovado na Meta. Os
 * dois senders (`SendTemplateMessageOfficial` e `SendTemplateMessageIaSolution`)
 * gravam no histórico o `previewBody` que quem chamou mandou junto — e quando
 * ele não vem, gravavam `[Template enviado: <nome>]`.
 *
 * Medido na produção em 2026-08-20: **48 mensagens em 5 empresas** ficaram
 * assim, todas disparadas por **automação do Kanban**. O `KanbanAutomationsModal`
 * guarda só `{ templateName, languageCode }` — nunca houve campo de corpo ali —,
 * então TODO template de automação nasce sem `previewBody`. Na Jacell (empresa 7)
 * são 25: as três automações do pipeline (`follow_nao_compareceu_1`,
 * `pronto_retirada`, `avaliacao_google`).
 *
 * O estrago é maior do que "o balão fica feio": o mesmo texto vai para o
 * `Tickets.lastMessage`, então a lista de atendimentos também mostra o rótulo.
 * O atendente abre a conversa e **não tem como saber o que foi dito ao
 * cliente** — nem para dar continuidade, nem para conferir se o link certo
 * saiu.
 *
 * ## Guardar o corpo na automação não resolveria
 *
 * Seria o caminho óbvio: pedir o texto na hora de cadastrar a automação. Mas
 * quem aprova o template é a Meta, e ele é editado por lá — uma cópia gravada
 * no CRM envelhece em silêncio, e o histórico passaria a afirmar um texto que
 * o cliente não recebeu. Pior que o rótulo. Por isso o corpo é buscado na
 * fonte, **no instante do envio**: aí sim é fotografia do que saiu.
 *
 * Este arquivo é a parte pura (sem rede): achar o modelo na lista, extrair o
 * BODY e preencher os `{{n}}`. Quem busca a lista é
 * `services/TemplateServices/BuscarCorpoDoTemplateService`.
 */

export interface ModeloDeTemplate {
  name?: string;
  language?: string;
  components?: any[];
}

/**
 * `pt_BR`, `pt-BR` e `PT_br` são o mesmo idioma. A Meta devolve `pt_BR` e as
 * automações gravam `pt_BR`, mas o campo é texto livre em quem chama — e uma
 * comparação literal transformaria um hífen digitado à mão em rótulo de novo.
 */
const mesmoIdioma = (a?: string, b?: string): boolean =>
  String(a ?? "").toLowerCase().replace(/-/g, "_") ===
  String(b ?? "").toLowerCase().replace(/-/g, "_");

/**
 * Acha o modelo pelo nome, preferindo o idioma pedido.
 *
 * **Nome sem o idioma ainda vale**: um template só existe em uma língua na
 * prática desta base, e recusar por causa do `languageCode` devolveria o
 * rótulo justamente no caso em que o corpo está ali, à mão. Se houver mais de
 * um idioma, o pedido vence.
 */
export const acharModelo = (
  lista: ModeloDeTemplate[] | undefined,
  templateName: string,
  languageCode?: string
): ModeloDeTemplate | undefined => {
  if (!Array.isArray(lista) || !templateName) return undefined;

  const mesmoNome = lista.filter(t => t?.name === templateName);
  if (!mesmoNome.length) return undefined;

  return mesmoNome.find(t => mesmoIdioma(t.language, languageCode)) || mesmoNome[0];
};

/** O texto do componente BODY — o único que vira balão na conversa. */
export const corpoDoModelo = (modelo?: ModeloDeTemplate): string | undefined => {
  const body = (modelo?.components || []).find(
    (c: any) => String(c?.type ?? "").toUpperCase() === "BODY"
  );
  const texto = body?.text;
  return typeof texto === "string" && texto.length ? texto : undefined;
};

/**
 * Os valores que foram enviados no `components` da Graph API, na ordem.
 *
 * **A ordem é a do array, não a de nenhuma chave**: a Meta casa parâmetro por
 * POSIÇÃO, e é exatamente assim que o cliente leu a frase. Reordenar aqui
 * gravaria no histórico um texto diferente do que saiu — sem erro nenhum.
 */
export const parametrosDoCorpo = (components?: any[]): string[] => {
  if (!Array.isArray(components)) return [];

  const body = components.find(
    (c: any) => String(c?.type ?? "").toLowerCase() === "body"
  );

  return (body?.parameters || [])
    .map((p: any) => (typeof p?.text === "string" ? p.text : ""));
};

/**
 * Troca `{{1}}`, `{{2}}`… pelos valores enviados.
 *
 * Marcador sem valor correspondente **fica como está**. Apagá-lo deixaria uma
 * frase que parece pronta e não está — é a mesma régua da prévia do
 * `TemplateVariables` na tela.
 */
export const preencherCorpo = (
  texto: string,
  components?: any[]
): string => {
  const valores = parametrosDoCorpo(components);
  if (!valores.length) return texto;

  return valores.reduce((atual, valor, i) => {
    if (!valor) return atual;
    const marcador = new RegExp(`\{\{\s*${i + 1}\s*\}\}`, "g");
    return atual.replace(marcador, valor);
  }, texto);
};

/**
 * O corpo legível do que acabou de ser enviado, ou `undefined` quando o modelo
 * não está na lista.
 *
 * `undefined` e não uma frase inventada: quem chama decide o que escrever
 * quando não dá para saber, e hoje esse fallback é o rótulo antigo.
 */
export const corpoDoTemplateEnviado = (
  lista: ModeloDeTemplate[] | undefined,
  templateName: string,
  languageCode?: string,
  components?: any[]
): string | undefined => {
  const corpo = corpoDoModelo(acharModelo(lista, templateName, languageCode));
  return corpo ? preencherCorpo(corpo, components) : undefined;
};
