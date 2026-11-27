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

export const LIMITE_DO_TEXTO = 800;

export interface ConfigDaPesquisa {
  googleUrl: string | null;
  linkParaTodos: boolean;
  textoPositivo: string;
  textoNegativo: string;
  naoRepetirDias: number;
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
  return {
    googleUrl: normalizarUrlDeAvaliacao(acao?.googleUrl),
    linkParaTodos: acao?.linkParaTodos !== false,
    textoPositivo: texto(acao?.textoPositivo, TEXTO_POSITIVO_PADRAO),
    textoNegativo: texto(acao?.textoNegativo, TEXTO_NEGATIVO_PADRAO),
    naoRepetirDias:
      Number.isInteger(dias) && dias >= 0 && dias <= 365
        ? dias
        : NAO_REPETIR_DIAS_PADRAO
  };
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
 * `comLink` diz se o link do Google vai junto: sempre nas positivas (com link
 * configurado) e, nas negativas, só com `linkParaTodos`. Sem link configurado,
 * a marca `{{link}}` sai do texto em vez de ir crua para o cliente.
 */
export const respostaParaOpcao = (
  valor: number,
  config: ConfigDaPesquisa
): { texto: string; comLink: boolean } => {
  const positiva = ehPositiva(valor);
  const querLink = Boolean(config.googleUrl) && (positiva || config.linkParaTodos);

  let corpo = positiva ? config.textoPositivo : config.textoNegativo;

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
