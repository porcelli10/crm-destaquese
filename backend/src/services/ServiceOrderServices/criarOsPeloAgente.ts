import Setting from "../../models/Setting";

/**
 * Liga/desliga, POR EMPRESA, a abertura de O.S. nativa pelo AGENTE (rota externa
 * POST /api/os/crm). Espelha o `abrirOs` do GestãoClick: criar O.S. deixa um
 * registro visível para o time, então nasce DESLIGADO e o admin liga de
 * propósito (hoje por SQL/Setting; sem UI ainda).
 *
 * `Settings` é a mesma tabela chave/valor por empresa usada pela fonte de
 * consulta de O.S. (ver `fonteDaConsultaDeOs`).
 */
export const CHAVE_CRIAR_OS_AGENTE = "criarOsPeloAgente";

export const criarOsPeloAgenteLigado = async (
  companyId: number
): Promise<boolean> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_CRIAR_OS_AGENTE }
  });
  return !!setting && String(setting.value) === "true";
};
