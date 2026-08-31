import { Op, QueryTypes } from "sequelize";

import Company from "../../models/Company";
import Contact from "../../models/Contact";
import Setting from "../../models/Setting";
import sequelize from "../../database";
import {
  assuntoDoAniversario,
  CanaisDoAniversario,
  CHAVE_ANIVERSARIO_LIGADO,
  CHAVE_CANAIS_ANIVERSARIO,
  CHAVE_HORA_ANIVERSARIO,
  CHAVE_MENSAGEM_ANIVERSARIO,
  CHAVE_TEMPLATE_ANIVERSARIO,
  HORA_PADRAO,
  hojeNaLoja,
  jaFelicitouEsteAno,
  lerCanaisDoAniversario,
  lerModeloDeAniversario,
  renderizarAniversario
} from "../../helpers/aniversario";
import { montarEmailDeCobranca } from "../../helpers/emailDeCobranca";
import { logger } from "../../utils/logger";
import { enviarPelosCanais } from "../FinancialServices/EnviarCobrancaService";
import { urlDeDescadastro } from "../EmailServices/EmailOptOutService";

/**
 * A mensagem de feliz aniversário.
 *
 * ## Ela reusa o despacho da cobrança, e isso não é atalho
 *
 * `enviarPelosCanais` já resolve as três coisas difíceis: a janela de 24h do
 * WhatsApp (com queda para template), o descadastro de SMS e de e-mail, e o
 * relato por canal. Uma segunda implementação divergiria justamente no
 * silêncio — a felicitação ignorando um descadastro que a cobrança respeita,
 * por exemplo, que é o defeito mais caro possível aqui.
 *
 * O que muda é só o texto e o assunto. Por isso este arquivo é curto.
 *
 * ## NUNCA lança
 *
 * Roda num job que percorre 31 empresas em série. Um contato com dado
 * estranho não pode derrubar a felicitação de todos os outros.
 */

export interface ResumoDoAniversario {
  companyId: number;
  aniversariantes: number;
  enviados: number;
  falharam: number;
  pulados: Record<string, number>;
  simulacao: boolean;
}

const lerSetting = async (companyId: number, key: string) => {
  const s = await Setting.findOne({ where: { companyId, key } });
  return s?.value ?? null;
};

/**
 * Ausente = DESLIGADO. Mesma razão da régua: ligar isto por efeito de um
 * deploy mandaria mensagem para o cliente de 31 lojas sem ninguém pedir.
 */
export const aniversarioLigado = async (companyId: number): Promise<boolean> =>
  (await lerSetting(companyId, CHAVE_ANIVERSARIO_LIGADO)) === "enabled";

/**
 * A hora do dia, no fuso da LOJA.
 *
 * O container roda em UTC e a loja vive em UTC-3, então "9h" configurado na
 * tela é 12h UTC. Sem a conversão, a felicitação sairia às 6h da manhã — e
 * mensagem de loja às 6h é reclamação, não carinho.
 */
export const horaDeEnviar = async (companyId: number): Promise<number> => {
  const bruto = await lerSetting(companyId, CHAVE_HORA_ANIVERSARIO);
  const n = Number(bruto);

  if (!Number.isInteger(n) || n < 0 || n > 23) return HORA_PADRAO;
  return n;
};

const FUSO_DA_LOJA = -3;

export const horaLocalDaLoja = (agora = new Date()): number =>
  (agora.getUTCHours() + FUSO_DA_LOJA + 24) % 24;

/**
 * Os aniversariantes de hoje, desta empresa.
 *
 * ## A comparação é por dia e mês, no BANCO
 *
 * Trazer 95.987 contatos para o Node e filtrar em JavaScript custaria a base
 * inteira por empresa, todo dia. O índice criado na migration é exatamente
 * sobre esta expressão.
 *
 * ## 29 de fevereiro entra em 28 nos anos comuns
 *
 * Está na condição do SQL, e não só no helper, porque é aqui que os candidatos
 * são escolhidos: sem isso, quem nasceu em 29/02 nunca chegaria a ser
 * avaliado nos três anos entre bissextos. O helper continua sendo a régua para
 * quem for testar a decisão isolada.
 */
export const aniversariantesDeHoje = async (
  companyId: number,
  hoje = new Date()
): Promise<Contact[]> => {
  /*
   * O dia sai do `hojeNaLoja`, no fuso do Brasil, e nunca de `hoje.getDate()`
   * — que leria o fuso do processo (UTC em produção) e faria a felicitação
   * sair na véspera entre 21h e a meia-noite. Mesma correção da régua de
   * cobrança, mesmo helper.
   */
  const [ano, mes, dia] = hojeNaLoja(hoje);

  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;

  // Em 28/02 de ano comum, quem nasceu em 29/02 também é aniversariante.
  const pegaVinteNove = !bissexto && mes === 2 && dia === 28;

  const ids: { id: number }[] = await sequelize.query(
    `
      SELECT id FROM "Contacts"
      WHERE "companyId" = :companyId
        AND "birthDate" IS NOT NULL
        AND "isGroup" = false
        AND (
          (EXTRACT(MONTH FROM "birthDate") = :mes
             AND EXTRACT(DAY FROM "birthDate") = :dia)
          ${pegaVinteNove
            ? `OR (EXTRACT(MONTH FROM "birthDate") = 2
                   AND EXTRACT(DAY FROM "birthDate") = 29)`
            : ""}
        )
    `,
    {
      replacements: { companyId, mes, dia },
      type: QueryTypes.SELECT
    }
  );

  if (!ids.length) return [];

  return Contact.findAll({
    where: { id: { [Op.in]: ids.map(r => r.id) } },
    attributes: [
      "id",
      "name",
      "number",
      "email",
      "birthDate",
      "lastBirthdayGreetingAt"
    ]
  });
};

const contar = (mapa: Record<string, number>, chave: string) => {
  mapa[chave] = (mapa[chave] || 0) + 1;
};

export const enviarAniversariosDaEmpresa = async ({
  companyId,
  simulacao = false,
  hoje = new Date()
}: {
  companyId: number;
  simulacao?: boolean;
  hoje?: Date;
}): Promise<ResumoDoAniversario> => {
  const resumo: ResumoDoAniversario = {
    companyId,
    aniversariantes: 0,
    enviados: 0,
    falharam: 0,
    pulados: {},
    simulacao
  };

  const empresa = await Company.findByPk(companyId, {
    attributes: ["id", "name"]
  });

  const canais: CanaisDoAniversario = lerCanaisDoAniversario(
    await lerSetting(companyId, CHAVE_CANAIS_ANIVERSARIO)
  );

  if (!canais.email && !canais.whatsapp && !canais.sms) return resumo;

  const modelo = lerModeloDeAniversario(
    await lerSetting(companyId, CHAVE_MENSAGEM_ANIVERSARIO)
  );

  const template = (await lerSetting(companyId, CHAVE_TEMPLATE_ANIVERSARIO)) || "";

  const contatos = await aniversariantesDeHoje(companyId, hoje);

  resumo.aniversariantes = contatos.length;

  for (const contato of contatos) {
    /*
     * O carimbo é conferido POR CONTATO e não uma vez pela rodada: o job pode
     * ser executado à mão no meio do dia, e sem isto quem já recebeu de manhã
     * receberia de novo.
     */
    if (jaFelicitouEsteAno(contato.lastBirthdayGreetingAt, hoje)) {
      contar(resumo.pulados, "ja_felicitado");
      continue;
    }

    const texto = renderizarAniversario(modelo, {
      clienteNome: contato.name,
      empresaNome: empresa?.name,
      nascimento: contato.birthDate,
      hoje
    });

    if (simulacao) {
      resumo.enviados += 1;
      continue;
    }

    try {
      const enviado = await enviarPelosCanais({
        alvo: {
          companyId,
          contactId: contato.id,
          contact: contato,
          referencia: `aniversario do contato ${contato.id}`
        },
        texto,
        canais,
        /*
         * Cascata SEMPRE, e aqui não é configurável.
         *
         * Cobrança pelos três canais é insistência legítima — a loja quer o
         * dinheiro. Parabéns pelos três canais é constrangimento: a mesma
         * felicitação chegando por WhatsApp, e-mail e SMS no mesmo minuto lê
         * como robô, que é o oposto do que a mensagem existe para fazer.
         */
        cascata: true,
        // Mesma razão da régua: com a janela aberta o texto livre não abre
        // conversa cobrada, e o template abriria. Dar parabéns não vale pagar
        // conversa em quem escreveu para a loja hoje.
        templateSoForaDaJanela: true,
        contextoDoEmail: {
          empresaNome: empresa?.name,
          descricao: null,
          atraso: 0,
          // Sem isto o e-mail sairia com o assunto "Lembrete de pagamento".
          assunto: assuntoDoAniversario(empresa?.name)
        },
        template: template
          ? { name: template, languageCode: "pt_BR", processedText: texto }
          : null
      });

      const entregou = Boolean(
        enviado.email?.ok || enviado.whatsapp?.ok || enviado.sms?.ok
      );

      if (entregou) {
        resumo.enviados += 1;

        /*
         * O carimbo só sobe se ALGO entregou. Marcando sempre, um SMTP fora do
         * ar hoje faria a pessoa perder a felicitação do ano — e o job não
         * tentaria de novo amanhã, porque o aniversário já passou.
         */
        await contato.update({ lastBirthdayGreetingAt: new Date() });
      } else {
        resumo.falharam += 1;

        const motivo =
          enviado.whatsapp?.motivo ||
          enviado.email?.motivo ||
          enviado.sms?.motivo ||
          "erro";

        contar(resumo.pulados, String(motivo));
      }
    } catch (err: any) {
      resumo.falharam += 1;
      logger.warn(
        `[aniversario] contato ${contato.id} (empresa ${companyId}) falhou: ${err.message}`
      );
    }
  }

  if (resumo.aniversariantes) {
    logger.info(
      `[aniversario] empresa ${companyId}${simulacao ? " (simulacao)" : ""} — ` +
        `${resumo.aniversariantes} aniversariante(s), ${resumo.enviados} enviada(s), ` +
        `${resumo.falharam} falha(s)`
    );
  }

  return resumo;
};

/**
 * A rodada de todas as empresas, para o job.
 *
 * **Em série e ordenadas por id**, pela mesma razão da régua e do
 * `handleSincronizarCatalogos`.
 *
 * Cada empresa só é atendida na SUA hora configurada — o job roda de hora em
 * hora e a maioria das empresas não faz nada na maioria das rodadas. É o que
 * permite cada loja escolher o horário sem um job por empresa.
 */
export const enviarAniversariosDeTodasAsEmpresas = async (
  agora = new Date()
): Promise<ResumoDoAniversario[]> => {
  const empresas = await Company.findAll({
    where: { status: true },
    attributes: ["id"],
    order: [["id", "ASC"]]
  });

  const hora = horaLocalDaLoja(agora);
  const resumos: ResumoDoAniversario[] = [];

  for (const empresa of empresas) {
    try {
      if (!(await aniversarioLigado(empresa.id))) continue;
      if ((await horaDeEnviar(empresa.id)) !== hora) continue;

      resumos.push(
        await enviarAniversariosDaEmpresa({ companyId: empresa.id })
      );
    } catch (err: any) {
      logger.error(
        `[aniversario] rodada da empresa ${empresa.id} falhou: ${err.message}`
      );
    }
  }

  return resumos;
};
