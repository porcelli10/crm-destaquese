import Setting from "../../models/Setting";
import { CHAVE_LIGACAO_IA } from "../../helpers/canalDeLigacao";

/** A empresa pode usar o passo "📞 Ligação (IA)"? (Settings `ligacaoIa` = "true"). Mesmo molde do criarOsPeloAgente. */
export const ligacaoIaLigada = async (companyId: number): Promise<boolean> => {
  const setting = await Setting.findOne({ where: { companyId, key: CHAVE_LIGACAO_IA } });
  return !!setting && String(setting.value) === "true";
};
