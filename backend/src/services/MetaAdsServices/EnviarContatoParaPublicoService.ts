import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import MetaCredential from "../../models/MetaCredential";
import MetaAdAccount from "../../models/MetaAdAccount";
import { montarPayloadDeUsuarios, leadEhEnviavel } from "../../helpers/publicoDaMeta";
import {
  adicionarAoPublico,
  motivoDoErroDePublico
} from "./metaAudiencesApi";

interface Request {
  ticketId: number;
  companyId: number;
  /** O público escolhido na ação da automação. */
  audienceId: string;
}

export interface ResultadoDoEnvio {
  enviado: boolean;
  motivo?: string;
}

/**
 * Manda um lead do CRM para um público personalizado da Meta.
 *
 * Chamado pela ação `meta_audience` das automações do Kanban: o card entra na
 * coluna, e o contato daquele atendimento entra no público de remarketing.
 *
 * ## Nunca lança
 *
 * Roda no meio da execução de uma automação, junto de mandar template e mover
 * card. Um erro ao ALIMENTAR UM PÚBLICO não pode derrubar o resto da
 * automação nem o movimento do card — o mesmo desenho do registrador da linha
 * do tempo e do aviso ao cliente. Falhando, sobra uma linha no log e o motivo
 * volta para quem chamou.
 *
 * ## O dado vai hasheado, e este arquivo não vê o original
 *
 * Quem normaliza e aplica SHA-256 é `helpers/publicoDaMeta`. Ver lá por que a
 * normalização precisa ser idêntica à da Meta: divergir produz um público
 * VAZIO, sem erro nenhum para explicar.
 */
const EnviarContatoParaPublicoService = async ({
  ticketId,
  companyId,
  audienceId
}: Request): Promise<ResultadoDoEnvio> => {
  const desistir = (motivo: string): ResultadoDoEnvio => {
    logger.info(
      `[meta] público ${audienceId || "(sem id)"}: ticket ${ticketId} não enviado — ${motivo}`
    );
    return { enviado: false, motivo };
  };

  try {
    if (!audienceId) return desistir("nenhum público escolhido na automação");

    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      include: [{ model: Contact, as: "contact" }]
    });

    if (!ticket?.contact) return desistir("atendimento sem contato");

    const lead = {
      phone: ticket.contact.number,
      email: ticket.contact.email,
      name: ticket.contact.name,
      // O CRM é brasileiro e o número já carrega o DDI; sem uma coluna de país
      // no contato, afirmar outro seria inventar. Ver `publicoDaMeta`.
      country: "br"
    };

    /*
     * Contato do Instagram cai aqui: o `number` dele é um IGSID de 17 dígitos,
     * não um telefone. Ele passa no comprimento mínimo e viraria um hash que
     * não casa com pessoa nenhuma — mas também não faz mal, e barrar por
     * origem exigiria carregar a conexão só para isso. O que a guarda impede
     * de verdade é o lead sem identificador NENHUM.
     */
    if (!leadEhEnviavel(lead)) {
      return desistir("contato sem telefone nem e-mail utilizável");
    }

    /*
     * A conta de anúncios vem primeiro porque a credencial pode ser de OUTRA
     * empresa — é o caso da Destaque-se rodando anúncios para o cliente. Mesma
     * ordem do `SendTicketConversionService`; duas resoluções diferentes da
     * mesma credencial divergiriam no dia em que uma fosse corrigida.
     */
    const conta = await MetaAdAccount.findOne({
      where: { companyId, active: true },
      include: [{ model: MetaCredential }],
      order: [["id", "ASC"]]
    });

    const credential =
      (conta as any)?.credential ||
      (await MetaCredential.findOne({ where: { companyId } }));

    if (!credential?.accessToken) {
      return desistir(
        "sem credencial da Meta — conecte a integração de Anúncios"
      );
    }

    const payload = montarPayloadDeUsuarios([lead]);
    const { recebidos } = await adicionarAoPublico(
      credential.accessToken,
      audienceId,
      payload
    );

    logger.info(
      `[meta] público ${audienceId}: contato ${ticket.contactId} do ticket ${ticketId} enviado (${recebidos} recebido(s))`
    );

    return { enviado: true };
  } catch (err: any) {
    Sentry.captureException(err);
    const motivo = motivoDoErroDePublico(err);
    logger.error(
      `[meta] público ${audienceId}: falha ao enviar o ticket ${ticketId} — ${motivo}`
    );
    return { enviado: false, motivo };
  }
};

export default EnviarContatoParaPublicoService;
