import Message from "../../models/Message";

/**
 * Quando o cliente escreveu por ultimo NESTE atendimento.
 *
 * E o instante que decide entre texto livre e template: passadas 24h da ultima
 * entrada, a Meta recusa qualquer coisa que nao seja template. Uma consulta so,
 * pela data — o que se quer aqui e um instante, nao a mensagem.
 *
 * ## Por que ele saiu do `EnviarCobrancaService`
 *
 * Nasceu exportado de lá, e o envio da Ordem de Serviço passou a precisar da
 * mesma pergunta. Importá-lo daquele arquivo arrastaria a cadeia inteira da
 * cobrança — que puxa `libs/socket`, que puxa `config/auth`, que **LANÇA**
 * quando falta `JWT_SECRET`. Certo no boot, e errado como efeito de import:
 * testar o envio da O.S. exigiria mockar meio sistema. Mesma extração que o
 * `numeroBrasileiro`, o `etiquetaDeSuporte` e o `numeroDeDestinoDoTemplate` já
 * sofreram.
 *
 * `EnviarCobrancaService` **reexporta** este nome, então nada de quem já o
 * importava de lá mudou.
 */
export const ultimaEntradaDoTicket = async (
  ticketId: number,
  companyId: number
): Promise<Date | null> => {
  const ultima = await Message.findOne({
    where: { ticketId, companyId, fromMe: false },
    order: [["createdAt", "DESC"]],
    attributes: ["createdAt"]
  });

  return ultima?.createdAt || null;
};

export default ultimaEntradaDoTicket;
