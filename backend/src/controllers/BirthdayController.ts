import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Setting from "../models/Setting";
import {
  CHAVE_ANIVERSARIO_LIGADO,
  CHAVE_CANAIS_ANIVERSARIO,
  CHAVE_HORA_ANIVERSARIO,
  CHAVE_MENSAGEM_ANIVERSARIO,
  CHAVE_TEMPLATE_ANIVERSARIO,
  HORA_PADRAO,
  lerCanaisDoAniversario,
  lerModeloDeAniversario,
  MENSAGEM_PADRAO_ANIVERSARIO,
  VARIAVEIS_DE_ANIVERSARIO
} from "../helpers/aniversario";
import {
  aniversariantesDeHoje,
  enviarAniversariosDaEmpresa
} from "../services/ContactServices/EnviarAniversarioService";

/**
 * A felicitação de aniversário.
 *
 * ## Rota própria, e não o `PUT /settings/:key` genérico
 *
 * Aquele caminho grava qualquer string em qualquer chave. Aqui a hora precisa
 * ser uma hora (0–23) e os canais precisam ser um JSON com forma conhecida —
 * um "25" gravado ali faria o job nunca disparar, e um JSON quebrado só seria
 * notado no dia em que alguém fizesse aniversário. Validar no servidor é o que
 * transforma os dois em erro na tela em vez de silêncio.
 */

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

const ler = async (companyId: number, key: string) => {
  const s = await Setting.findOne({ where: { companyId, key } });
  return s?.value ?? null;
};

const gravar = async (companyId: number, key: string, value: string) => {
  const [setting] = await Setting.findOrCreate({
    where: { companyId, key },
    defaults: { companyId, key, value } as any
  });

  if (setting.value !== value) await setting.update({ value });
};

/** GET /birthday-settings */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const { companyId } = req.user;

  const horaBruta = Number(await ler(companyId, CHAVE_HORA_ANIVERSARIO));

  /*
   * A contagem de aniversariantes de HOJE vai junto, e não é enfeite: o campo
   * de data de nascimento acabou de existir, então a lista nasce vazia em toda
   * empresa. Sem este número, o admin liga a felicitação, não acontece nada, e
   * conclui que está quebrada — quando o que falta é o cadastro.
   */
  let aniversariantesHoje = 0;

  try {
    aniversariantesHoje = (await aniversariantesDeHoje(companyId)).length;
  } catch {
    // Uma contagem que falha não pode impedir a tela de abrir.
  }

  return res.json({
    ligado: (await ler(companyId, CHAVE_ANIVERSARIO_LIGADO)) === "enabled",
    mensagem: lerModeloDeAniversario(
      await ler(companyId, CHAVE_MENSAGEM_ANIVERSARIO)
    ),
    padrao: MENSAGEM_PADRAO_ANIVERSARIO,
    variaveis: VARIAVEIS_DE_ANIVERSARIO,
    canais: lerCanaisDoAniversario(await ler(companyId, CHAVE_CANAIS_ANIVERSARIO)),
    template: (await ler(companyId, CHAVE_TEMPLATE_ANIVERSARIO)) || "",
    hora:
      Number.isInteger(horaBruta) && horaBruta >= 0 && horaBruta <= 23
        ? horaBruta
        : HORA_PADRAO,
    aniversariantesHoje
  });
};

/** PUT /birthday-settings */
export const update = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const { companyId } = req.user;
  const { ligado, mensagem, canais, hora, template } = req.body || {};

  if (canais !== undefined) {
    const escolhidos = {
      email: Boolean(canais?.email),
      whatsapp: Boolean(canais?.whatsapp),
      sms: Boolean(canais?.sms)
    };

    /*
     * Ligado sem canal nenhum não faria nada e pareceria defeito — a mesma
     * régua do interruptor de avaliação do Google na roleta, que recusa ser
     * ligado sem link.
     */
    if (
      ligado &&
      !escolhidos.email &&
      !escolhidos.whatsapp &&
      !escolhidos.sms
    ) {
      throw new AppError(
        "Escolha ao menos um canal para a mensagem de aniversário.",
        400
      );
    }

    await gravar(companyId, CHAVE_CANAIS_ANIVERSARIO, JSON.stringify(escolhidos));
  }

  if (hora !== undefined) {
    const n = Number(hora);

    if (!Number.isInteger(n) || n < 0 || n > 23) {
      throw new AppError("A hora precisa ser um número de 0 a 23.", 400);
    }

    await gravar(companyId, CHAVE_HORA_ANIVERSARIO, String(n));
  }

  if (mensagem !== undefined) {
    // Texto em branco RESTAURA o padrão, nunca grava vazio: uma felicitação sem
    // corpo é um balão em branco na conversa do cliente.
    await gravar(
      companyId,
      CHAVE_MENSAGEM_ANIVERSARIO,
      lerModeloDeAniversario(mensagem)
    );
  }

  if (template !== undefined) {
    await gravar(
      companyId,
      CHAVE_TEMPLATE_ANIVERSARIO,
      String(template || "").trim()
    );
  }

  if (ligado !== undefined) {
    await gravar(
      companyId,
      CHAVE_ANIVERSARIO_LIGADO,
      ligado ? "enabled" : "disabled"
    );
  }

  return index(req, res);
};

/**
 * POST /birthday-settings/simulate
 *
 * Quem seria felicitado agora, sem mandar nada. Mesmo `--simular` da régua, e
 * pela mesma razão: uma mensagem enviada não se desfaz.
 */
export const simulate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  return res.json(
    await enviarAniversariosDaEmpresa({
      companyId: req.user.companyId,
      simulacao: true
    })
  );
};
