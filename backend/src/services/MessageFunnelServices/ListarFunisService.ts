import MediaAsset from "../../models/MediaAsset";
import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelStep from "../../models/MessageFunnelStep";

/**
 * Os funis da empresa, com os passos.
 *
 * Os passos vêm junto porque a tela mostra "4 passos" e a prévia da sequência
 * na própria lista — uma segunda requisição por funil só para contar seria N+1
 * numa lista que cabe inteira na tela.
 *
 * `all` traz os desligados: o seletor da automação precisa deles para poder
 * mostrar o funil que uma coluna já aponta, mesmo pausado. Sem isso o campo
 * apareceria vazio e alguém "consertaria" escolhendo outro.
 */
const ListarFunisService = async ({
  companyId,
  all
}: {
  companyId: number;
  all?: boolean;
}): Promise<MessageFunnel[]> => {
  const where: any = { companyId };

  if (!all) where.active = true;

  return MessageFunnel.findAll({
    where,
    include: [
      {
        model: MessageFunnelStep,
        as: "steps",
        include: [
          {
            model: MediaAsset,
            as: "media",
            attributes: ["id", "name", "mediaType", "fileName"]
          }
        ]
      }
    ],
    order: [
      ["name", "ASC"],
      [{ model: MessageFunnelStep, as: "steps" }, "position", "ASC"]
    ]
  });
};

export default ListarFunisService;
