import GoogleAdsCredential from "../../models/GoogleAdsCredential";
import { mccDaAgencia, soDigitos } from "./googleAdsApi";

/**
 * Com que login o CRM fala com o Google Ads de uma empresa (2026-11-09).
 *
 * Os clientes anunciam em contas que a AGÊNCIA administra pelo MCC. Pedir que
 * cada lojista conecte a própria Conta Google seria inútil (quem mexe na conta
 * é a agência) e frágil (cada token que cai para as conversões daquela loja).
 * Então:
 *
 * 1. a empresa conectou uma Conta Google própria → usa a dela;
 * 2. senão, usa a conexão da EMPRESA DA AGÊNCIA (`GOOGLE_ADS_AGENCIA_EMPRESA_ID`,
 *    padrão 1) — o mesmo botão "Conectar Google Ads", clicado uma vez lá —
 *    sempre passando pelo MCC (`GOOGLE_ADS_MCC_ID`).
 *
 * O refresh token nunca sai daqui para a tela.
 */

export const empresaDaAgencia = (): number =>
  Number(process.env.GOOGLE_ADS_AGENCIA_EMPRESA_ID || 1);

export interface Acesso {
  refreshToken: string;
  /** Vai no `login-customer-id` / `loginAccount`. */
  loginCustomerId: string | null;
  daAgencia: boolean;
}

export const acessoDaEmpresa = async (
  companyId: number,
  credencial?: GoogleAdsCredential | null
): Promise<Acesso | null> => {
  const propria =
    credencial === undefined
      ? await GoogleAdsCredential.findOne({ where: { companyId } })
      : credencial;

  if (propria?.refreshToken) {
    return {
      refreshToken: propria.refreshToken,
      loginCustomerId: soDigitos(propria.loginCustomerId) || null,
      daAgencia: false
    };
  }

  if (companyId === empresaDaAgencia()) return null;

  const agencia = await GoogleAdsCredential.findOne({
    where: { companyId: empresaDaAgencia() }
  });
  if (!agencia?.refreshToken) return null;

  return {
    refreshToken: agencia.refreshToken,
    // A conta do cliente só é alcançável pelo MCC com o login da agência.
    loginCustomerId:
      soDigitos(propria?.loginCustomerId) ||
      mccDaAgencia() ||
      soDigitos(agencia.loginCustomerId) ||
      null,
    daAgencia: true
  };
};
