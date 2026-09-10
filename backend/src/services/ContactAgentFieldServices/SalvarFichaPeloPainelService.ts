import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import ContactAgentField from "../../models/ContactAgentField";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import EnviarFichaAoAgenteService, {
  ResultadoDoEnvio
} from "./EnviarFichaAoAgenteService";
import ShowFichaService, { LinhaDaFichaNaTela } from "./ShowFichaService";
import {
  CampoDaFicha,
  chaveDeCampo,
  normalizarNomeDeCampo,
  normalizarValorDeCampo
} from "./fichaDoAgente";

interface Request {
  contactId: number;
  companyId: number;
  /**
   * Quem fixou. **Nulo é legítimo**: a importação do cadastro da loja
   * (`scripts/importarFichaDeCadastros`) fixa os campos sem que ninguém tenha
   * clicado, e carimbar ali o nome de um admin faria a gaveta creditar a uma
   * pessoa um dado que ela nunca digitou — a mesma mentira que o
   * `actionOrigin: "system"` evita na linha do tempo do atendimento.
   *
   * `ShowFichaService` já trata a ausência (`pinnedByName: null`), e a coluna é
   * nulável desde a migration.
   */
  userId: number | null;
  campos: CampoDaFicha[];
}

interface Response {
  campos: LinhaDaFichaNaTela[];
  envio: ResultadoDoEnvio;
}

/**
 * Uma pessoa salva a ficha pelo painel. O que ela digita fica FIXADO: a partir
 * daqui o agente lê aquele campo e nunca mais escreve nele.
 *
 * Não há guarda de perfil: qualquer atendente edita. Quem está na conversa é
 * quem descobre o endereço e o interesse do cliente; exigir admin faria a
 * informação se perder até alguém com acesso passar por ali. Fica gravado quem
 * fixou e quando.
 */
const SalvarFichaPeloPainelService = async ({
  contactId,
  companyId,
  userId,
  campos
}: Request): Promise<Response> => {
  const contact = await Contact.findOne({
    where: { id: contactId, companyId }
  });
  if (!contact) {
    throw new AppError("Contato não encontrado", 404);
  }

  const agora = new Date();
  const vistos = new Set<string>();

  for (const bruto of campos) {
    const name = normalizarNomeDeCampo(bruto?.name);
    if (!name) continue;
    const chave = chaveDeCampo(name);
    if (vistos.has(chave)) continue;
    vistos.add(chave);

    const value = normalizarValorDeCampo(bruto?.value);

    if (!value) {
      // Esvaziar DEVOLVE o campo ao agente, em vez de fixar um vazio. Fixar
      // "nada" seria proibir o agente de preencher para sempre — e ninguém lê
      // um campo em branco como uma proibição. Quem quer o campo intocado
      // escreve nele o que vale.
      await ContactAgentField.destroy({
        where: { contactId: contact.id, companyId, name }
      });
      continue;
    }

    const [linha, criada] = await ContactAgentField.findOrCreate({
      where: { contactId: contact.id, name },
      defaults: {
        contactId: contact.id,
        companyId,
        name,
        value,
        pinned: true,
        pinnedByUserId: userId,
        pinnedAt: agora
      } as any
    });

    if (!criada) {
      // Sem condição no `where`: aqui é uma pessoa decidindo, e a decisão dela
      // vence o que o agente tiver escrito um instante antes. A trava existe
      // para o lado contrário.
      await linha.update({
        value,
        pinned: true,
        pinnedByUserId: userId,
        pinnedAt: agora
      });
    }
  }

  const { campos: ficha } = await ShowFichaService(contact.id, companyId);

  try {
    getIO()
      .to(`company-${companyId}-mainchannel`)
      .emit(`company-${companyId}-contactAgentFields`, {
        action: "update",
        contactId: contact.id,
        campos: ficha
      });
  } catch (err) {
    logger.warn(`Ficha: socket indisponível (${err})`);
  }

  const envio = await EnviarFichaAoAgenteService(
    companyId,
    contact.number,
    ficha
  );

  return { campos: ficha, envio };
};

export default SalvarFichaPeloPainelService;
