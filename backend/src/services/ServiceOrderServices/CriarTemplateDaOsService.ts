import PDFDocument from "pdfkit";

import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import {
  createOfficialTemplate,
  uploadHandleParaTemplate
} from "../WABAServices/whatsappOfficialApi";
import {
  CATEGORIA,
  IDIOMA,
  componentesDoTemplate,
  nomeDeTemplate,
  posicoesDoCorpo,
  problemasDoTemplate
} from "../../helpers/templateDaOs";
import { UpdateServiceOrderTemplateService } from "./ServiceOrderTemplateSettings";
import { ServiceOrderTemplateConfig } from "./serviceOrderTemplate";

/**
 * Cria, na WABA da loja, o template que leva o PDF da Ordem de Serviço.
 *
 * ## Por que isto existe aqui e não "no painel da Meta"
 *
 * Fora da janela de 24h a Meta só entrega um documento dentro de um template com
 * cabeçalho do tipo DOCUMENT. Criar um desses pelo Gerenciador exige entender
 * `header_handle`, categoria e exemplo de variável — e é o único passo entre a
 * loja e conseguir mandar a O.S. para quem não escreveu hoje. Pedir isso ao
 * lojista, no meio do balcão, é pedir que ele desista.
 *
 * ## O template nasce PENDING, e não há como forçar
 *
 * A Meta revisa. Costuma levar minutos para UTILITY, e pode reprovar. Até a
 * aprovação, o envio continua caindo no link público — de propósito: ver o
 * comentário do `SendServiceOrderPdfService` sobre a falha do template virar
 * `ok: false` com o link, em vez de erro seco.
 */
interface Request {
  companyId: number;
  whatsappId?: number;
  nome: string;
  corpo: string;
  variaveis: string[];
}

export interface TemplateCriado {
  template: ServiceOrderTemplateConfig;
  /** O que a Meta respondeu: PENDING na esmagadora maioria das vezes. */
  status: string;
  /** Nome final, já normalizado (minúsculas, sem acento, sem espaço). */
  nome: string;
}

/**
 * Um PDF de UMA página, sem dado de cliente nenhum.
 *
 * É o arquivo que vai para a **revisão da Meta** como exemplo do cabeçalho, e por
 * isso não é a O.S. de verdade: o PDF real carrega nome, telefone e aparelho de
 * uma pessoa, e a fila de revisão de um terceiro não é lugar para isso. O que a
 * Meta precisa saber é que o cabeçalho é um documento — não QUAL documento.
 *
 * PDFKit, nunca puppeteer: a imagem é `node:20-alpine` e não tem Chromium. Mesma
 * decisão de todo PDF deste projeto.
 */
const pdfDeExemplo = (): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 56 });
      const pedacos: Buffer[] = [];

      doc.on("data", (p: Buffer) => pedacos.push(p));
      doc.on("end", () => resolve(Buffer.concat(pedacos)));
      doc.on("error", reject);

      doc
        .fontSize(20)
        .text("Ordem de Serviço", { align: "left" })
        .moveDown(0.5)
        .fontSize(11)
        .text(
          "Documento de exemplo, enviado apenas para a revisão do modelo de mensagem."
        )
        .moveDown(1)
        .text("Número: 0000")
        .text("Equipamento: exemplo")
        .text("Situação: em avaliação")
        .text("Total: R$ 0,00");

      doc.end();
    } catch (err) {
      reject(err);
    }
  });

/**
 * A conexão em que o template será criado.
 *
 * Template pertence à **WABA**, não ao número — então numa empresa com duas
 * conexões da mesma conta o template criado por uma vale para as duas. Ainda
 * assim quem chama pode escolher, porque nada garante que as duas sejam da mesma
 * WABA (a Ritech tem Varejo e Atacado).
 */
const conexaoParaCriar = async (
  companyId: number,
  whatsappId?: number
): Promise<Whatsapp> => {
  if (whatsappId) {
    const escolhida = await Whatsapp.findOne({
      where: { id: whatsappId, companyId }
    });

    if (!escolhida) throw new AppError("ERR_NO_WAPP_FOUND", 404);

    return escolhida;
  }

  const oficial = await Whatsapp.findOne({
    where: { companyId, channel: "official" },
    order: [["updatedAt", "DESC"]]
  });

  if (!oficial) {
    throw new AppError(
      "Esta empresa não tem conexão oficial do WhatsApp — template só existe no canal oficial.",
      400
    );
  }

  return oficial;
};

const CriarTemplateDaOsService = async ({
  companyId,
  whatsappId,
  nome,
  corpo,
  variaveis
}: Request): Promise<TemplateCriado> => {
  const nomeLimpo = nomeDeTemplate(nome);
  const lista = Array.isArray(variaveis) ? variaveis : [];

  const problemas = problemasDoTemplate({
    nome: nomeLimpo,
    corpo,
    variaveis: lista
  });

  if (problemas.length) {
    throw new AppError(problemas.map(p => p.mensagem).join(" "), 400);
  }

  const whatsapp = await conexaoParaCriar(companyId, whatsappId);

  if (!CANAIS_COM_TEMPLATE.includes(whatsapp.channel)) {
    throw new AppError("Esta conexão não suporta templates.", 400);
  }

  /*
   * Template pertence à WABA. Sem o id da conta o POST iria para
   * `/undefined/message_templates` e a Meta devolveria um erro sem relação
   * nenhuma com a causa — a mesma guarda que a criação avulsa já tem.
   */
  if (whatsapp.channel === "official" && !whatsapp.officialWabaId) {
    throw new AppError(
      "A conexão oficial não tem o id da conta do WhatsApp (WABA) gravado. Reconecte a conexão pelo Facebook para criar templates.",
      400
    );
  }

  /*
   * Os exemplos que vão para a revisão. Um por `{{n}}`, na ordem — a Meta recusa
   * quando a contagem não bate, e usar o NOME da variável ("cliente") como
   * exemplo faz o revisor ver um placeholder em vez de um valor plausível.
   */
  const exemplosPorVariavel: Record<string, string> = {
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

  const exemplos = lista.map(v => exemplosPorVariavel[v] || "exemplo");

  let headerHandle: string;

  try {
    headerHandle = await uploadHandleParaTemplate({
      whatsapp,
      fileBuffer: await pdfDeExemplo(),
      mimetype: "application/pdf",
      filename: "exemplo-ordem-de-servico.pdf"
    });
  } catch (err: any) {
    logger.error(
      `[O.S.] falha no upload do exemplo do template (empresa ${companyId}): ${err?.message}`
    );
    throw new AppError(
      err?.response?.data?.error?.message ||
        err?.message ||
        "Não foi possível enviar o anexo de exemplo para a Meta.",
      400
    );
  }

  let criado: any;

  try {
    criado = await createOfficialTemplate({
      whatsapp,
      name: nomeLimpo,
      category: CATEGORIA,
      language: IDIOMA,
      components: componentesDoTemplate({
        corpo,
        headerHandle,
        exemplos
      })
    });
  } catch (err: any) {
    /*
     * O nome repetido é o erro mais provável de todos — a pessoa clica duas
     * vezes, ou já criou um na tentativa anterior. A mensagem da Meta diz isso
     * com clareza, então ela sobe como está em vez de virar uma frase nossa.
     */
    logger.error(
      `[O.S.] a Meta recusou o template "${nomeLimpo}" (empresa ${companyId}): ${JSON.stringify(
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

  /*
   * Grava a configuração JÁ APONTANDO para ele, e LIGADA.
   *
   * O template está PENDING, então o próximo envio ainda vai cair no link — e
   * isso é melhor do que deixar o interruptor desligado: assim, no minuto em que
   * a Meta aprovar, a O.S. passa a sair sozinha, sem ninguém precisar voltar aqui
   * e lembrar de ligar. A falha do envio com template pendente devolve o link com
   * a razão, não um erro seco.
   */
  const template = await UpdateServiceOrderTemplateService(companyId, {
    enabled: true,
    name: nomeLimpo,
    languageCode: IDIOMA,
    variables: lista
  });

  logger.info(
    `[O.S.] template "${nomeLimpo}" criado na empresa ${companyId} (status ${
      criado?.status || "PENDING"
    }, ${posicoesDoCorpo(corpo).length} variáveis)`
  );

  return {
    template,
    status: criado?.status || "PENDING",
    nome: nomeLimpo
  };
};

export default CriarTemplateDaOsService;
