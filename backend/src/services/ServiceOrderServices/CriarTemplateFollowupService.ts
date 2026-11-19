import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import { createOfficialTemplate } from "../WABAServices/whatsappOfficialApi";
import {
  CATEGORIA,
  IDIOMA,
  nomeDeTemplate,
  problemasDoTemplate
} from "../../helpers/templateDaOs";
import {
  FollowupPosVendaConfig,
  UpdateFollowupPosVendaService,
  DIAS_PADRAO
} from "./followupPosVenda";

interface Request {
  companyId: number;
  nome: string;
  corpo: string;
  variaveis: string[];
  dias?: number;
}

// Um exemplo plausível por variável, na ordem — a Meta recusa quando a contagem
// não bate, e o nome ("cliente") como exemplo faz o revisor ver um placeholder.
const EXEMPLOS: Record<string, string> = {
  numero: "0017",
  cliente: "Maria Souza",
  status: "Concluído",
  equipamento: "Celular Samsung A03",
  marca: "Samsung",
  modelo: "A03",
  previsao: "12/09/2026",
  total: "R$ 250,00",
  link: "https://exemplo.com/os/abc123"
};

/**
 * Cria o template de TEXTO do follow-up pós-venda na WABA da empresa.
 *
 * Gêmeo do `CriarTemplateDaOsService`, sem o header de documento: o follow-up é
 * texto puro. Grava a config já apontando para ele e LIGADA — o template nasce
 * PENDING, e no minuto em que a Meta aprovar a mensagem passa a sair sozinha,
 * sem ninguém voltar aqui para ligar.
 */
const CriarTemplateFollowupService = async ({
  companyId,
  nome,
  corpo,
  variaveis,
  dias
}: Request): Promise<{ name: string; status: string }> => {
  const nomeLimpo = nomeDeTemplate(nome);
  const lista = Array.isArray(variaveis) ? variaveis : [];

  const problemas = problemasDoTemplate({ nome: nomeLimpo, corpo, variaveis: lista });
  if (problemas.length) {
    throw new AppError(problemas.map(p => p.mensagem).join(" "), 400);
  }

  const whatsapp = await Whatsapp.findOne({
    where: { companyId, channel: "official" },
    order: [["updatedAt", "DESC"]]
  });

  if (!whatsapp || !CANAIS_COM_TEMPLATE.includes(whatsapp.channel)) {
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

  const exemplos = lista.map(v => EXEMPLOS[v] || "exemplo");
  const body: any = { type: "BODY", text: String(corpo).trim() };
  if (exemplos.length) body.example = { body_text: [exemplos] };

  let criado: any;
  try {
    criado = await createOfficialTemplate({
      whatsapp,
      name: nomeLimpo,
      category: CATEGORIA,
      language: IDIOMA,
      components: [body]
    });
  } catch (err: any) {
    logger.error(
      `[O.S. follow-up] a Meta recusou o template "${nomeLimpo}" (empresa ${companyId}): ${JSON.stringify(
        err?.response?.data || err?.message
      ).slice(0, 600)}`
    );
    throw new AppError(
      err?.response?.data?.error?.error_user_msg ||
        err?.response?.data?.error?.message ||
        "A Meta não aceitou o template.",
      400
    );
  }

  await UpdateFollowupPosVendaService(companyId, {
    enabled: true,
    dias: dias && dias > 0 ? dias : DIAS_PADRAO,
    name: nomeLimpo,
    languageCode: IDIOMA,
    variables: lista
  } as FollowupPosVendaConfig);

  logger.info(
    `[O.S. follow-up] template "${nomeLimpo}" criado na empresa ${companyId} (status ${
      criado?.status || "PENDING"
    })`
  );

  return { name: nomeLimpo, status: criado?.status || "PENDING" };
};

export default CriarTemplateFollowupService;
