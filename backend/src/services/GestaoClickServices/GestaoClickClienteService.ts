import Contact from "../../models/Contact";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { chamarGestaoClick } from "./gestaoClickClient";
import {
  celularParaCadastro,
  ehDoCliente,
  grafiasDoTelefone
} from "../../helpers/gestaoClick";
import { ehNomeDeVerdade } from "../../helpers/variaveisDaCampanha";
import { ehEmailValido } from "../../helpers/numeroBrasileiro";
import { logger } from "../../utils/logger";

export const integracaoAtiva = async (
  companyId: number
): Promise<GestaoClickIntegration | null> =>
  GestaoClickIntegration.findOne({ where: { companyId, active: true } });

/**
 * Os ids dos clientes do GestãoClick donos deste telefone.
 *
 * Primeiro o vínculo já gravado no contato do CRM (uma ida a menos à API, que
 * tem limite de requisições). Sem ele, procura lá pelas grafias do telefone,
 * uma de cada vez e parando na primeira que achar — e grava o vínculo.
 */
export const clientesDoTelefone = async (
  integracao: GestaoClickIntegration,
  companyId: number,
  telefone: string
): Promise<string[]> => {
  const contato = await FindContactByNumber(telefone, companyId).catch(
    () => null
  );
  if (contato?.gestaoClickClienteId) return [contato.gestaoClickClienteId];

  for (const grafia of grafiasDoTelefone(telefone)) {
    // eslint-disable-next-line no-await-in-loop
    const r = await chamarGestaoClick(integracao, "get", "clientes", {
      params: { telefone: grafia, limite: 20 }
    });
    const ids: string[] = (r?.data || [])
      .filter((c: any) => ehDoCliente(c, telefone))
      .map((c: any) => String(c.id));

    if (ids.length) {
      if (contato) {
        // eslint-disable-next-line no-await-in-loop
        await contato
          .update({ gestaoClickClienteId: ids[0] })
          .catch(() => undefined);
      }
      return ids;
    }
  }

  return [];
};

const emAndamento = new Set<number>();

/**
 * Cadastra o contato como cliente no GestãoClick, se a loja pediu
 * (`cadastrarLeads`) e se ele ainda não está lá.
 *
 * - **Só com nome de verdade.** O GestãoClick exige nome, e "552198843..." no
 *   lugar dele polui o cadastro da loja. Contato que chega sem nome é
 *   cadastrado quando o agente descobre o nome (`SetContactNameFromAgent`).
 * - **Procura antes de criar**, pelas grafias do telefone: o cliente antigo da
 *   loja escrevendo pela primeira vez no WhatsApp não vira um segundo cadastro.
 * - **Só telefone brasileiro completo.** IGSID do Instagram, Telegram e grupo
 *   ficam de fora.
 * - **NUNCA lança**: roda depois de a mensagem já estar gravada.
 */
export const cadastrarLeadNoGestaoClick = async (
  contactId: number,
  companyId: number
): Promise<void> => {
  if (!contactId || emAndamento.has(contactId)) return;
  emAndamento.add(contactId);

  try {
    const integracao = await integracaoAtiva(companyId);
    if (!integracao || !integracao.cadastrarLeads) return;

    const contato = await Contact.findOne({
      where: { id: contactId, companyId }
    });
    if (!contato || contato.isGroup || contato.gestaoClickClienteId) return;

    const celular = celularParaCadastro(contato.number);
    if (!celular) return;
    if (!ehNomeDeVerdade(contato.name)) return;

    const existentes = await clientesDoTelefone(
      integracao,
      companyId,
      contato.number
    );
    if (existentes.length) {
      await contato.update({ gestaoClickClienteId: existentes[0] });
      logger.info(
        `[gestaoclick] empresa ${companyId}: contato ${contactId} já era o cliente ${existentes[0]}`
      );
      return;
    }

    const r = await chamarGestaoClick(integracao, "post", "clientes", {
      body: {
        tipo_pessoa: "PF",
        nome: String(contato.name).trim(),
        celular,
        email: ehEmailValido(contato.email || "") ? contato.email : "",
        ativo: "1"
      }
    });

    const id = r?.data?.id ? String(r.data.id) : null;
    if (id) await contato.update({ gestaoClickClienteId: id });

    logger.info(
      `[gestaoclick] empresa ${companyId}: contato ${contactId} cadastrado como cliente ${id}`
    );
  } catch (err: any) {
    logger.warn(
      `[gestaoclick] empresa ${companyId}: falha ao cadastrar o contato ${contactId}: ${err?.message}`
    );
    await GestaoClickIntegration.update(
      {
        lastError: `Cadastro de cliente: ${err?.message}`,
        lastCheckedAt: new Date()
      } as any,
      { where: { companyId } }
    ).catch(() => undefined);
  } finally {
    emAndamento.delete(contactId);
  }
};
