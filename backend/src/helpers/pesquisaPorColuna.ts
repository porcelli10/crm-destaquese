/**
 * Regras puras da pesquisa de satisfação disparada pela COLUNA do Kanban
 * (2026-11-27): template com os botões "Excelente", "Boa" e "Pode melhorar",
 * antes do pedido de avaliação no Google.
 *
 * Quem envia é `EnviarPesquisaPorColunaService`; quem lê a resposta é o mesmo
 * `ResponderPesquisaDeSatisfacaoService` da pesquisa ao finalizar.
 *
 * ## O link vai para TODOS que respondem, por padrão
 *
 * O Google proíbe pedir avaliação só de quem está satisfeito ("review
 * gating"): mandar o link apenas para "Excelente" e "Boa" é exatamente o que a
 * política descreve, e o risco é avaliação removida e penalidade no perfil da
 * loja. Por isso `linkParaTodos` nasce LIGADO — "Pode melhorar" também recebe
 * o link, depois do pedido de desculpas e com o atendimento indo para o
 * Suporte. Desligar é escolha de quem configura, e a tela diz o que implica.
 *
 * ## Quem recebe o link: `linkPara` (2026-12-02)
 *
 * Três escolhas, do recomendado ao mais restrito: `todos` (o padrão),
 * `positivas` (Excelente e Boa; era o `linkParaTodos: false`) e `excelente`
 * (pedido da Infolan: só a nota máxima recebe o link, e "Boa" vai para o
 * Suporte com um texto próprio, como o "Pode melhorar"). As duas últimas são
 * o "review gating" acima, e a tela escreve o risco em vermelho.
 *
 * ## Enviar dias depois: `atrasoDias` + `horarioEnvio` (2026-12-02)
 *
 * A pesquisa que sai no instante em que o card entra em "Fechado" pergunta
 * antes de o cliente testar o aparelho (Infolan e Rei do Celular pediram "no
 * dia seguinte à retirada"). Com `atrasoDias` ≥ 1 a ação só AGENDA: o envio
 * sai N dias depois, no horário escolhido, e domingo passa para segunda.
 */
import { semAcento } from "./buscaSemAcento";
import { normalizarUrlDeAvaliacao } from "./avaliacaoDoGoogle";

export const ORIGEM_COLUNA = "coluna";
export const ESCALA_3 = "3";

/**
 * Quanto tempo o toque no botão vale. O template sai com a janela fechada (é
 * por isso que é template), e o cliente toca quando abre o WhatsApp — às vezes
 * no dia seguinte. Uma mensagem que NÃO é resposta encerra a pesquisa antes.
 */
export const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;

/** A mesma pessoa não recebe outra pesquisa da coluna antes disto. */
export const NAO_REPETIR_DIAS_PADRAO = 30;

/**
 * Depois de uma pesquisa da coluna, a pesquisa ao FINALIZAR fica bloqueada
 * para o mesmo contato por estes dias — ninguém recebe duas pesquisas.
 */
export const BLOQUEIO_DA_PESQUISA_AO_FINALIZAR_DIAS = 7;

/** Do melhor para o pior: é a ordem dos botões no celular. */
export const OPCOES: { valor: 1 | 2 | 3; rotulo: string }[] = [
  { valor: 3, rotulo: "Excelente" },
  { valor: 2, rotulo: "Boa" },
  { valor: 1, rotulo: "Pode melhorar" }
];

export const rotuloDaOpcao = (valor: number): string =>
  OPCOES.find(o => o.valor === valor)?.rotulo || String(valor);

/** Excelente e Boa. "Pode melhorar" é o que vai para o Suporte. */
export const ehPositiva = (valor: number): boolean => valor >= 2;

export const TEXTO_POSITIVO_PADRAO =
  "Que bom saber disso, muito obrigado! 😊\n" +
  "Se puder, deixe sua avaliação no Google. Leva 1 minuto e ajuda outras pessoas a nos encontrarem:\n" +
  "{{link}}";

export const TEXTO_NEGATIVO_PADRAO =
  "Poxa, sentimos muito por isso. 😕 Pode nos contar o que aconteceu? Já avisamos a equipe e vamos resolver.";

/** O que o "Pode melhorar" ganha no fim, com `linkParaTodos`. */
export const SUFIXO_DO_LINK_NEGATIVO =
  "\n\nQuando resolvermos, sua opinião no Google também nos ajuda muito:\n{{link}}";

/** O "Boa" quando só "Excelente" recebe o link: vai para o Suporte, sem link. */
export const TEXTO_BOA_PADRAO =
  "Obrigado pelo retorno! 😊 O que faltou para a sua experiência ser excelente? Já avisamos a equipe e vamos falar com você.";

export const LIMITE_DO_TEXTO = 800;

/** Quem recebe o link do Google. Ver o cabeçalho. */
export type LinkPara = "todos" | "positivas" | "excelente";
export const LINK_PARA: LinkPara[] = ["todos", "positivas", "excelente"];

export const ATRASO_MAXIMO_DIAS = 30;
export const HORARIO_ENVIO_PADRAO = "10:00";
const HORARIO_VALIDO = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface ConfigDaPesquisa {
  googleUrl: string | null;
  linkPara: LinkPara;
  /** `linkPara === "todos"` — mantido para quem ainda lê o campo antigo. */
  linkParaTodos: boolean;
  textoPositivo: string;
  textoNegativo: string;
  textoBoa: string;
  naoRepetirDias: number;
  /** 0 = na hora; N = agenda para N dias depois, em `horarioEnvio`. */
  atrasoDias: number;
  /** "HH:MM", horário de Brasília. */
  horarioEnvio: string;
}

const texto = (valor: unknown, padrao: string): string => {
  const t = String(valor ?? "").trim();
  if (!t || t.length > LIMITE_DO_TEXTO) return padrao;
  return t;
};

/**
 * A ação da automação, normalizada. `linkParaTodos` só desliga com `false`
 * dito com todas as letras: ausente (ação salva antes do campo) é ligado.
 */
export const configDaAcao = (acao: any): ConfigDaPesquisa => {
  const dias = Number(acao?.naoRepetirDias);
  const atraso = Number(acao?.atrasoDias ?? 0);
  const horario = String(acao?.horarioEnvio ?? "").trim();
  // `linkPara` vence; sem ele, o campo antigo (false = só as positivas).
  const linkPara: LinkPara = LINK_PARA.includes(acao?.linkPara)
    ? acao.linkPara
    : acao?.linkParaTodos === false
      ? "positivas"
      : "todos";
  return {
    googleUrl: normalizarUrlDeAvaliacao(acao?.googleUrl),
    linkPara,
    linkParaTodos: linkPara === "todos",
    textoPositivo: texto(acao?.textoPositivo, TEXTO_POSITIVO_PADRAO),
    textoNegativo: texto(acao?.textoNegativo, TEXTO_NEGATIVO_PADRAO),
    textoBoa: texto(acao?.textoBoa, TEXTO_BOA_PADRAO),
    naoRepetirDias:
      Number.isInteger(dias) && dias >= 0 && dias <= 365
        ? dias
        : NAO_REPETIR_DIAS_PADRAO,
    atrasoDias:
      Number.isInteger(atraso) && atraso >= 0 && atraso <= ATRASO_MAXIMO_DIAS
        ? atraso
        : 0,
    horarioEnvio: HORARIO_VALIDO.test(horario) ? horario : HORARIO_ENVIO_PADRAO
  };
};

/**
 * A resposta vai para o Suporte? "Pode melhorar" sempre; "Boa" quando só
 * "Excelente" recebe o link — é o "9 ou menos, me encaminha" da Infolan.
 */
export const vaiParaSuporte = (valor: number, config: ConfigDaPesquisa): boolean =>
  valor <= 1 || (valor === 2 && config.linkPara === "excelente");

const HORA_MS = 60 * 60 * 1000;
/** Brasília sem horário de verão desde 2019: UTC−3 o ano inteiro. */
const FUSO_BRASILIA_HORAS = 3;

/**
 * Quando a pesquisa agendada sai, em ms, ou `null` para "agora".
 *
 * O dia é contado no calendário de Brasília (o card que fecha às 23h50 de
 * segunda, com 1 dia, sai terça no horário), e domingo passa para segunda:
 * pesquisa de loja no domingo de manhã é a que o cliente ignora.
 */
export const momentoDoEnvio = (
  agoraMs: number,
  config: Pick<ConfigDaPesquisa, "atrasoDias" | "horarioEnvio">
): number | null => {
  if (!config.atrasoDias || config.atrasoDias < 1) return null;
  const local = new Date(agoraMs - FUSO_BRASILIA_HORAS * HORA_MS);
  const [hh, mm] = config.horarioEnvio.split(":").map(Number);
  let dia = local.getUTCDate() + config.atrasoDias;
  const ehDomingo = (d: number) =>
    new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), d)).getUTCDay() === 0;
  if (ehDomingo(dia)) dia += 1;
  return Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    dia,
    hh + FUSO_BRASILIA_HORAS,
    mm
  );
};

/** "03/12 às 10:00", para a gaveta de execuções e o log. */
export const rotuloDoMomento = (ms: number): string => {
  const local = new Date(ms - FUSO_BRASILIA_HORAS * HORA_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(local.getUTCDate())}/${p(local.getUTCMonth() + 1)} às ${p(
    local.getUTCHours()
  )}:${p(local.getUTCMinutes())}`;
};

/** A fotografia gravada na linha, de volta. JSON ruim vira a config padrão. */
export const lerConfigGravada = (valor?: string | null): ConfigDaPesquisa => {
  try {
    return configDaAcao(valor ? JSON.parse(valor) : {});
  } catch {
    return configDaAcao({});
  }
};

/** O id do botão, quando o template é enviado com payload. */
export const idDaOpcao = (valor: number): string => `pesquisa_coluna_${valor}`;

/**
 * Qual botão o cliente tocou, ou `null` quando a mensagem não é resposta.
 *
 * O botão de resposta rápida do template volta com o TEXTO do botão (e o
 * payload, que sem parâmetro no envio é o próprio texto). O texto digitado só
 * vale quando é SÓ a opção ("boa", "Excelente!"): "boa tarde" não é resposta,
 * e errar para esse lado engoliria a mensagem do cliente.
 */
export const lerOpcao = (
  corpo?: string | null,
  payload?: string | null
): 1 | 2 | 3 | null => {
  const id = /^pesquisa_coluna_([1-3])$/.exec(String(payload || ""));
  if (id) return Number(id[1]) as 1 | 2 | 3;

  for (const bruto of [payload, corpo]) {
    const t = semAcento(String(bruto || ""))
      .replace(/[\p{Extended_Pictographic}️]/gu, "")
      .replace(/[.!,;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (t === "excelente") return 3;
    if (t === "boa" || t === "bom") return 2;
    if (t === "pode melhorar") return 1;
  }
  return null;
};

/**
 * O texto que o cliente recebe depois de tocar no botão.
 *
 * `comLink` diz se o link do Google vai junto, conforme `linkPara`: `todos`
 * manda para as três; `positivas`, para Excelente e Boa; `excelente`, só para
 * Excelente — e aí "Boa" leva o `textoBoa`. Sem link configurado, a marca
 * `{{link}}` sai do texto em vez de ir crua para o cliente.
 */
export const respostaParaOpcao = (
  valor: number,
  config: ConfigDaPesquisa
): { texto: string; comLink: boolean } => {
  const boaSemLink = valor === 2 && config.linkPara === "excelente";
  const positiva = ehPositiva(valor) && !boaSemLink;
  const querLink =
    Boolean(config.googleUrl) && (positiva || config.linkPara === "todos");

  let corpo = positiva
    ? config.textoPositivo
    : boaSemLink
      ? config.textoBoa
      : config.textoNegativo;

  if (querLink) {
    if (!corpo.includes("{{link}}")) {
      corpo += positiva ? "\n{{link}}" : SUFIXO_DO_LINK_NEGATIVO;
    }
    corpo = corpo.split("{{link}}").join(config.googleUrl as string);
  } else {
    corpo = corpo
      .split("{{link}}")
      .join("")
      .split("\n")
      .map(l => l.trimEnd())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  return { texto: corpo, comLink: querLink };
};

/** Nome da loja que vai DENTRO do template (sem variável, por decisão). */
export const nomeDaLojaValido = (valor: unknown): string | null => {
  const t = String(valor ?? "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 60) return null;
  return t;
};

/** Texto 2 — a pesquisa primeiro. Botões: Excelente, Boa, Pode melhorar. */
export const corpoDaPesquisa = (loja: string): string =>
  `Olá! Aqui é da ${loja} 😊\n` +
  "Seu aparelho foi entregue e queremos saber: como foi a sua experiência com a gente?\n" +
  "É só tocar em uma das opções abaixo.";

/** Texto 1 — o pedido direto. Botão: Já avaliei. */
export const corpoDoPedido = (loja: string, link: string): string =>
  `Olá! Aqui é da ${loja} 😊\n` +
  "Obrigado por confiar o seu aparelho à gente. Sua avaliação no Google leva 1 minuto e ajuda outras pessoas a nos encontrarem:\n" +
  `${link}\n` +
  "Se algo não ficou como você esperava, é só responder esta mensagem que a gente resolve.";

export const NOME_SUGERIDO_PESQUISA = "pesquisa_entrega";
export const NOME_SUGERIDO_PEDIDO = "pedido_avaliacao_google";
