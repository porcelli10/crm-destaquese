import QuickMessage from "../../models/QuickMessage";
import Company from "../../models/Company";
import User from "../../models/User";
import QuickMessageCategory from "../../models/QuickMessageCategory";

type Params = {
  companyId: number | string;
};

/**
 * As respostas rápidas da EMPRESA, para o atalho "/" do campo de mensagem.
 *
 * Até 2026-08-27 esta busca filtrava também por `userId`, e cada atendente só
 * enxergava as que ele mesmo tinha digitado. O efeito estava medido na base:
 * na Loja Conectados (empresa 15), **10 dos 11 atalhos da segunda atendente
 * eram cópias dos da primeira** — "tela", "ssd", "catalogo", "endereço" —,
 * redigitados um a um porque não havia como ver os da colega. Sete desses dez
 * pares têm texto DIFERENTE, ou seja, a segunda cópia não era nem fiel: o que
 * o cliente recebia dependia de quem estava no plantão.
 *
 * O `userId` continua na linha, mas como AUTORIA — quem escreveu aquilo —, não
 * como dono exclusivo. Ele é o que a tela de gerenciamento mostra na coluna
 * "Criado por".
 */
const FindService = async ({ companyId }: Params): Promise<QuickMessage[]> => {
  const records: QuickMessage[] = await QuickMessage.findAll({
    where: { companyId },
    include: [
      { model: Company, as: "company", attributes: ["id", "name"] },
      { model: User, as: "user", attributes: ["id", "name"] },
      { model: QuickMessageCategory, as: "category", attributes: ["id", "name"] }
    ],
    order: [["shortcode", "ASC"]]
  });

  return records;
};

export default FindService;
