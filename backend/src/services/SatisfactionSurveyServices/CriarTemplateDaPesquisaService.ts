import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import { createOfficialTemplate } from "../WABAServices/whatsappOfficialApi";
import { nomeDeTemplate } from "../../helpers/templateDaOs";
import { normalizarUrlDeAvaliacao } from "../../helpers/avaliacaoDoGoogle";
import { motivoDaRecusaDoTemplate } from "../../helpers/motivoDaRecusaDoTemplate";
import {
  NOME_SUGERIDO_PEDIDO,
  NOME_SUGERIDO_PESQUISA,
  OPCOES,
  corpoDaPesquisa,
  corpoDoPedido,
  nomeDaLojaValido
} from "../../helpers/pesquisaPorColuna";
import { logger } from "../../utils/logger";
import { linkGoogleDaEmpresa } from "../MessageFunnelServices/templateAvaliacaoGoogle";

export type TipoDoTemplate = "pesquisa" | "pedido";

interface Request {
  companyId: number;
  tipo: TipoDoTemplate;
  nomeDaLoja: string;
  /** Só no "pedido": o link vai fixo no texto. */
  googleUrl?: string | null;
  /** Nome do template na Meta. Vazio = o sugerido. */
  nome?: string | null;
  /** Conexão oficial. Vazio = a oficial mais recente da empresa. */
  whatsappId?: number | null;
}

interface Resultado {
  name: string;
  status: string;
  category: string;
  whatsappId: number;
}

/**
 * Cria na WABA da loja um dos dois textos aprovados pelo Fabio (21/11):
 *
 * - "pesquisa" (Texto 2): a pesquisa primeiro, botões Excelente / Boa / Pode
 *   melhorar. É o template da ação "Pesquisa de satisfação" da coluna.
 * - "pedido" (Texto 1): o pedido direto, com o link fixo e o botão "Já
 *   avaliei". Substitui o `avaliacao_google` na ação "Enviar template".
 *
 * Sem variável, por decisão: template de automação de coluna leva o nome da
 * loja e o link FIXOS no texto. Vai como UTILIDADE; a Meta pode reclassificar
 * para MARKETING (avaliação costuma cair lá) — a categoria final volta na
 * resposta e na tela de Templates.
 *
 * Template não se edita nem reaproveita nome: nome já usado é recusado pela
 * Meta, e a frase dela volta para a tela.
 */
const CriarTemplateDaPesquisaService = async ({
  companyId,
  tipo,
  nomeDaLoja,
  googleUrl,
  nome,
  whatsappId
}: Request): Promise<Resultado> => {
  if (tipo !== "pesquisa" && tipo !== "pedido") {
    throw new AppError("Tipo de template inválido.", 400);
  }

  const loja = nomeDaLojaValido(nomeDaLoja);
  if (!loja) {
    throw new AppError("Informe o nome da loja (até 60 caracteres).", 400);
  }

  let link: string | null = null;
  if (tipo === "pedido") {
    // Sem link no pedido, vale o do cadastro da empresa (2026-12-04).
    link =
      normalizarUrlDeAvaliacao(googleUrl) ||
      (await linkGoogleDaEmpresa(companyId));
    if (!link) {
      throw new AppError(
        "Informe o link de avaliação do Google da loja (ou cadastre-o na empresa).",
        400
      );
    }
  }

  const nomeLimpo = nomeDeTemplate(
    nome || (tipo === "pesquisa" ? NOME_SUGERIDO_PESQUISA : NOME_SUGERIDO_PEDIDO)
  );
  if (!nomeLimpo) throw new AppError("Nome de template inválido.", 400);

  const whatsapp = await Whatsapp.findOne({
    where: whatsappId
      ? { id: whatsappId, companyId, channel: "official" }
      : { companyId, channel: "official" },
    order: [["updatedAt", "DESC"]]
  });
  if (!whatsapp) {
    throw new AppError(
      "Nenhuma conexão oficial do WhatsApp para criar o template.",
      400
    );
  }
  if (!whatsapp.officialWabaId) {
    throw new AppError(
      "A conexão oficial não tem o id da conta do WhatsApp (WABA) gravado. Reconecte a conexão pelo Facebook para criar templates.",
      400
    );
  }

  const texto =
    tipo === "pesquisa" ? corpoDaPesquisa(loja) : corpoDoPedido(loja, link as string);
  const botoes =
    tipo === "pesquisa"
      ? OPCOES.map(o => ({ type: "QUICK_REPLY", text: o.rotulo }))
      : [{ type: "QUICK_REPLY", text: "Já avaliei" }];

  let criado: any;
  try {
    criado = await createOfficialTemplate({
      whatsapp,
      name: nomeLimpo,
      category: "UTILITY",
      language: "pt_BR",
      components: [
        { type: "BODY", text: texto },
        { type: "BUTTONS", buttons: botoes }
      ]
    });
  } catch (err: any) {
    logger.error(
      `[pesquisa-coluna] a Meta recusou o template "${nomeLimpo}" (empresa ${companyId}): ${JSON.stringify(
        err?.response?.data || err?.message
      ).slice(0, 600)}`
    );
    throw new AppError(motivoDaRecusaDoTemplate(err), 400);
  }

  logger.info(
    `[pesquisa-coluna] template "${nomeLimpo}" (${tipo}) criado na empresa ${companyId}, conexão ${whatsapp.id}: ${
      criado?.status || "PENDING"
    } / ${criado?.category || "UTILITY"}`
  );

  return {
    name: nomeLimpo,
    status: criado?.status || "PENDING",
    category: criado?.category || "UTILITY",
    whatsappId: whatsapp.id
  };
};

export default CriarTemplateDaPesquisaService;
