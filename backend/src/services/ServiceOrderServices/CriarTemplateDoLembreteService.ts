import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import { createOfficialTemplate } from "../WABAServices/whatsappOfficialApi";
import { CATEGORIA, IDIOMA, nomeDeTemplate, problemasDoTemplate } from "../../helpers/templateDaOs";
import { ShowLembretesService, UpdateLembretesService } from "./lembretesDaOs";

export type RegraComTemplate = "orcamento" | "retirada";

/*
 * Os modelos sugeridos. Posicionais ({{1}}, {{2}}…) como a Meta exige; a lista
 * de variáveis diz o que cada posição vale. Ancorados na O.S. (número,
 * equipamento) para a Meta aceitar como UTILIDADE, não marketing.
 */
export const SUGESTOES: Record<RegraComTemplate, { nome: string; corpo: string; variaveis: string[] }> = {
  orcamento: {
    nome: "lembrete_orcamento_os",
    corpo:
      "Olá, {{1}}! O orçamento da sua O.S. {{2}} ({{3}}) ficou em {{4}} e está aguardando a sua aprovação. " +
      "Podemos seguir com o serviço? É só responder esta mensagem.",
    variaveis: ["primeiro_nome", "numero", "equipamento", "total"]
  },
  retirada: {
    nome: "lembrete_retirada_os",
    corpo:
      "Olá, {{1}}! O equipamento da sua O.S. {{2}} ({{3}}) está pronto e aguardando retirada. " +
      "Prazo para retirar: {{4}}. Qualquer dúvida, é só responder esta mensagem.",
    variaveis: ["primeiro_nome", "numero", "equipamento", "retirada_ate"]
  }
};

// Um exemplo plausível por variável — a Meta recusa quando a contagem não bate.
const EXEMPLOS: Record<string, string> = {
  numero: "0123",
  cliente: "Maria Souza",
  primeiro_nome: "Maria",
  status: "Orçamento enviado",
  equipamento: "Câmera Canon EOS R6",
  marca: "Canon",
  modelo: "EOS R6",
  previsao: "12/12/2026",
  total: "R$ 450,00",
  link: "https://exemplo.com/os/abc123",
  retirada_ate: "10/03/2027"
};

interface Request {
  companyId: number;
  regra: RegraComTemplate;
  nome?: string;
  corpo?: string;
  variaveis?: string[];
}

/**
 * Cria na WABA da empresa o template de TEXTO de um lembrete da régua da O.S.
 * e grava a regra já apontando para ele. NÃO liga a regra: quem liga é a pessoa
 * na tela (o template nasce PENDING; com a regra ligada e o template pendente,
 * a janela fechada só registra "não lembrado" até a Meta aprovar).
 *
 * Gêmeo do `CriarTemplateFollowupService`.
 */
const CriarTemplateDoLembreteService = async ({
  companyId,
  regra,
  nome,
  corpo,
  variaveis
}: Request): Promise<{ name: string; status: string }> => {
  if (regra !== "orcamento" && regra !== "retirada") {
    throw new AppError("Regra inválida para template.", 400);
  }
  const sugestao = SUGESTOES[regra];
  const nomeLimpo = nomeDeTemplate(nome || sugestao.nome);
  const texto = String(corpo || sugestao.corpo).trim();
  const lista = Array.isArray(variaveis) && variaveis.length ? variaveis : sugestao.variaveis;

  const problemas = problemasDoTemplate({ nome: nomeLimpo, corpo: texto, variaveis: lista });
  if (problemas.length) {
    throw new AppError(problemas.map(p => p.mensagem).join(" "), 400);
  }

  const whatsapp = await Whatsapp.findOne({
    where: { companyId, channel: "official" },
    order: [["updatedAt", "DESC"]]
  });
  if (!whatsapp || !CANAIS_COM_TEMPLATE.includes(whatsapp.channel)) {
    throw new AppError("Nenhuma conexão oficial do WhatsApp para criar o template.", 400);
  }
  if (!whatsapp.officialWabaId) {
    throw new AppError(
      "A conexão oficial não tem o id da conta do WhatsApp (WABA) gravado. Reconecte a conexão pelo Facebook para criar templates.",
      400
    );
  }

  const exemplos = lista.map(v => EXEMPLOS[v] || "exemplo");
  const body: any = { type: "BODY", text: texto };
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
      `[O.S. lembretes] a Meta recusou o template "${nomeLimpo}" (empresa ${companyId}): ${JSON.stringify(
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

  const atual = await ShowLembretesService(companyId);
  await UpdateLembretesService(companyId, {
    ...atual,
    [regra]: { ...atual[regra], template: { name: nomeLimpo, languageCode: IDIOMA, variables: lista } }
  });

  logger.info(
    `[O.S. lembretes] template "${nomeLimpo}" (${regra}) criado na empresa ${companyId} (status ${criado?.status || "PENDING"})`
  );
  return { name: nomeLimpo, status: criado?.status || "PENDING" };
};

export default CriarTemplateDoLembreteService;
