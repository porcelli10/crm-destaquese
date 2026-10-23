/**
 * O ENVIO de um template de carrossel (media card carousel) da Meta.
 *
 * A criação mora na tela (`frontend/src/helpers/carrosselDeTemplate`); aqui é a
 * outra metade, sem rede e sem banco, para ser testável. Regras da Meta
 * conferidas em 2026-10-23:
 *
 * - o envio tem de mandar **exatamente** os cards com que o template foi
 *   aprovado, cada um com `card_index` de 0 a N-1;
 * - o cabeçalho de **cada** card é obrigatório no envio (imagem ou vídeo, pelo
 *   id da mídia subida à Meta), mesmo que seja a mesma da amostra;
 * - variáveis do texto principal vão num `body` no topo; as do card, num
 *   `body` dentro do card;
 * - botão de resposta rápida leva `payload`; botão de link fixo não leva nada.
 *   (Link com variável no fim não é criado pelo CRM.)
 */
import {
  montarComponentesDoCorpo,
  renderizarCorpo,
  VariaveisManuais
} from "./variaveisDeTemplate";
import { ModeloDeTemplate } from "./corpoDoTemplate";

export interface CardDoModelo {
  /** `IMAGE` | `VIDEO` */
  formato: string;
  texto: string;
  botoes: { tipo: string; texto: string; url?: string }[];
}

const tipoDe = (c: any) => String(c?.type ?? "").toUpperCase();

/** Os cards de um template aprovado, ou `[]` quando ele não é carrossel. */
export const cardsDoModelo = (modelo?: ModeloDeTemplate): CardDoModelo[] => {
  const carrossel = (modelo?.components || []).find(c => tipoDe(c) === "CAROUSEL");
  if (!carrossel) return [];
  return (carrossel.cards || []).map((card: any) => {
    const comps = card?.components || [];
    const achar = (t: string) => comps.find((c: any) => tipoDe(c) === t);
    return {
      formato: String(achar("HEADER")?.format || "IMAGE").toUpperCase(),
      texto: achar("BODY")?.text || "",
      botoes: (achar("BUTTONS")?.buttons || []).map((b: any) => ({
        tipo: String(b?.type || "").toUpperCase(),
        texto: b?.text || "",
        url: b?.url || undefined
      }))
    };
  });
};

export const ehCarrossel = (modelo?: ModeloDeTemplate): boolean =>
  cardsDoModelo(modelo).length > 0;

export interface CardParaEnvio {
  /** id da mídia já subida à Meta (`POST /{phone}/media`) */
  mediaId: string;
  variaveis?: VariaveisManuais;
}

/**
 * Os `components` do envio. `modelo` dá a estrutura (formato e botões de cada
 * card); `cards` traz o que muda a cada envio (a mídia e as variáveis).
 *
 * Lança quando a quantidade não bate ou falta mídia: a Meta recusaria com um
 * erro genérico, e o motivo aqui é o que dá para consertar.
 */
export const montarComponentesDoCarrosselParaEnvio = (
  modelo: ModeloDeTemplate,
  variaveisDoCorpo: VariaveisManuais | undefined,
  cards: CardParaEnvio[]
): any[] => {
  const estrutura = cardsDoModelo(modelo);
  if (!estrutura.length) throw new Error("o template não é um carrossel");
  if ((cards || []).length !== estrutura.length) {
    throw new Error(
      `o carrossel foi aprovado com ${estrutura.length} cards e o envio tem ${
        (cards || []).length
      }`
    );
  }

  const corpo = montarComponentesDoCorpo(variaveisDoCorpo) || [];

  const cardsDoEnvio = estrutura.map((card, i) => {
    const envio = cards[i];
    if (!envio?.mediaId) throw new Error(`falta a mídia do card ${i + 1}`);
    const tipo = card.formato === "VIDEO" ? "video" : "image";
    const components: any[] = [
      { type: "header", parameters: [{ type: tipo, [tipo]: { id: envio.mediaId } }] },
      ...(montarComponentesDoCorpo(envio.variaveis) || [])
    ];
    card.botoes.forEach((b, idx) => {
      if (b.tipo !== "QUICK_REPLY") return;
      components.push({
        type: "button",
        sub_type: "quick_reply",
        index: String(idx),
        // O payload volta no webhook quando o cliente toca. O texto do botão é
        // o que identifica a escolha para quem lê a conversa.
        parameters: [{ type: "payload", payload: b.texto || `card${i + 1}_botao${idx + 1}` }]
      });
    });
    return { card_index: i, components };
  });

  return [...corpo, { type: "carousel", cards: cardsDoEnvio }];
};

// A mesma renderização do template comum: o valor normalizado que foi para a
// Meta é o que fica no histórico.
const preencher = (texto: string, variaveis?: VariaveisManuais): string =>
  renderizarCorpo(texto, variaveis) || String(texto || "");

export interface CardRegistrado {
  formato: string;
  /** só o nome do arquivo em `public/`, como `Message.mediaUrl` */
  arquivo: string | null;
  texto: string;
  botoes: { tipo: string; texto: string; url?: string }[];
}

/**
 * O que fica na conversa: o texto principal no corpo da mensagem (é ele que
 * vira prévia na lista de atendimentos) e os cards em `dataJson`, para a tela
 * desenhá-los. Os textos já vão preenchidos — é o que o cliente leu.
 */
export const registroDoCarrossel = (
  modelo: ModeloDeTemplate,
  corpoDoModelo: string,
  variaveisDoCorpo: VariaveisManuais | undefined,
  cards: { arquivo: string | null; variaveis?: VariaveisManuais }[]
): { body: string; dataJson: string } => {
  const estrutura = cardsDoModelo(modelo);
  const registrados: CardRegistrado[] = estrutura.map((card, i) => ({
    formato: card.formato,
    arquivo: cards[i]?.arquivo || null,
    texto: preencher(card.texto, cards[i]?.variaveis),
    botoes: card.botoes
  }));
  return {
    body: preencher(corpoDoModelo, variaveisDoCorpo),
    dataJson: JSON.stringify({ carrossel: registrados })
  };
};
