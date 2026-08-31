import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import { comDdiDoBrasil } from "../../helpers/numeroBrasileiro";
import { pareceEmail } from "../EmailServices/EmailOptOutService";
import { logger } from "../../utils/logger";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import { validarData } from "./CobrancasParaApiService";

/**
 * Cria uma conta a receber PELO PAINEL, com o cliente junto.
 *
 * ## Por que não bastava o `POST /finance` que já existia
 *
 * Aquele exige um `contactId` que já exista. Medido em 2026-08-31: **0 dos 136
 * lançamentos tinham cliente vinculado**, e cobrar exige contato — ou seja, o
 * caminho mais comum (registrar uma dívida de alguém que ainda não está no
 * CRM, ou que está sem e-mail) não tinha por onde. Este serviço fecha esse
 * buraco: telefone, nome e e-mail vêm no mesmo formulário da cobrança.
 *
 * ## O contato passa pelo `CreateOrUpdateContactService`
 *
 * É ele que tem a regra do 9º dígito — `559233008264` e `5592933008264` são a
 * mesma pessoa, e um `Contact.create` direto criaria o segundo contato na
 * primeira grafia diferente. É o defeito que já obrigou a mesclar 43 pares à
 * mão em 2026-07-17.
 */

interface Request {
  companyId: number;
  userId?: number | null;
  /** Cliente já existente. Quando vem, `telefone` é ignorado. */
  contactId?: number | null;
  nome?: string;
  telefone?: string;
  email?: string;
  valor: number | string;
  vencimento: string;
  descricao?: string;
  categoria?: string;
}

const CriarCobrancaService = async ({
  companyId,
  userId,
  contactId,
  nome,
  telefone,
  email,
  valor,
  vencimento,
  descricao,
  categoria
}: Request): Promise<FinancialEntry> => {
  const montante = Number(String(valor).replace(",", "."));

  if (!Number.isFinite(montante) || montante <= 0) {
    throw new AppError("Informe um valor maior que zero.", 400);
  }

  const venceEm = validarData(vencimento, "vencimento");

  const endereco = String(email || "").trim();

  if (endereco && !pareceEmail(endereco)) {
    throw new AppError("O e-mail do cliente não é válido.", 400);
  }

  let contato: Contact | null = null;

  if (contactId) {
    /*
     * O `companyId` entra na BUSCA, não numa checagem depois: um id solto
     * vincularia ao lançamento o cliente de outra empresa do CRM. Mesma régua
     * do motivo de finalização e da ficha do cliente.
     */
    contato = await Contact.findOne({
      where: { id: contactId, companyId },
      attributes: ["id", "name", "number", "email"]
    });

    if (!contato) throw new AppError("ERR_NO_CONTACT_FOUND", 404);
  } else {
    const numero = String(telefone || "").replace(/\D/g, "");

    if (numero.length < 10) {
      throw new AppError(
        "Informe o telefone do cliente com DDD (ex.: 11 98765-4321).",
        400
      );
    }

    /*
     * O DDI é acrescentado no SERVIDOR, e não só no campo da tela.
     *
     * Regra que mora só no navegador não é regra: basta a aba estar com bundle
     * antigo ou a rota ser chamada direto. É a mesma decisão já registrada na
     * roleta, quando `comDdiDoBrasil` ganhou versão de backend.
     */
    contato = await CreateOrUpdateContactService({
      name: String(nome || "").trim() || numero,
      number: comDdiDoBrasil(numero),
      email: endereco,
      companyId,
      isGroup: false
    } as any);
  }

  /*
   * O e-mail é gravado à parte, e isto NÃO é redundância.
   *
   * `CreateOrUpdateContactService` só grava `email` quando CRIA o contato — no
   * ramo de update ele mexe apenas em `profilePicUrl` e `whatsappId`. Como
   * quase todo cliente já existe (95.987 contatos na base), sem isto o e-mail
   * digitado no formulário seria descartado em silêncio, e o canal de e-mail
   * continuaria respondendo "contato sem e-mail" para quem acabou de informá-lo.
   *
   * Escrever no ramo de update DAQUELE serviço não serve: ele é o caminho de
   * toda mensagem recebida, e recebe `email: ""` por padrão — passaria a apagar
   * o e-mail de todo mundo a cada mensagem.
   *
   * Aqui quem digitou foi uma PESSOA olhando a ficha do cliente, com o valor
   * atual à frente no formulário: sobrescrever é a edição que ela pediu.
   */
  if (endereco && endereco !== contato.email) {
    await contato.update({ email: endereco });
    logger.info(
      `[cobranca] e-mail do contato ${contato.id} atualizado pelo painel`
    );
  }

  /*
   * O nome só é preenchido quando está VAZIO ou é o próprio número.
   *
   * É a mesma trava do `SetContactNameFromAgentService`: nome posto por
   * atendente não é sobrescrito por um formulário de cobrança — na Tupã o campo
   * Nome guarda anotação livre do atendente.
   */
  const nomeNovo = String(nome || "").trim();
  const semNome =
    !contato.name?.trim() ||
    contato.name.replace(/\D/g, "") === contato.number;

  if (nomeNovo && semNome && nomeNovo !== contato.name) {
    await contato.update({ name: nomeNovo });
  }

  const entry = await FinancialEntry.create({
    companyId,
    type: "receita",
    description: String(descricao || "").trim() || "Cobrança",
    category: String(categoria || "").trim() || "Cobrança",
    amount: montante,
    dueDate: venceEm,
    /*
     * Nasce EM ABERTO — é o oposto do recebível da O.S., que nasce pago porque
     * no balcão a retirada e o pagamento são o mesmo ato. Aqui alguém está
     * registrando algo A RECEBER.
     */
    paidAt: null,
    contactId: contato.id,
    userId: userId || null
  } as any);

  logger.info(
    `[cobranca] lancamento ${entry.id} criado pelo painel (empresa ${companyId}, ` +
      `contato ${contato.id}, ${montante} venc. ${venceEm})`
  );

  return (await FinancialEntry.findOne({
    where: { id: entry.id, companyId },
    include: [{ model: Contact, attributes: ["id", "name", "number", "email"] }]
  })) as FinancialEntry;
};

export default CriarCobrancaService;
