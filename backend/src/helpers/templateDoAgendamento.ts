import { VariaveisManuais } from "./variaveisDeTemplate";

/**
 * As regras puras do agendamento por TEMPLATE (2026-11-13).
 *
 * Mensagem agendada costuma sair depois de a janela de 24h ter fechado, e aí
 * só template passa. O agendamento guarda o nome, o idioma e os valores das
 * variáveis do corpo; o envio monta os parâmetros na hora.
 */

export interface TemplateDoAgendamento {
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string | null;
}

const SEM_TEMPLATE: TemplateDoAgendamento = {
  templateName: null,
  templateLanguage: null,
  templateVariables: null
};

/**
 * O que gravar a partir do corpo da requisição. Nome em branco = agendamento de
 * TEXTO, e as três colunas voltam a nulo (é assim que se troca de template para
 * texto na edição). Só as variáveis com chave numérica e valor de texto ficam.
 */
export const templateDoCorpo = (dados: {
  templateName?: unknown;
  templateLanguage?: unknown;
  templateVariables?: unknown;
}): TemplateDoAgendamento => {
  const nome = String(dados.templateName ?? "").trim();
  if (!nome) return SEM_TEMPLATE;

  let variaveis: any = dados.templateVariables;
  if (typeof variaveis === "string") {
    try {
      variaveis = JSON.parse(variaveis);
    } catch (err) {
      variaveis = null;
    }
  }

  const limpas: VariaveisManuais = {};
  if (variaveis && typeof variaveis === "object" && !Array.isArray(variaveis)) {
    Object.keys(variaveis).forEach(chave => {
      const indice = chave.replace(/\D/g, "");
      const valor = variaveis[chave];
      if (indice && (typeof valor === "string" || typeof valor === "number")) {
        limpas[indice] = String(valor);
      }
    });
  }

  return {
    templateName: nome,
    templateLanguage: String(dados.templateLanguage ?? "").trim() || "pt_BR",
    templateVariables: Object.keys(limpas).length ? JSON.stringify(limpas) : null
  };
};

/** Os valores gravados. JSON quebrado vira "sem variáveis", nunca erro. */
export const lerVariaveisDoAgendamento = (
  json?: string | null
): VariaveisManuais => {
  if (!json) return {};
  try {
    const obj = JSON.parse(json);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
  } catch (err) {
    return {};
  }
};

/** Variável que ficou vazia depois de resolver o contato: a Meta recusa (132000). */
export const variavelVazia = (variaveis: VariaveisManuais): string | null => {
  const chave = Object.keys(variaveis).find(c => !String(variaveis[c] ?? "").trim());
  return chave || null;
};
