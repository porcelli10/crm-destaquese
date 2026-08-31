import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import {
  diasEmAtraso,
  renderizarCobranca
} from "../../helpers/mensagemDeCobranca";
import { logger } from "../../utils/logger";
import { obterMensagemDeCobranca } from "./CobrancaSettingsService";
import EnviarCobrancaService, {
  ResultadoDaCobranca,
  TemplateDaCobranca,
  enviarPelosCanais
} from "./EnviarCobrancaService";

/**
 * Cobra um cliente SEM depender de ja existir um lancamento no Caixa.
 *
 * Serve o menu da conversa e o botao do cabecalho do Caixa. A cobranca nasce
 * onde ela e combinada — no atendimento, quase sempre —, e obrigar a criar o
 * lancamento antes faria a mensagem sair pelo WhatsApp pessoal e nunca chegar
 * ao Caixa. E o mesmo buraco que o "Novo compromisso" da Agenda veio fechar.
 *
 * ## O interruptor "lancar no Caixa" vem LIGADO
 *
 * Ligado, isto cria a conta a receber e delega ao \`EnviarCobrancaService\` — o
 * carimbo, a trava de cliente e o resto vem de graca, sem uma segunda copia.
 * Desligado, e so a mensagem: nada entra no total "A receber", nada aparece
 * como vencido e nao ha onde guardar quantas vezes se cobrou. Por isso o
 * padrao e ligado, e o desligado e escolha explicita de quem so quer lembrar
 * alguem de um valor que ja esta anotado em outro lugar.
 */

interface Request {
  companyId: number;
  userId?: number | null;
  contactId: number;
  canais: { whatsapp?: boolean; sms?: boolean; email?: boolean };
  mensagem?: string;
  whatsappId?: number | null;
  template?: TemplateDaCobranca | null;
  /** ligado = cria a conta a receber antes de cobrar */
  lancarNoCaixa?: boolean;
  valor?: number | string | null;
  vencimento?: string | null;
  descricao?: string | null;
}

/** Aceita "1.234,56" e "1234.56"; o que nao der numero vira zero. */
export const paraValor = (bruto: unknown): number => {
  if (typeof bruto === "number") return Number.isFinite(bruto) ? bruto : 0;

  const texto = String(bruto ?? "").trim();
  if (!texto) return 0;

  const normalizado = texto.includes(",")
    ? texto.replace(/\./g, "").replace(",", ".")
    : texto;

  const n = Number(normalizado);
  return Number.isFinite(n) ? Math.abs(n) : 0;
};

const hojeNoBrasil = (): string => {
  /*
   * O container roda em UTC e a loja vive em UTC-3: depois das 21h, "hoje" pelo
   * relogio do servidor ja e amanha, e o vencimento nasceria um dia a frente.
   * Mesma armadilha do \`periodoDoRelatorio\` e do vencimento em DATEONLY.
   */
  const agora = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return agora.toISOString().slice(0, 10);
};

const EnviarCobrancaAvulsaService = async ({
  companyId,
  userId,
  contactId,
  canais,
  mensagem,
  whatsappId,
  template,
  lancarNoCaixa = true,
  valor,
  vencimento,
  descricao
}: Request): Promise<ResultadoDaCobranca & { entryId?: number }> => {
  if (!canais?.whatsapp && !canais?.sms && !canais?.email) {
    throw new AppError("Escolha ao menos um canal para cobrar.", 400);
  }

  if (!contactId) throw new AppError("Escolha o cliente a cobrar.", 400);

  /*
   * O \`companyId\` entra na BUSCA do contato, nao numa checagem depois: um id
   * solto cobraria o cliente de outra empresa do CRM.
   */
  const contato = await Contact.findOne({
    where: { id: contactId, companyId },
    // `email` entra aqui porque o despacho cobra por e-mail também; sem ele o
    // canal responderia "sem_email" para todo mundo.
    attributes: ["id", "name", "number", "email"]
  });

  if (!contato) throw new AppError("ERR_NO_CONTACT_FOUND", 404);

  const total = paraValor(valor);
  const texto = String(descricao || "").trim() || "valor em aberto";
  const venceEm = vencimento || hojeNoBrasil();

  /*
   * Com o interruptor ligado, cria o lancamento e DELEGA.
   *
   * Delegar em vez de repetir o envio aqui e o que garante que a cobranca
   * avulsa e a do Caixa se comportem igual: mesma janela de 24h, mesmo
   * carimbo, mesma trava de cliente. Duas copias divergiriam no silencio.
   */
  if (lancarNoCaixa) {
    if (total <= 0) {
      throw new AppError(
        "Informe o valor para lancar no Caixa, ou desligue 'lancar no Caixa'.",
        400
      );
    }

    const entry = await FinancialEntry.create({
      companyId,
      type: "receita",
      description: texto,
      category: "Cobranca",
      amount: total,
      dueDate: venceEm,
      // Nasce EM ABERTO: quem esta cobrando ainda nao recebeu. E o oposto do
      // recebivel da O.S., que nasce pago porque no balcao a retirada e o
      // pagamento acontecem no mesmo ato.
      paidAt: null,
      contactId: contato.id,
      userId: userId || null
    } as any);

    const r = await EnviarCobrancaService({
      entryId: entry.id,
      companyId,
      userId,
      canais,
      mensagem,
      whatsappId,
      template
    });

    /*
     * O lancamento fica MESMO que nada tenha saido.
     *
     * Apaga-lo na falha perderia a divida que a pessoa acabou de registrar por
     * causa de uma janela de 24h fechada — e ela teria de digitar tudo de
     * novo. O que nao sobe e o carimbo, que o proprio servico ja segura.
     */
    return { ...r, entryId: entry.id };
  }

  const empresa = await Company.findByPk(companyId, { attributes: ["id", "name"] });

  const corpo = renderizarCobranca(
    mensagem?.trim() ? mensagem : await obterMensagemDeCobranca(companyId),
    {
      clienteNome: contato.name,
      valor: total,
      vencimento: venceEm,
      descricao: texto,
      empresaNome: empresa?.name
    }
  );

  if (!corpo) throw new AppError("A mensagem da cobranca esta vazia.", 400);

  const canaisResultado = await enviarPelosCanais({
    alvo: {
      companyId,
      contactId: contato.id,
      contact: contato,
      referencia: `avulsa para o contato ${contato.id}`
    },
    texto: corpo,
    canais,
    contextoDoEmail: {
      empresaNome: empresa?.name,
      descricao,
      atraso: diasEmAtraso(vencimento)
    },
    whatsappId,
    userId,
    template
  });

  const diz = (r?: { ok: boolean; motivo?: string }) =>
    r ? (r.ok ? "ok" : r.motivo) : "-";

  logger.info(
    `[cobranca] avulsa sem lancamento — contato ${contato.id} ` +
      `(empresa ${companyId}) — whatsapp: ${diz(canaisResultado.whatsapp)}, ` +
      `sms: ${diz(canaisResultado.sms)}, email: ${diz(canaisResultado.email)}`
  );

  return {
    ...canaisResultado,
    // Sem lancamento nao ha o que carimbar: dizer "cobrado 1x" aqui afirmaria
    // um historico que nao existe em lugar nenhum.
    chargeCount: 0,
    lastChargedAt: null
  };
};

export default EnviarCobrancaAvulsaService;
