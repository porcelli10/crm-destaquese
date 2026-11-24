import AppError from "../../errors/AppError";
import MediaAsset from "../../models/MediaAsset";
import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelStep from "../../models/MessageFunnelStep";
import sequelize from "../../database";
import {
  ATRASO_MAXIMO_EM_MINUTOS,
  CANAIS_DA_CAMPANHA,
  lerMapaDeVariaveis,
  serializarVariaveis
} from "../../helpers/canaisDaCampanha";
import { conferirVariaveis } from "../../helpers/variaveisDaCampanha";
import { CANAIS_DO_FUNIL, CANAL_LIGACAO } from "../../helpers/canalDeLigacao";
import { ligacaoIaLigada } from "./ligacaoIa";

export interface PassoRecebido {
  channel?: string;
  delayMinutes?: number | string;
  body?: string | null;
  subject?: string | null;
  templateName?: string | null;
  templateLanguage?: string | null;
  templateVariables?: unknown;
  mediaId?: number | string | null;
  active?: boolean;
}

interface Request {
  companyId: number;
  /** ausente = criar */
  funnelId?: number | string | null;
  name: string;
  description?: string | null;
  active?: boolean;
  stopOnReply?: boolean;
  passos: PassoRecebido[];
}

/** Teto de passos. Ver o porquê no fim do arquivo. */
export const MAXIMO_DE_PASSOS = 12;

/**
 * Confere a lista inteira e devolve TODOS os erros de uma vez.
 *
 * Um erro por vez faria a pessoa salvar quatro vezes para achar os quatro
 * problemas. Mesma decisão da régua de cobrança.
 */
export const conferirPassos = async (
  passos: PassoRecebido[],
  companyId: number
): Promise<string[]> => {
  const erros: string[] = [];

  if (!passos.length) {
    erros.push("O funil precisa de pelo menos um passo.");
    return erros;
  }

  if (passos.length > MAXIMO_DE_PASSOS) {
    erros.push(
      `Um funil vai até ${MAXIMO_DE_PASSOS} passos — acima disso deixa de ser sequência e vira perseguição.`
    );
  }

  const midiasPedidas = passos
    .map(p => Number(p.mediaId))
    .filter(id => Number.isInteger(id) && id > 0);

  /*
   * As mídias são conferidas contra a EMPRESA, numa consulta só. Sem isso um
   * id solto vindo do corpo da requisição penduraria no passo um arquivo de
   * outro cliente do CRM — e ele sairia para o cliente deste. Mesma régua do
   * `closeReasonId` e do `contactId` da cobrança.
   */
  const midiasValidas = midiasPedidas.length
    ? (
        await MediaAsset.findAll({
          where: { id: midiasPedidas, companyId },
          attributes: ["id"]
        })
      ).map(m => m.id)
    : [];

  passos.forEach((passo, i) => {
    const n = i + 1;

    if (!CANAIS_DO_FUNIL.includes(String(passo.channel))) {
      erros.push(`Passo ${n}: escolha o canal.`);
    }

    const atraso = Number(passo.delayMinutes);

    if (!Number.isInteger(atraso) || atraso < 0) {
      erros.push(`Passo ${n}: o tempo tem de ser um número de minutos.`);
    } else if (atraso > ATRASO_MAXIMO_EM_MINUTOS) {
      erros.push(`Passo ${n}: o tempo máximo é de 30 dias.`);
    }

    const temTexto = Boolean(String(passo.body || "").trim());
    const temMidia = Number(passo.mediaId) > 0;
    const temTemplate = Boolean(String(passo.templateName || "").trim());

    /*
     * Passo sem conteúdo nenhum não é passo: ele ocuparia lugar na sequência,
     * consumiria um job e não mandaria nada. O funil montado pela metade é
     * exatamente o defeito que a automação "Varejo" da Ritech já teve — ação
     * salva sem destinatário, sem fazer nada e sem rastro.
     */
    if (!temTexto && !temMidia && !temTemplate) {
      erros.push(`Passo ${n}: escreva um texto, escolha um anexo ou um template.`);
    }

    if (passo.channel !== "whatsapp" && temMidia) {
      erros.push(
        `Passo ${n}: anexo só vai pelo WhatsApp — o SMS não carrega arquivo e o e-mail deste CRM manda texto.`
      );
    }

    if (passo.channel !== "whatsapp" && temTemplate) {
      erros.push(`Passo ${n}: template só existe no WhatsApp.`);
    }

    if (temTemplate) {
      conferirVariaveis(lerMapaDeVariaveis(passo.templateVariables)).forEach(e =>
        erros.push(`Passo ${n}: ${e}`)
      );
    }

    if (passo.channel === CANAL_LIGACAO && !temTexto) {
      erros.push(`Passo ${n}: escreva o objetivo da ligação (ex.: remarcar o horário perdido).`);
    }

    if (passo.channel === "email" && !String(passo.subject || "").trim()) {
      erros.push(`Passo ${n}: o e-mail precisa de assunto.`);
    }

    if (temMidia && !midiasValidas.includes(Number(passo.mediaId))) {
      erros.push(`Passo ${n}: o anexo escolhido não existe na sua biblioteca.`);
    }
  });

  // "📞 Ligação (IA)" só para empresa com a ligação ligada: o custo da voz é da agência, e sem o agente
  // configurado o passo viraria um evento que ninguém atende.
  if (passos.some(p => p.channel === CANAL_LIGACAO) && !(await ligacaoIaLigada(companyId))) {
    erros.push("A ligação da IA não está ligada para esta empresa — fale com o suporte para ativar.");
  }

  return erros;
};

/**
 * Cria ou regrava um funil, com os passos, numa transação.
 *
 * ## A lista é gravada INTEIRA, e validada ANTES de apagar
 *
 * A tela sabe dizer o estado final e só isso; reconciliar passo a passo
 * obrigaria a tratar "sumiu da lista" como remoção — o mesmo trabalho com mais
 * formas de errar. E sem a transação, uma falha depois do `destroy` deixaria o
 * funil **sem passo nenhum**: ele continuaria sendo disparado pelas colunas e
 * não mandaria nada. Mesma decisão do `AutomationWebhooks` e da régua de
 * cobrança.
 *
 * ## A `position` é gravada aqui, pelo índice do array
 *
 * A ordem que a pessoa vê na tela é a ordem que vale. Deixar a posição vir do
 * corpo da requisição permitiria duas iguais, e aí a ordem da sequência
 * dependeria do plano de execução do Postgres — a lista mudaria de ordem
 * sozinha entre um F5 e outro.
 */
const SalvarFunilService = async ({
  companyId,
  funnelId,
  name,
  description,
  active,
  stopOnReply,
  passos
}: Request): Promise<MessageFunnel> => {
  const nome = String(name || "").trim();

  if (!nome) throw new AppError("Dê um nome ao funil.", 400);

  const lista = Array.isArray(passos) ? passos : [];

  const erros = await conferirPassos(lista, companyId);

  if (erros.length) throw new AppError(erros.join(" "), 400);

  const funilExistente = funnelId
    ? await MessageFunnel.findOne({ where: { id: funnelId, companyId } })
    : null;

  if (funnelId && !funilExistente) {
    throw new AppError("ERR_NO_FUNNEL_FOUND", 404);
  }

  return sequelize.transaction(async transaction => {
    let funil = funilExistente;

    if (funil) {
      await funil.update(
        {
          name: nome,
          description: description ?? null,
          ...(active === undefined ? {} : { active: Boolean(active) }),
          ...(stopOnReply === undefined
            ? {}
            : { stopOnReply: Boolean(stopOnReply) })
        },
        { transaction }
      );

      await MessageFunnelStep.destroy({
        where: { funnelId: funil.id },
        transaction
      });
    } else {
      funil = await MessageFunnel.create(
        {
          companyId,
          name: nome,
          description: description ?? null,
          active: active === undefined ? true : Boolean(active),
          stopOnReply: stopOnReply === undefined ? true : Boolean(stopOnReply)
        } as any,
        { transaction }
      );
    }

    await MessageFunnelStep.bulkCreate(
      lista.map((passo, i) => ({
        funnelId: funil!.id,
        position: i,
        channel: String(passo.channel),
        delayMinutes: Number(passo.delayMinutes) || 0,
        body: passo.body ?? null,
        subject: passo.subject ?? null,
        templateName: passo.templateName ?? null,
        templateLanguage: passo.templateLanguage ?? null,
        templateVariables: String(passo.templateName || "").trim()
          ? serializarVariaveis(passo.templateVariables)
          : null,
        mediaId: Number(passo.mediaId) > 0 ? Number(passo.mediaId) : null,
        active: passo.active === undefined ? true : Boolean(passo.active)
      })) as any,
      { transaction }
    );

    return funil!;
  });
};

export default SalvarFunilService;
