import { NOMES_DAS_VARIAVEIS } from "../services/ServiceOrderServices/valoresDaOs";

/**
 * As regras de montar o template que leva a Ordem de Serviço — sem rede.
 *
 * O template precisa nascer com **cabeçalho de DOCUMENTO**: é a única forma de a
 * Meta entregar um PDF com a janela de 24h fechada, e essa é a situação em 13 das
 * 15 O.S. medidas na produção em 2026-09-10.
 *
 * Fica aqui, e não no serviço, porque cada uma destas regras é um jeito de a Meta
 * recusar o template com um erro que não diz qual delas foi.
 */

/** O nome que a tela sugere, e que quase ninguém vai querer mudar. */
export const NOME_SUGERIDO = "ordem_de_servico";

/**
 * O corpo padrão.
 *
 * Duas variáveis e nada mais: o nome de quem recebe e o número da O.S. Quanto
 * mais variável, mais chance de uma vir vazia — e **parâmetro vazio faz a Meta
 * recusar a mensagem inteira**, não só aquele pedaço.
 *
 * Sem acento? Não: aqui pode. O limite de 160 caracteres do GSM-03.38 é do SMS;
 * template de WhatsApp é UTF-8 e o acento não custa nada.
 */
export const CORPO_PADRAO =
  "Olá {{1}}! Segue em anexo a sua ordem de serviço nº {{2}}. " +
  "Qualquer dúvida, responda esta mensagem.";

/** As variáveis do `CORPO_PADRAO`, na ordem das posições. */
export const VARIAVEIS_PADRAO = ["cliente", "numero"];

/**
 * `UTILITY`, nunca `MARKETING`.
 *
 * A O.S. é transacional — o cliente deixou um aparelho e está recebendo o
 * documento dele. Categoria errada é motivo de recusa na revisão, e MARKETING
 * ainda cai nos limites de marketing da conta.
 */
export const CATEGORIA = "UTILITY";

export const IDIOMA = "pt_BR";

/**
 * O nome de um template só aceita **minúsculas, dígitos e sublinhado**.
 *
 * A Meta recusa qualquer outra coisa — e o reflexo de quem digita é escrever
 * "Ordem de Serviço", com maiúscula, espaço e cedilha. Consertar aqui é melhor do
 * que devolver um erro sobre um caractere.
 */
export const nomeDeTemplate = (valor: unknown): string =>
  String(valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    // O bloco de diacríticos combinantes, escrito por CÓDIGO e não colado como
    // caractere: colado, ele é invisível no editor e some numa cópia entre
    // ferramentas — foi assim que a regex do `\s` deste projeto virou a letra s.
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 512);

/** Os `{{n}}` que o corpo usa, na ordem, sem repetir. */
export const posicoesDoCorpo = (corpo: string): number[] => {
  const achados = String(corpo ?? "").match(/\{\{\s*\d+\s*\}\}/g) || [];

  const numeros = achados
    .map(m => parseInt(m.replace(/\D/g, ""), 10))
    .filter(n => Number.isFinite(n));

  return [...new Set(numeros)].sort((a, b) => a - b);
};

export interface ProblemaDoTemplate {
  campo: string;
  mensagem: string;
}

/**
 * O que impede este template de ser criado.
 *
 * Devolve **todos** os problemas de uma vez: senão a pessoa salva quatro vezes
 * para achar os quatro. Mesma régua da régua de cobrança e dos funis.
 */
export const problemasDoTemplate = ({
  nome,
  corpo,
  variaveis
}: {
  nome: string;
  corpo: string;
  variaveis: string[];
}): ProblemaDoTemplate[] => {
  const problemas: ProblemaDoTemplate[] = [];

  if (!nome) {
    problemas.push({
      campo: "nome",
      mensagem: "Dê um nome ao template (só minúsculas, números e sublinhado)."
    });
  }

  const texto = String(corpo ?? "").trim();

  if (!texto) {
    problemas.push({ campo: "corpo", mensagem: "Escreva o texto da mensagem." });
  }

  /*
   * A Meta recusa corpo acima de 1024 caracteres. Cortar seria pior: o texto vai
   * para a revisão dela e para o cliente, e um corte no meio da frase é um
   * template aprovado dizendo meia coisa.
   */
  if (texto.length > 1024) {
    problemas.push({
      campo: "corpo",
      mensagem: `O texto tem ${texto.length} caracteres; o limite da Meta é 1024.`
    });
  }

  const posicoes = posicoesDoCorpo(texto);

  /*
   * As posições têm de ser 1, 2, 3… sem pular. `{{1}}` e `{{3}}` é recusado pela
   * Meta com "invalid parameter", que não diz que o problema é o buraco no meio.
   */
  const esperado = posicoes.map((_, i) => i + 1);
  if (posicoes.join(",") !== esperado.join(",")) {
    problemas.push({
      campo: "corpo",
      mensagem: `As variáveis têm de começar em {{1}} e seguir sem pular. Achei: ${posicoes
        .map(n => `{{${n}}}`)
        .join(", ")}.`
    });
  }

  if (posicoes.length !== variaveis.length) {
    problemas.push({
      campo: "variaveis",
      mensagem: `O texto usa ${posicoes.length} variável(is) e você mapeou ${variaveis.length}.`
    });
  }

  const desconhecidas = variaveis.filter(v => !NOMES_DAS_VARIAVEIS.includes(v));
  if (desconhecidas.length) {
    problemas.push({
      campo: "variaveis",
      mensagem: `Não conheço a variável: ${desconhecidas.join(", ")}.`
    });
  }

  return problemas;
};

/**
 * Os `components` do `POST /{waba}/message_templates`.
 *
 * - **O HEADER vem com `example.header_handle`**, e é ele que torna o template
 *   capaz de carregar o PDF. Sem o exemplo a Meta recusa a criação.
 * - **O BODY leva `example.body_text` quando há `{{n}}`**, e o formato é um array
 *   DENTRO de um array: `[["Maria", "0017"]]`. Um nível só é recusado.
 * - Sem variável nenhuma, o `example` do body **não vai** — mandá-lo vazio é
 *   recusado.
 */
export const componentesDoTemplate = ({
  corpo,
  headerHandle,
  exemplos
}: {
  corpo: string;
  headerHandle: string;
  exemplos: string[];
}): any[] => {
  const body: any = { type: "BODY", text: String(corpo).trim() };

  if (exemplos.length) {
    body.example = { body_text: [exemplos] };
  }

  return [
    {
      type: "HEADER",
      format: "DOCUMENT",
      example: { header_handle: [headerHandle] }
    },
    body
  ];
};

/**
 * Onde o template configurado está, do lado da Meta.
 *
 * Existe porque "o template não existe ou não está aprovado" — a frase que a
 * Meta devolve no `132001` — cobre QUATRO situações que pedem coisas diferentes
 * de quem clicou:
 *
 * | situação        | o que fazer                                              |
 * |-----------------|----------------------------------------------------------|
 * | `em_analise`    | esperar; a Meta ainda está revisando                     |
 * | `reprovado`     | criar outro (a Meta diz por quê em `rejected_reason`)    |
 * | `nao_existe`    | criar                                                    |
 * | `sem_documento` | criar outro: aprovado, mas sem cabeçalho de documento    |
 *
 * Medido em produção em 2026-09-15: a Onteck criou o template às 10:36, tentou
 * enviar seis vezes até as 10:54, e leu "não existe" em todas — quando o que
 * havia era um template PENDING criado por ela mesma vinte minutos antes. E o
 * diálogo não oferecia criar de novo (o que estava certo: já existia) sem dizer
 * por quê. Esta função é o que separa "espere" de "conserte".
 */
export type SituacaoDoTemplate =
  | "aprovado"
  | "em_analise"
  | "reprovado"
  | "nao_existe"
  | "sem_documento"
  | "desconhecido";

export interface StatusDoTemplateNaMeta {
  situacao: SituacaoDoTemplate;
  /** O nome conferido — a tela só mostra o status enquanto o campo bater com ele. */
  nome: string;
  /** O motivo da Meta na reprovação, ou o idioma em que o template existe. */
  detalhe?: string;
}

const temCabecalhoDeDocumento = (template: any): boolean =>
  (template?.components || []).some(
    (c: any) =>
      String(c?.type).toUpperCase() === "HEADER" &&
      String(c?.format).toUpperCase() === "DOCUMENT"
  );

export const situacaoDoTemplateNaMeta = (
  templates: any[],
  nome: string,
  idioma: string,
  // O template da O.S. carrega o PDF e PRECISA de header de documento; o do
  // follow-up pós-venda é texto puro, e aprovado sem documento é "aprovado",
  // não "sem_documento". Padrão true preserva o comportamento da O.S.
  exigeDocumento = true
): StatusDoTemplateNaMeta => {
  const alvo = String(nome ?? "").trim().toLowerCase();
  const candidatos = (templates || []).filter(
    t => String(t?.name ?? "").toLowerCase() === alvo
  );

  if (!alvo || !candidatos.length) return { situacao: "nao_existe", nome };

  /*
   * O mesmo nome pode existir em vários idiomas, cada um com o próprio status.
   * O envio pede o idioma configurado, então é ESSE que decide — e um template
   * que só existe em outro idioma é, para o envio, um que não existe (é
   * literalmente o que o `132001` diz: "does not exist in pt_BR").
   */
  const noIdioma = candidatos.find(
    t => String(t?.language ?? "").toLowerCase() === String(idioma ?? "").toLowerCase()
  );

  if (!noIdioma) {
    return {
      situacao: "nao_existe",
      nome,
      detalhe: `existe só em ${candidatos.map(t => t.language).join(", ")}`
    };
  }

  const status = String(noIdioma.status ?? "").toUpperCase();

  if (status === "APPROVED") {
    return !exigeDocumento || temCabecalhoDeDocumento(noIdioma)
      ? { situacao: "aprovado", nome }
      : { situacao: "sem_documento", nome };
  }

  // IN_APPEAL é a revisão da reprovação — para quem espera, é análise de novo.
  if (status === "PENDING" || status === "IN_APPEAL") {
    return { situacao: "em_analise", nome };
  }

  // REJECTED, DISABLED, PAUSED: nenhum deles sai, e nenhum vai sair sozinho.
  const motivo = noIdioma.rejected_reason;
  return {
    situacao: "reprovado",
    nome,
    detalhe:
      motivo && String(motivo).toUpperCase() !== "NONE"
        ? String(motivo)
        : status.toLowerCase()
  };
};
