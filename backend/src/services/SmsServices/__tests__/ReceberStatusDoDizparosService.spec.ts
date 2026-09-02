/*
 * O webhook de status do Dizparos.
 *
 * Os testes que justificam o arquivo são três, e cada um cobre um jeito
 * diferente de o status MENTIR na tela:
 *
 * 1. **A empresa entra na BUSCA.** Sem isso, um token vazado escreveria
 *    status na mensagem de outro cliente do CRM.
 * 2. **Falha vence e é terminal.** Os eventos chegam fora de ordem e o
 *    provedor reenvia — um "enviado" atrasado apagaria o vermelho.
 * 3. **A resposta do destinatário não vira "entregue".** Quem respondeu
 *    obviamente recebeu, mas afirmar entrega a partir disso escreveria uma
 *    confirmação de operadora que a operadora não deu.
 */
jest.mock("../../../models/SmsMessage", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import ReceberStatusDoDizparosService, {
  referenciaDoEvento
} from "../ReceberStatusDoDizparosService";
import SmsMessage from "../../../models/SmsMessage";

const mock = (fn: any) => fn as jest.Mock;

const linha = (dados: any = {}) => ({
  id: 7,
  number: "5511999999999",
  status: "aceito",
  lastEventId: null,
  update: jest.fn(),
  ...dados
});

const evento = (dados: any = {}) => ({
  webhook_event_id: "sms_evt_hkuo12bn11",
  type: 2002,
  type_description: "delivered",
  attempts: 1,
  data: { fullphone: "+5511999999999", reference: "sms_msg_gewg54g65e" },
  ...dados
});

describe("referenciaDoEvento", () => {
  /*
   * A MESMA coisa tem dois nomes: o webhook de status manda `reference`, o de
   * resposta manda `sms_msg_id` — descrito na doc deles como "ID de
   * referência da mensagem original". Ler só um perderia metade dos eventos.
   */
  it("aceita os dois nomes que o provedor usa", () => {
    expect(referenciaDoEvento({ reference: "sms_msg_a" })).toBe("sms_msg_a");
    expect(referenciaDoEvento({ sms_msg_id: "sms_msg_b" })).toBe("sms_msg_b");
    expect(referenciaDoEvento({})).toBe("");
  });
});

describe("ReceberStatusDoDizparosService", () => {
  it("aplica o status e guarda o código cru do provedor", async () => {
    const m = linha();
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento()
    });

    expect(r.verdito).toBe("aplicado");
    expect(r.status).toBe("entregue");

    const gravado = m.update.mock.calls[0][0];
    expect(gravado.status).toBe("entregue");
    // O número cru fica: a nossa escala colapsa de propósito coisas que ele
    // separa, e quem depura precisa do código.
    expect(gravado.statusCode).toBe(2002);
    expect(gravado.statusDetail).toBe("Entregue");
    expect(gravado.lastEventId).toBe("sms_evt_hkuo12bn11");
    expect(gravado.statusAt).toBeInstanceOf(Date);
  });

  /*
   * O `companyId` no WHERE, e não numa conferência depois. É a diferença
   * entre um token vazado não conseguir nada e conseguir escrever status na
   * conta de outro cliente do CRM.
   */
  it("procura a mensagem DENTRO da empresa do token", async () => {
    mock(SmsMessage.findOne).mockResolvedValue(linha());

    await ReceberStatusDoDizparosService({ companyId: 21, payload: evento() });

    expect(mock(SmsMessage.findOne).mock.calls[0][0].where).toEqual({
      companyId: 21,
      reference: "sms_msg_gewg54g65e"
    });
  });

  it("a recusa de validação (família 1000) vira rejeitado, com o motivo", async () => {
    const m = linha({ status: "enviado" });
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento({
        type: 1004,
        type_description: "blacklist",
        data: { reference: "sms_msg_gewg54g65e" }
      })
    });

    expect(r.status).toBe("rejeitado");
    expect(m.update.mock.calls[0][0].statusDetail).toBe("Lista negra");
    expect(m.update.mock.calls[0][0].statusCode).toBe(1004);
  });

  /*
   * A falha chega DEPOIS do "enviado" — o provedor aceita, avisa que enviou,
   * e só então a operadora recusa.
   */
  it("falha vence um status mais avançado", async () => {
    const m = linha({ status: "entregue" });
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento({ type: 2003, type_description: "not_delivered" })
    });

    expect(r.verdito).toBe("aplicado");
    expect(r.status).toBe("nao_entregue");
  });

  it("e nada desfaz a falha depois", async () => {
    const m = linha({ status: "nao_entregue" });
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento({ type: 2002 })
    });

    expect(r.verdito).toBe("regressivo");
    expect(m.update).not.toHaveBeenCalled();
  });

  /*
   * "Webhooks com falha serão reprocessados até 3 vezes com intervalos de 5
   * minutos" — está na documentação deles. O mesmo evento volta.
   */
  it("reenvio do mesmo evento não escreve nada", async () => {
    const m = linha({ status: "enviado", lastEventId: "sms_evt_hkuo12bn11" });
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento()
    });

    expect(r.verdito).toBe("repetido");
    expect(m.update).not.toHaveBeenCalled();
  });

  /*
   * Caso NORMAL, não erro: a conta é do cliente, e ele manda SMS pelo painel
   * do provedor também. Tratar como falha faria o endereço responder 5xx e o
   * provedor reenviar três vezes um evento que nunca vai ter dono.
   */
  it("status de mensagem que o CRM não enviou é ignorado, sem erro", async () => {
    mock(SmsMessage.findOne).mockResolvedValue(null);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento()
    });

    expect(r.verdito).toBe("mensagem_desconhecida");
  });

  it("guarda a resposta do destinatário SEM tocar no status de entrega", async () => {
    const m = linha({ status: "enviado" });
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: {
        webhook_event_id: "sms_evt_reply123",
        type: 3000,
        type_description: "reply",
        data: {
          fullphone: "+5511777777777",
          sms_msg_id: "sms_msg_reply456",
          message: "Recebeu o orcamento?",
          reply: "Recebi sim, obrigado!"
        }
      }
    });

    expect(r.verdito).toBe("resposta");

    const gravado = m.update.mock.calls[0][0];
    expect(gravado.reply).toBe("Recebi sim, obrigado!");
    expect(gravado.repliedAt).toBeInstanceOf(Date);
    // Afirmar "entregue" aqui inventaria uma confirmação de operadora.
    expect(gravado.status).toBeUndefined();
  });

  /*
   * O tipo 5000 não traz referência nenhuma e fala de campanha cadastrada no
   * painel DELES, não dos envios que o CRM faz por API. Não há dono possível.
   */
  it("a recusa por homologação não procura mensagem nenhuma", async () => {
    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: {
        webhook_event_id: "sms_evt_reject789",
        type: 5000,
        type_description: "rejected_by_homologation",
        data: { message: "Campaign rejected for not meeting criteria" }
      }
    });

    expect(r.verdito).toBe("homologacao");
    expect(SmsMessage.findOne).not.toHaveBeenCalled();
  });

  it("evento sem referência não vira busca no banco", async () => {
    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento({ data: { fullphone: "+5511999999999" } })
    });

    expect(r.verdito).toBe("sem_referencia");
    expect(SmsMessage.findOne).not.toHaveBeenCalled();
  });

  /*
   * Tipo novo não vira status inventado. O provedor pode acrescentar códigos,
   * e chutar um deles carimbaria "entregue" numa mensagem que não foi.
   */
  it("tipo desconhecido não escreve nada", async () => {
    const m = linha();
    mock(SmsMessage.findOne).mockResolvedValue(m);

    const r = await ReceberStatusDoDizparosService({
      companyId: 21,
      payload: evento({ type: 2999, type_description: "quantum_delivered" })
    });

    expect(r.verdito).toBe("tipo_desconhecido");
    expect(m.update).not.toHaveBeenCalled();
  });
});
