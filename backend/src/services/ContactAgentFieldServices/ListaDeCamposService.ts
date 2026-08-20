import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { lerListaDeCampos } from "./fichaDoAgente";

/**
 * A lista de campos da ficha, por empresa (`Settings.agentFieldList`, um JSON).
 *
 * Em `Settings` e não numa tabela: é uma lista de meia dúzia de nomes que muda
 * uma vez por cliente, e a coluna `value` é TEXT — cabe, como já cabe o
 * `serviceOrderNotifications`. Uma tabela só para isso traria CRUD, tela e
 * migration para guardar seis strings.
 *
 * **Não guarde segredo aqui**: `GET /settings` devolve tudo para qualquer
 * usuário logado. Nomes de campo são públicos dentro da empresa; o token do
 * agente não é, e por isso não mora aqui.
 */
const ListaDeCamposService = async (companyId: number): Promise<string[]> => {
  const setting = await ListSettingsServiceOne({
    companyId,
    key: "agentFieldList"
  });
  return lerListaDeCampos(setting?.value);
};

export default ListaDeCamposService;
