import FindContactByNumber from "../../helpers/FindContactByNumber";
import { logger } from "../../utils/logger";
import { telefoneDaOs } from "./telefoneDaOs";

/**
 * O contato do CRM que atende ao telefone digitado na O.S. — se ele EXISTIR.
 *
 * ## Por que a criação amarra sozinha
 *
 * A O.S. do balcão nasce com nome e telefone digitados, e o modal só amarrava
 * o contato por um seletor que ninguém usa quando o cliente está na frente. O
 * quarto degrau do `ResolverDestinoDaOsService` já sabia achar o contato pelo
 * telefone — mas só na hora de ENVIAR. Medido em 2026-09-18: a O.S. 116 da
 * Empresa 1 nasceu com `11915656962` e `contactId` nulo, com o contato
 * `5511915656962` existindo desde sempre. Sem o vínculo, o chip da lista e o
 * painel ao lado da conversa não têm como aparecer.
 *
 * ## Só ACHA, nunca cria
 *
 * Criar contato num "Salvar" de O.S. seria efeito que ninguém pediu, e a
 * versão que cria (para o envio, quando há uma pessoa clicando) já existe no
 * resolvedor. Aqui, contato inexistente devolve `null` e a O.S. segue sem
 * vínculo — como sempre foi —, e o envio continua sabendo criá-lo depois.
 *
 * ## Tolerante ao 9º dígito, e por isso não é `Contact.findOne`
 *
 * `FindContactByNumber` procura por todas as grafias. Busca exata criaria dois
 * contatos para a mesma pessoa — o defeito das 43 mesclagens à mão de
 * 2026-07-17 e das 137 de 2026-08-31.
 *
 * Telefone pela metade (sem DDD) devolve `null` sem tentar: adivinhar o DDD
 * acerta na maioria e amarra a O.S. de um cliente a um estranho no dia em que
 * erra. Nunca lança — é um vínculo a mais, não uma condição para gravar.
 */
const ContatoDaOsPeloTelefoneService = async (
  customerPhone: unknown,
  companyId: number
): Promise<number | null> => {
  const { numero } = telefoneDaOs(customerPhone);
  if (!numero) return null;

  try {
    const contato = await FindContactByNumber(numero, companyId);
    return contato?.id ?? null;
  } catch (err: any) {
    logger.warn(
      `[ServiceOrder] falha ao procurar o contato pelo telefone (empresa ${companyId}): ${err?.message}`
    );
    return null;
  }
};

export default ContatoDaOsPeloTelefoneService;
