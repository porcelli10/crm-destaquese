import Setting from "../../models/Setting";
import { NOMES_DAS_VARIAVEIS } from "./valoresDaOs";

/**
 * Mensagem automática de pós-venda, N dias depois de a O.S. ser finalizada
 * (2026-11-19).
 *
 * ## Por que é só por TEMPLATE
 *
 * 7 dias depois do fim do serviço a janela de 24h da Meta está SEMPRE fechada
 * — o cliente não escreveu nesse intervalo. Fora da janela, a única mensagem
 * que a Meta entrega é um template aprovado. Não é escolha nossa, é a regra da
 * Cloud API, a mesma do template da O.S. e da régua de cobrança.
 *
 * ## Nasce DESLIGADO, por empresa
 *
 * Template custa conversa iniciada pela empresa e depende de um modelo aprovado
 * na WABA daquela loja. Ligado por padrão, o primeiro deploy cobraria conversa
 * de dezenas de empresas apontando para um template inexistente. Mesma régua do
 * `serviceOrderTemplate` e da cobrança.
 */
export const FOLLOWUP_POSVENDA_KEY = "osFollowupPosVenda";

export const DIAS_PADRAO = 7;

export interface FollowupPosVendaConfig {
  enabled: boolean;
  /** Quantos dias após `closedAt` a mensagem sai. */
  dias: number;
  /** Nome do template aprovado na Meta. */
  name: string;
  languageCode: string;
  /** Variáveis do corpo, na ordem das posições {{1}}, {{2}}… (nomes da O.S.). */
  variables: string[];
}

export const FOLLOWUP_PADRAO: FollowupPosVendaConfig = {
  enabled: false,
  dias: DIAS_PADRAO,
  name: "",
  languageCode: "pt_BR",
  variables: []
};

// Sugestões para a tela nascer preenchida. O corpo cita o serviço concluído de
// propósito: um "tudo certo?" sem referência ao reparo tende a ser classificado
// como MARKETING pela Meta; ancorado na O.S. concluída, passa como UTILITY.
export const NOME_SUGERIDO_FOLLOWUP = "pos_venda_7_dias";
// Posicional {{1}},{{2}},{{3}} como a Meta exige; os nomes abaixo dizem o que
// cada posição vale (resolvido por `valoresDaOs` no envio).
export const CORPO_PADRAO_FOLLOWUP =
  "Olá {{1}}! Faz alguns dias que concluímos o serviço no seu {{2}} " +
  "(O.S. {{3}}). Está tudo certo? Qualquer coisa, estamos à disposição.";
export const VARIAVEIS_PADRAO_FOLLOWUP = ["cliente", "equipamento", "numero"];

const DIAS_MIN = 1;
const DIAS_MAX = 90;

/**
 * Sempre devolve config completa: o que veio do banco por cima do padrão.
 * Mesmas travas do `parseTemplateConfig`: variável desconhecida é descartada
 * (parâmetro vazio faz a Meta recusar a mensagem inteira) e `enabled` só vale
 * com nome de template.
 */
export const parseFollowupConfig = (
  raw?: string | null
): FollowupPosVendaConfig => {
  let stored: any = {};
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      stored = parsed;
    }
  } catch {
    stored = {};
  }

  const name = typeof stored.name === "string" ? stored.name.trim() : "";

  const languageCode =
    typeof stored.languageCode === "string" && stored.languageCode.trim()
      ? stored.languageCode.trim()
      : FOLLOWUP_PADRAO.languageCode;

  const diasBruto = Number(stored.dias);
  const dias =
    Number.isFinite(diasBruto) && diasBruto >= DIAS_MIN && diasBruto <= DIAS_MAX
      ? Math.floor(diasBruto)
      : DIAS_PADRAO;

  const variables = Array.isArray(stored.variables)
    ? stored.variables
        .map((v: unknown) => String(v ?? "").trim())
        .filter((v: string) => NOMES_DAS_VARIAVEIS.includes(v))
    : [];

  return {
    enabled: stored.enabled === true && !!name,
    dias,
    name,
    languageCode,
    variables
  };
};

export const ShowFollowupPosVendaService = async (
  companyId: number
): Promise<FollowupPosVendaConfig> => {
  const setting = await Setting.findOne({
    where: { companyId, key: FOLLOWUP_POSVENDA_KEY }
  });
  return parseFollowupConfig(setting?.value);
};

export const UpdateFollowupPosVendaService = async (
  companyId: number,
  input: any
): Promise<FollowupPosVendaConfig> => {
  // Guarda a config já normalizada — nunca o que o cliente mandou cru.
  const config = parseFollowupConfig(JSON.stringify(input || {}));
  const value = JSON.stringify(config);

  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: FOLLOWUP_POSVENDA_KEY },
    defaults: { companyId, key: FOLLOWUP_POSVENDA_KEY, value } as any
  });
  await setting.update({ value });

  return config;
};
