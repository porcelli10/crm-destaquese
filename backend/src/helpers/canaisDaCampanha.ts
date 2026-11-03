/**
 * Os canais que uma campanha pode usar, e quem cada um alcança.
 *
 * Fica em `helpers/` e não dentro do serviço da campanha porque a fila, o
 * controller e os testes precisam da mesma régua — e porque `queues.ts`
 * importa o sistema inteiro: uma regra escrita lá dentro não teria como ser
 * exercitada sem subir Redis, Sequelize e socket.
 */

import {
  conferirVariaveis,
  MapaDeVariaveis
} from "./variaveisDaCampanha";

/** Lista fechada. Ordem de declaração = ordem sugerida na tela. */
export const CANAIS_DA_CAMPANHA = ["whatsapp", "sms", "email"] as const;

/**
 * O mapa de variáveis, que no banco é TEXTO e na tela é objeto.
 *
 * JSON quebrado vira mapa VAZIO em vez de derrubar a gravação: um campo
 * corrompido não pode impedir alguém de corrigir a campanha pela tela.
 */
export const lerMapaDeVariaveis = (bruto: any): MapaDeVariaveis => {
  if (!bruto) return {};
  if (typeof bruto === "object") return bruto as MapaDeVariaveis;

  try {
    const lido = JSON.parse(String(bruto));
    return lido && typeof lido === "object" ? lido : {};
  } catch {
    return {};
  }
};

/**
 * Guarda sempre TEXTO.
 *
 * A tela manda objeto e a API externa pode mandar a string pronta; sem
 * normalizar, o mesmo campo chegaria ao motor nos dois formatos e ele só sabe
 * ler um. Mapa vazio vira `null` — uma string `"{}"` no banco pareceria
 * configuração e não é.
 */
export const serializarVariaveis = (bruto: any): string | null => {
  const mapa = lerMapaDeVariaveis(bruto);
  return Object.keys(mapa).length ? JSON.stringify(mapa) : null;
};

export type CanalDaCampanha = typeof CANAIS_DA_CAMPANHA[number];

/** Teto de atraso: 30 dias. Acima disso é engano de digitação, não intenção. */
export const ATRASO_MAXIMO_EM_MINUTOS = 60 * 24 * 30;

export const ehCanalDaCampanha = (c: any): c is CanalDaCampanha =>
  CANAIS_DA_CAMPANHA.includes(String(c).toLowerCase() as CanalDaCampanha);

export interface CanalEscolhido {
  channel: CanalDaCampanha;
  position: number;
  delayMinutes: number;
  message?: string | null;
  subject?: string | null;
  templateName?: string | null;
  /**
   * As variáveis do template, em JSON (ver `helpers/variaveisDaCampanha`).
   *
   * Guardado como TEXTO porque é lido inteiro e nunca consultado por
   * dentro — o mesmo formato de `KanbanAutomations.actions`.
   */
  templateVariables?: string | null;
  templateLanguage?: string | null;
  /**
   * A mídia do cabeçalho do template, da biblioteca de mídia. Só o WhatsApp;
   * nos outros canais é sempre nula.
   */
  headerMediaId?: number | null;
  /**
   * Os cards de um template de carrossel, em JSON (ver `lerCardsDoCarrossel`).
   * Só o WhatsApp; nulo quando o template não é carrossel.
   */
  carouselCards?: string | null;
}

/** Um card do carrossel numa campanha: a mídia (nula = a da criação) e as variáveis. */
export interface CardDaCampanha {
  mediaAssetId: number | null;
  variaveis: MapaDeVariaveis;
}

/** Teto da Meta para cards num carrossel. */
const MAX_CARDS = 10;

/**
 * Os cards gravados, já limpos. `null` = não é carrossel. Aceita o array (a
 * tela) e o texto (o banco), como `lerMapaDeVariaveis`.
 */
export const lerCardsDoCarrossel = (bruto: any): CardDaCampanha[] | null => {
  if (bruto === null || bruto === undefined || bruto === "") return null;
  let lido = bruto;
  if (typeof bruto === "string") {
    try {
      lido = JSON.parse(bruto);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(lido) || !lido.length) return null;
  return lido.slice(0, MAX_CARDS).map((c: any) => ({
    mediaAssetId: idDeMidia(c?.mediaAssetId),
    variaveis: lerMapaDeVariaveis(c?.variaveis)
  }));
};

/** O que o contato precisa ter para ser alcançável por aquele canal. */
export const alcancaContato = (
  canal: string,
  contato: { number?: string | null; email?: string | null }
): boolean => {
  if (canal === "email") return Boolean((contato.email || "").trim());

  // whatsapp e sms saem pelo telefone
  return Boolean((contato.number || "").trim());
};

/** Inteiro positivo ou nada: o id vem do corpo da requisição. */
const idDeMidia = (valor: any): number | null => {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Normaliza o que a tela mandou.
 *
 * Três coisas acontecem aqui, e nenhuma é enfeite:
 *
 * 1. **Canal desconhecido é descartado**, nunca repassado. Tudo abaixo entra
 *    em `where` e em roteamento de fila; é a mesma régua dos status e das
 *    plataformas dos Relatórios.
 * 2. **Canal repetido fica só uma vez.** O índice único recusaria o segundo,
 *    mas com erro de banco no meio da gravação — e o que a pessoa quis dizer
 *    é claro.
 * 3. **A ordem é a do atraso**, e o `position` é recalculado a partir dela.
 *    Guardar uma ordem que contradiz o horário produziria uma tela em que o
 *    segundo item sai antes do primeiro.
 */
export const normalizarCanais = (entrada: any): CanalEscolhido[] => {
  if (!Array.isArray(entrada)) return [];

  const vistos = new Set<string>();
  const limpos: CanalEscolhido[] = [];

  for (const item of entrada) {
    const bruto = typeof item === "string" ? { channel: item } : item || {};
    const canal = String(bruto.channel || "").toLowerCase();

    if (!ehCanalDaCampanha(canal) || vistos.has(canal)) continue;
    vistos.add(canal);

    const atraso = Number(bruto.delayMinutes);

    limpos.push({
      channel: canal as CanalDaCampanha,
      position: 0,
      delayMinutes:
        Number.isFinite(atraso) && atraso > 0
          ? Math.min(Math.floor(atraso), ATRASO_MAXIMO_EM_MINUTOS)
          : 0,
      message: bruto.message ?? null,
      subject: bruto.subject ?? null,
      templateName: bruto.templateName ?? null,
      templateLanguage: bruto.templateLanguage ?? null,
      // A tela manda objeto; a API externa pode mandar a string já pronta.
      // Guardar sempre TEXTO evita que o mesmo campo chegue nos dois
      // formatos ao motor, que só sabe ler um.
      templateVariables: serializarVariaveis(bruto.templateVariables),
      headerMediaId:
        canal === "whatsapp" ? idDeMidia(bruto.headerMediaId) : null,
      carouselCards: (() => {
        const cards = canal === "whatsapp" ? lerCardsDoCarrossel(bruto.carouselCards) : null;
        return cards ? JSON.stringify(cards) : null;
      })()
    });
  }

  return limpos
    .sort((a, b) => a.delayMinutes - b.delayMinutes)
    .map((c, i) => ({ ...c, position: i }));
};

/**
 * O que impede este canal de sair, dito em português.
 *
 * Devolve `null` quando está pronto. A conferência é sobre o que a MENSAGEM
 * precisa — não sobre a conta, que é outra pergunta e vive em
 * `podeEnviarSms` / `camposFaltando` do e-mail.
 */
export const oQueFaltaNoCanal = (
  canal: CanalEscolhido,
  opcoes: { permitirTextoNoWhatsapp?: boolean } = {}
): string | null => {
  if (canal.channel === "email") {
    if (!(canal.subject || "").trim()) return "O e-mail precisa de um assunto.";
    if (!(canal.message || "").trim()) return "O e-mail precisa de um texto.";
    return null;
  }

  if (canal.channel === "sms") {
    if (!(canal.message || "").trim()) return "O SMS precisa de um texto.";
    return null;
  }

  /*
   * WhatsApp: fora da janela de 24h só sai template aprovado, e uma campanha
   * de marketing é por definição a loja falando primeiro. Aceitar texto livre
   * ali deixaria montar uma campanha que a Meta recusa contato a contato, com
   * o erro aparecendo só no disparo.
   *
   * Na CADÊNCIA da coluna do Kanban é diferente, e por isso existe a opção: o
   * card costuma estar no meio de uma conversa, e a primeira etapa quase
   * sempre pega a janela aberta — onde texto livre sai de graça e o template
   * abre uma conversa cobrada. Quem escolhe é quem monta a automação; o que o
   * codigo garante é que exista UM dos dois.
   *
   * A ressalva que vale dizer na tela: quanto maior o atraso da etapa, maior a
   * chance de a janela ter fechado quando ela finalmente disparar.
   */
  /*
   * As variáveis do template são conferidas AQUI, junto do resto, para o
   * erro sair na mesma resposta: a pessoa que esqueceu o texto de reserva
   * também pode ter esquecido o template, e dois `salvar` para achar dois
   * problemas é o que esta função existe para evitar.
   */
  const errosDeVariavel = conferirVariaveis(
    lerMapaDeVariaveis(canal.templateVariables)
  );
  if (errosDeVariavel.length) return errosDeVariavel.join(" ");

  // As variáveis de cada card do carrossel passam pela mesma régua, com o
  // card no começo da frase para dizer QUAL.
  const errosDosCards = (lerCardsDoCarrossel(canal.carouselCards) || []).flatMap((card, i) =>
    conferirVariaveis(card.variaveis).map(e => `Card ${i + 1}: ${e}`)
  );
  if (errosDosCards.length) return errosDosCards.join(" ");

  const temTemplate = Boolean((canal.templateName || "").trim());
  const temTexto = Boolean((canal.message || "").trim());

  if (opcoes.permitirTextoNoWhatsapp) {
    return temTemplate || temTexto
      ? null
      : "O WhatsApp precisa de um template aprovado ou de um texto.";
  }

  if (!temTemplate) {
    return "O WhatsApp precisa de um template aprovado na Meta.";
  }

  return null;
};

/** Quanto tempo (ms) depois do início da campanha este canal dispara. */
export const atrasoEmMs = (canal: { delayMinutes?: number | null }): number =>
  Math.max(0, Number(canal.delayMinutes) || 0) * 60 * 1000;

/**
 * Pode agendar o disparo? Devolve o motivo em português, ou null.
 *
 * Existe por causa da campanha 14 (Lidia - CB iPhones, 03/11/2026): ela foi
 * gravada com data agendada, ZERO canais e sem conexão. Os 47 envios foram
 * criados e cada disparo caiu no caminho do Baileys, que não existe nesta
 * operação: "Cannot read properties of null (reading 'id')" contato a contato,
 * nada enviado, e a campanha parada em EM_ANDAMENTO sem dizer por quê.
 *
 * - `canais === undefined` (a tela não mandou o campo) não é conferido: a
 *   edição parcial não mexe nos canais gravados.
 * - Rascunho (sem data) pode ficar sem canal: ainda não dispara nada.
 */
export const motivoParaNaoDisparar = (params: {
  canais: CanalEscolhido[] | undefined;
  vaiDisparar: boolean;
  whatsappId: any;
}): string | null => {
  const { canais, vaiDisparar, whatsappId } = params;
  if (!vaiDisparar || canais === undefined) return null;

  if (!canais.length) {
    return "Marque ao menos um canal (WhatsApp, SMS ou e-mail) e preencha-o antes de agendar o disparo.";
  }

  if (canais.some(c => c.channel === "whatsapp") && !whatsappId) {
    return "Escolha a conexão de WhatsApp por onde a campanha vai sair.";
  }

  return null;
};
