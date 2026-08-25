import User from "../../models/User";
import AppError from "../../errors/AppError";
import Queue from "../../models/Queue";

interface Params {
  companyId: string | number;
}

const SimpleListService = async ({ companyId }: Params): Promise<User[]> => {
  const users = await User.findAll({
    where: {
      companyId
    },
    /*
     * `online` entra aqui porque os três leitores desta rota são SELETORES DE
     * PESSOA — o modal de transferência, o filtro por atendente da lista e o
     * dos Relatórios —, e em todos eles "quem está no painel agora" muda a
     * escolha. Ele é escrito na conexão do socket (`libs/socket.ts`) e zerado
     * pelo job `handleLoginStatus` quando o registro passa de 5 min sem
     * atualização: é "esteve no painel há pouco", não uma garantia.
     */
    attributes: ["name", "id", "email", "profilePicUrl", "online"],
    include: [
      { model: Queue, as: 'queues' }
    ],
    /*
     * `id ASC` — NÃO troque por nome, por mais que os leitores sejam listas de
     * pessoas.
     *
     * O `CompaniesManager` faz `head(data)` e abre o `ModalUsers` com aquele
     * id, contando que o primeiro seja o usuário ORIGINAL da empresa (o menor
     * id, criado junto com ela). Ordenando por nome, o super-admin abriria a
     * conta de quem estivesse em primeiro no alfabeto e trocaria senha e
     * e-mail da pessoa errada — sem erro em lugar nenhum.
     *
     * Quem precisa da lista em ordem de nome ordena no cliente, que é o que o
     * modal de transferência faz (lá a ordem é outra de qualquer forma: quem
     * está no painel agora vem primeiro).
     */
    order: [["id", "ASC"]]
  });

  if (!users) {
    throw new AppError("ERR_NO_USER_FOUND", 404);
  }

  return users;
};

export default SimpleListService;
