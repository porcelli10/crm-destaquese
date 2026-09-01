/**
 * Os canais que uma campanha pode usar, e quem cada um alcança.
 *
 * Fica em `helpers/` e não dentro do serviço da campanha porque a fila, o
 * controller e os testes precisam da mesma régua — e porque `queues.ts`
 * importa o sistema inteiro: uma regra escrita lá dentro não teria como ser
 * exercitada sem subir Redis, Sequelize e socket.
 */

/** Lista fechada. Ordem de declaração = ordem sugerida na tela. */
export const CANAIS_DA_CAMPANHA = ["whatsapp", "sms", "email"] as const;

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
  templateLanguage?: string | null;
}

/** O que o contato precisa ter para ser alcançável por aquele canal. */
export const alcancaContato = (
  canal: string,
  contato: { number?: string | null; email?: string | null }
): boolean => {
  if (canal === "email") return Boolean((contato.email || "").trim());

  // whatsapp e sms saem pelo telefone
  return Boolean((contato.number || "").trim());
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
      templateLanguage: bruto.templateLanguage ?? null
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
