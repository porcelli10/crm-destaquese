import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import ContactAgentField from "../../models/ContactAgentField";
import Whatsapp from "../../models/Whatsapp";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import ListaDeCamposService from "./ListaDeCamposService";
import ShowFichaService, { LinhaDaFichaNaTela } from "./ShowFichaService";
import { triarCamposDoAgente, CampoDaFicha } from "./fichaDoAgente";

interface Request {
  whatsappId: number | string;
  number?: string;
  contactId?: number;
  fields: Record<string, unknown> | CampoDaFicha[];
}

interface Response {
  contactId: number;
  gravados: string[];
  travados: string[];
  ignorados: string[];
  /** A ficha inteira de volta — ver o comentário no fim do arquivo. */
  ficha: LinhaDaFichaNaTela[];
}

/**
 * O agente de IA grava o que aprendeu na ficha do contato.
 *
 * Autenticado pelo TOKEN DA CONEXÃO (`tokenAuth`), como `/api/kanban/lead` e
 * `/api/products/search`: a empresa vem da conexão, nunca do que o chamador
 * mandou — é isso que impede o token de um cliente escrever na ficha de outro.
 */
const SetContactAgentFieldsService = async ({
  whatsappId,
  number,
  contactId,
  fields
}: Request): Promise<Response> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Conexão não encontrada", 404);
  }
  const { companyId } = whatsapp;

  let contact: Contact | null = null;
  if (contactId) {
    contact = await Contact.findOne({ where: { id: contactId, companyId } });
  } else if (number) {
    // Pelo helper, e não por `where: { number }`: `559233008264` e
    // `5592933008264` são a MESMA pessoa, e procurar só pela grafia que o
    // agente mandou acharia nada e criaria a ficha num contato paralelo — o
    // defeito do 9º dígito que já custou 43 mesclagens à mão.
    contact = await FindContactByNumber(number, companyId);
  }

  if (!contact) {
    throw new AppError("Contato não encontrado", 404);
  }

  const lista = await ListaDeCamposService(companyId);
  const { aceitos, ignorados } = triarCamposDoAgente(fields, lista);

  const gravados: string[] = [];
  const travados: string[] = [];

  for (const campo of aceitos) {
    // `findOrCreate` e não ler-comparar-gravar: quem resolve a corrida é o
    // índice único `(contactId, name)`. O cliente responder enquanto o
    // atendente digita passaria os dois por uma comparação em memória.
    const [linha, criada] = await ContactAgentField.findOrCreate({
      where: { contactId: contact.id, name: campo.name },
      defaults: {
        contactId: contact.id,
        companyId,
        name: campo.name,
        value: campo.value,
        pinned: false
      } as any
    });

    if (criada) {
      gravados.push(campo.name);
      continue;
    }

    // AQUI está a trava, e é uma condição no `WHERE` — não um `if` sobre um
    // valor lido antes. Se alguém fixou o campo entre a leitura e a escrita, o
    // update afeta zero linhas e o que a pessoa digitou fica de pé. Mesma
    // técnica do `SmsBalanceService.debitar` e do `MoveStockService`.
    const [afetadas] = await ContactAgentField.update(
      { value: campo.value },
      { where: { id: linha.id, pinned: false } }
    );

    if (afetadas > 0) gravados.push(campo.name);
    else travados.push(campo.name);
  }

  if (ignorados.length) {
    // Não é erro: o agente tentou guardar algo que a empresa não cadastrou, e
    // isso continua na memória livre dele. Fica no log porque é o sinal de que
    // vale acrescentar um campo à lista.
    logger.info(
      `Ficha do contato ${contact.id} (company ${companyId}): campos fora da ` +
        `lista, ignorados: ${ignorados.join(", ")}`
    );
  }

  const { campos } = await ShowFichaService(contact.id, companyId);

  if (gravados.length) {
    try {
      getIO()
        .to(`company-${companyId}-mainchannel`)
        .emit(`company-${companyId}-contactAgentFields`, {
          action: "update",
          contactId: contact.id,
          campos
        });
    } catch (err) {
      // Script sem socket inicializado — ver a armadilha já documentada nos
      // scripts de reclassificação. Nunca derruba a gravação.
      logger.warn(`Ficha: socket indisponível (${err})`);
    }
  }

  // A ficha INTEIRA volta na resposta, e isso não é enfeite: é como o agente
  // fica sabendo do que a equipe fixou sem uma segunda chamada e sem depender
  // do webhook de ida chegar. Ele empurra o que aprendeu e recebe de volta a
  // versão que vale — se o push do CRM tiver falhado, a próxima gravação já
  // corrige sozinha.
  return {
    contactId: contact.id,
    gravados,
    travados,
    ignorados,
    ficha: campos
  };
};

export default SetContactAgentFieldsService;
