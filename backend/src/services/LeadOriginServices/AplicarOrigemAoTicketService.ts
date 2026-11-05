import TicketOrigin from "../../models/TicketOrigin";
import LeadOriginRule from "../../models/LeadOriginRule";
import { CliqueRegistrado } from "./cliquesDeOrigem";
import { campanhaDoClique } from "../../helpers/campanhaDoClique";
import { paginaDoClique } from "../../helpers/paginaDoClique";
import { logger } from "../../utils/logger";
import { TirarEtiquetaOrganico } from "./MarcarLeadOrganicoService";
import { MarcarTrafegoPagoPelaOrigem } from "./MarcarTrafegoPagoService";
import MarcarEtiquetasDeOrigem from "./MarcarEtiquetasDeOrigemService";

/**
 * O que será gravado como origem de um atendimento.
 *
 * É um objeto simples, e não a regra: as origens vêm de DUAS fontes com formas
 * diferentes — a frase confirmada por uma pessoa (`LeadOriginRules`) e o
 * clique registrado pela landing page (Redis). Fazer o escritor entender as
 * duas formas o obrigaria a saber de onde veio cada uma; um objeto comum
 * mantém a decisão em quem chama e a gravação num lugar só.
 */
export interface OrigemAAplicar {
  ruleId?: number | null;
  plataforma: string;
  campanha?: string | null;
  marcador?: string | null;
  clickId?: string | null;
  /** O grupo de anúncios e a palavra-chave — só o clique registrado os traz. */
  grupo?: string | null;
  palavraChave?: string | null;
  /** A página do site de onde veio o clique — só o clique registrado a traz. */
  pagina?: string | null;
}

/** A origem que uma regra de frase descreve. */
export const origemDaRegra = (regra: LeadOriginRule): OrigemAAplicar => ({
  ruleId: regra.id,
  plataforma: regra.plataforma,
  campanha: regra.campanha || null,
  marcador: regra.marcador
});

/**
 * A plataforma que o clique descreve.
 *
 * O `gclid` decide sozinho: ele só existe em clique de Google Ads, e a
 * presença dele é mais confiável que o `utm_source`, que quem monta a landing
 * digita à mão e erra ("google", "Google", "google-ads", "adwords").
 */
const plataformaDoClique = (clique: CliqueRegistrado): string => {
  if (clique.gclid || clique.wbraid || clique.gbraid) return "google";
  if (clique.fbclid) return "meta";

  const fonte = String(clique.utm_source || "").toLowerCase();
  if (fonte.includes("google") || fonte.includes("adwords")) return "google";
  if (fonte.includes("instagram")) return "instagram";
  if (fonte.includes("facebook") || fonte.includes("meta")) return "meta";
  if (fonte.includes("tiktok")) return "tiktok";
  if (fonte.includes("site") || fonte.includes("organic")) return "site";

  // Fonte que não reconhecemos NÃO vira "google" por otimismo: dizer a
  // plataforma errada é pior do que dizer "outra origem" e deixar a pessoa
  // olhar a campanha, que veio junto e está certa.
  return "outro";
};

/** A origem que um clique registrado descreve. */
export const origemDoClique = (
  codigo: string,
  clique: CliqueRegistrado | null
): OrigemAAplicar => {
  if (!clique) {
    // O código chegou, o registro do clique não. Sabemos que veio de um link
    // marcado e mais nada — e é isso que fica gravado, em vez de um palpite.
    return { plataforma: "outro", campanha: null, marcador: `[g${codigo}]` };
  }

  return {
    plataforma: plataformaDoClique(clique),
    // A campanha vem do `utm_campaign`, que é o NOME DA CAMPANHA no Google
    // Ads. Isso é melhor do que o rótulo digitado à mão numa regra de frase:
    // vem da própria plataforma e acompanha quem renomear a campanha lá.
    // Sem UTM, o `gad_campaignid` da URL da landing (ver campanhaDoClique).
    campanha: campanhaDoClique(clique),
    marcador: `[g${codigo}]`,
    // O identificador do clique. É ele que a importação de conversões offline
    // do Google Ads exige para amarrar a venda ao anúncio.
    clickId: clique.gclid || clique.wbraid || clique.gbraid || null,
    /*
     * `utm_content` é o GRUPO de anúncios e `utm_term` a PALAVRA-CHAVE — a
     * convenção do próprio Google Ads para os dois. Eram descartados aqui até
     * 2026-09-16, e é o que fazia "Importadas A › Miele" não existir em lugar
     * nenhum: os oito grupos da campanha chegam com a mesma frase.
     */
    grupo: clique.utm_content || null,
    palavraChave: clique.utm_term || null,
    // A página da landing ("ibtechmanaus.com/iphones"): é o que separa os
    // leads de /iphones, /notebook e /campanha, que mandam a MESMA frase.
    pagina: paginaDoClique(clique.pagina)
  };
};

/**
 * O ÚNICO lugar que grava em `TicketOrigins`.
 *
 * Recebe uma lista de atendimentos porque os caminhos que atribuem origem são
 * o mesmo trabalho em escalas diferentes: a mensagem que acabou de chegar (um
 * ticket) e o backfill de uma regra recém-confirmada (centenas). Com duas
 * implementações, uma copiaria o nome da campanha e a outra faria join, e a
 * divergência apareceria meses depois como "a origem do card não bate com o
 * relatório".
 *
 * ## `ignoreDuplicates`, e não "ler antes para ver se já existe"
 *
 * A trava é o índice único em `ticketId`. Ler-comparar-gravar deixa uma janela
 * entre a leitura e a escrita — e aqui há concorrência de verdade: duas
 * mensagens do mesmo cliente chegando juntas passariam as duas pela
 * comparação. É a mesma razão do `UPDATE ... WHERE stock >= :qtd` do estoque e
 * do débito de SMS.
 *
 * ## A origem é uma FOTOGRAFIA
 *
 * `plataforma`, `campanha` e `marcador` são gravados, não lidos por join.
 * Renomear a campanha amanhã não reescreve o que já aconteceu, e apagar a
 * regra não apaga a origem de milhares de atendimentos (a FK é `SET NULL`).
 *
 * Nunca lança: perder a origem é ruim, derrubar a gravação da mensagem do
 * cliente é pior.
 */
const AplicarOrigemAoTicketService = async (
  ticketIds: number[],
  companyId: number,
  origem: OrigemAAplicar
): Promise<number> => {
  if (!ticketIds?.length || !origem?.plataforma) return 0;

  try {
    const criadas = await TicketOrigin.bulkCreate(
      ticketIds.map(ticketId => ({
        ticketId,
        companyId,
        ruleId: origem.ruleId || null,
        plataforma: origem.plataforma,
        campanha: origem.campanha || null,
        marcador: origem.marcador || null,
        clickId: origem.clickId || null,
        grupo: origem.grupo || null,
        palavraChave: origem.palavraChave || null,
        pagina: origem.pagina || null
      })) as any,
      { ignoreDuplicates: true }
    );

    /*
     * O clique vence a frase, também em quem JÁ tinha origem (2026-10-20).
     *
     * O `ignoreDuplicates` acima guarda a primeira origem, e para frase contra
     * frase isso está certo. Mas o cliente antigo que volta por um anúncio
     * chegava com o `gclid` e ficava com a origem velha da frase, sem clique —
     * e sem `clickId` a venda dele nunca volta ao Google Ads (ticket 32588 da
     * IBTECH, 18/10). A condição está no WHERE: só troca origem SEM clique e
     * cuja conversão ainda não foi enviada; um clique anterior nunca é
     * sobrescrito por outro.
     */
    if (origem.clickId) {
      await TicketOrigin.update(
        {
          ruleId: null,
          plataforma: origem.plataforma,
          campanha: origem.campanha || null,
          marcador: origem.marcador || null,
          clickId: origem.clickId,
          grupo: origem.grupo || null,
          palavraChave: origem.palavraChave || null,
          pagina: origem.pagina || null
        } as any,
        {
          where: {
            ticketId: ticketIds,
            companyId,
            clickId: null,
            conversionSentAt: null
          } as any
        }
      );
    }

    // O Postgres devolve as linhas pedidas mesmo quando o conflito descartou
    // parte delas, então o retorno do `bulkCreate` não é a contagem real.
    // Quem quiser o número exato conta na tabela; aqui o valor serve de teto.
    /*
     * A origem chegou: se este atendimento tinha sido etiquetado como
     * "Orgânico", a etiqueta sai. Medido em produção, 98% dos marcadores vêm
     * na 1ª mensagem — mas os outros 2% são o mesmo cliente mandando o link
     * marcado depois, e sem isto o card ficaria com "Orgânico" E
     * "Google - <campanha>" ao mesmo tempo.
     *
     * Depois da escrita da origem, e nunca antes: tirar a etiqueta de um
     * atendimento cuja origem falhou ao gravar o deixaria sem nenhuma das
     * duas. Não lança.
     */
    await TirarEtiquetaOrganico(ticketIds, companyId);
    // E a irmã: origem paga gravada → etiqueta "Tráfego Pago", se a empresa a criou. Não lança.
    await MarcarTrafegoPagoPelaOrigem(ticketIds, companyId);
    // E as etiquetas da plataforma e da campanha da regra — do CRM, pela prova. Não lança.
    await MarcarEtiquetasDeOrigem(ticketIds, companyId);

    return criadas?.length || 0;
  } catch (err) {
    logger.error(
      `Falha ao atribuir origem "${origem.plataforma}" a ${ticketIds.length} atendimento(s) da empresa ${companyId}: ${err}`
    );
    return 0;
  }
};

export default AplicarOrigemAoTicketService;
