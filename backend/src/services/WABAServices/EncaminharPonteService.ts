import axios from "axios";
import QueueIntegrations from "../../models/QueueIntegrations";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { comRetentativaDeRede } from "../../helpers/retentativaDeRede";

/**
 * Conexão `somentePonte`: repassa o evento da Meta, CRU, para a integração da
 * conexão — e é só isso que o CRM faz com ele.
 *
 * Existe por causa do SaaS de agentes (FixAI). Ele usa o nosso app da Meta, e
 * um app aceita UMA callback URL, que é a nossa. Até 2026-09-25 a mensagem do
 * SaaS passava pelo caminho normal: virava contato, ticket e mensagem aqui, e
 * aparecia no painel de quem entra na empresa de integração. Cliente do SaaS
 * não é cliente do CRM, e a conversa dele não pode morar aqui.
 *
 * Por que o evento vai CRU, e não no envelope do `DispatchOfficialIntegration`:
 * aquele envelope aponta a mídia para a nossa pasta `public`, o que exigiria
 * baixá-la e guardá-la aqui. Cru, vai só o id da mídia, e o SaaS baixa com o
 * token do próprio cliente.
 *
 * Vai no formato do webhook da Meta (`object` + `entry[].changes[]`), com UMA
 * mudança por chamada: é o formato que o outro lado já sabe ler.
 */
const EncaminharPonteService = async (
  whatsapp: Whatsapp,
  field: string,
  value: any
): Promise<boolean> => {
  const integrationId = (whatsapp as any).integrationId;
  const integration = integrationId
    ? await QueueIntegrations.findByPk(integrationId)
    : null;

  if (
    !integration ||
    (integration.type !== "n8n" && integration.type !== "webhook") ||
    !integration.urlN8N
  ) {
    // Sem destino a mensagem se perde — e mesmo assim NÃO caímos no caminho
    // normal: gravar aqui é justamente o que a ponte existe para impedir.
    logger.warn(
      `Ponte: conexão ${whatsapp.id} sem integração de webhook — evento "${field}" descartado`
    );
    return false;
  }

  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: whatsapp.officialWabaId,
        changes: [{ field, value }]
      }
    ]
  };

  // Retentativa só em falha de rede/5xx. Um reenvio que chegue duas vezes é
  // inofensivo: o SaaS descarta mensagem repetida pelo wamid.
  const ok = await comRetentativaDeRede(
    async () => {
      await axios.post(integration.urlN8N, payload, {
        headers: { "Content-Type": "application/json" },
        timeout: 15000
      });
      return true;
    },
    { descricao: `Ponte: repasse da conexão ${whatsapp.id} (${field})` }
  );

  return !!ok;
};

export default EncaminharPonteService;
