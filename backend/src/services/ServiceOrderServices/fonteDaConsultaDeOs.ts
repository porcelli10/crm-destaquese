import Setting from "../../models/Setting";
import MaposIntegration from "../../models/MaposIntegration";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";

/**
 * Onde o agente de IA procura a O.S. quando o cliente pergunta "como está a
 * O.S. 12?".
 *
 * | valor | o que consulta |
 * |---|---|
 * | `crm` | as O.S. criadas no CRM (`ServiceOrders`) |
 * | `inforos` | o InforOS/MapOS da loja (`MaposServices`) |
 * | `gestaoclick` | o GestãoClick da loja (`GestaoClickServices`) |
 *
 * É por EMPRESA, em `Settings.consultaDeOsPeloAgente`, escolhido pelo admin
 * na tela de O.S. (botão "Consulta pelo agente"). Pergunta do Fabio em
 * 2026-09-18: "onde altero qual sistema de busca de O.S. o cliente vai usar?"
 * — até aqui, em lugar nenhum: a escolha era qual rota o agente chamava.
 */
export const FONTES_DE_CONSULTA = ["crm", "inforos", "gestaoclick"] as const;
export type FonteDeConsulta = (typeof FONTES_DE_CONSULTA)[number];

export const CHAVE_DA_FONTE = "consultaDeOsPeloAgente";

export const ehFonteValida = (valor: unknown): valor is FonteDeConsulta =>
  FONTES_DE_CONSULTA.includes(String(valor) as FonteDeConsulta);

/**
 * O padrão quando ninguém escolheu: InforOS se a empresa tem a integração
 * ATIVA, CRM caso contrário.
 *
 * É o que deixa a RaphaTech como está sem ninguém tocar em nada: ela é a
 * única com InforOS conectado, e para as outras 30 empresas a única fonte
 * que existe são as O.S. desta tela. Um padrão fixo em `crm` faria a
 * RaphaTech responder "sem O.S." no dia em que o agente migrasse para
 * `/api/os`; fixo em `inforos` faria todas as outras responderem "a loja não
 * conectou o InforOS".
 */
export const fontePadrao = async (
  companyId: number
): Promise<FonteDeConsulta> => {
  const integracao = await MaposIntegration.findOne({
    where: { companyId, active: true },
    attributes: ["id"]
  });
  if (integracao) return "inforos";
  // GestãoClick conectado e ativo também vira o padrão, pelo mesmo motivo.
  const gestaoClick = await GestaoClickIntegration.findOne({
    where: { companyId, active: true },
    attributes: ["id"]
  });
  return gestaoClick ? "gestaoclick" : "crm";
};

export interface FonteResolvida {
  /** O que vale. */
  fonte: FonteDeConsulta;
  /** O que o admin gravou, ou nulo se está no padrão. */
  escolhida: FonteDeConsulta | null;
  /** O padrão desta empresa hoje (muda se a integração for ligada/desligada). */
  padrao: FonteDeConsulta;
}

export const fonteDaConsultaDeOs = async (
  companyId: number
): Promise<FonteResolvida> => {
  const [setting, padrao] = await Promise.all([
    Setting.findOne({ where: { companyId, key: CHAVE_DA_FONTE } }),
    fontePadrao(companyId)
  ]);
  const escolhida = setting && ehFonteValida(setting.value) ? setting.value : null;
  return { fonte: escolhida ?? padrao, escolhida, padrao };
};
