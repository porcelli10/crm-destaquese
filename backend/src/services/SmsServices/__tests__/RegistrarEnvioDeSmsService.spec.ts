/*
 * A linha do SMS que saiu.
 *
 * O teste que justifica o arquivo é o último: este serviço roda DEPOIS de a
 * mensagem já ter sido entregue ao provedor — e possivelmente cobrada. Um erro
 * ao ANOTAR não pode virar "falha no envio", senão a campanha estorna saldo e
 * o atendente reenvia, mandando duas.
 */
jest.mock("../../../models/SmsMessage", () => ({
  __esModule: true,
  default: { create: jest.fn() }
}));

import RegistrarEnvioDeSmsService from "../RegistrarEnvioDeSmsService";
import SmsMessage from "../../../models/SmsMessage";

const mock = (fn: any) => fn as jest.Mock;

const base = {
  companyId: 21,
  provider: "dizparos",
  numero: "5511999998888",
  texto: "seu orcamento esta pronto",
  segmentos: 1
};

describe("RegistrarEnvioDeSmsService", () => {
  it("grava a referência do provedor, que é o que amarra o status depois", async () => {
    mock(SmsMessage.create).mockResolvedValue({ id: 1 });

    await RegistrarEnvioDeSmsService({
      ...base,
      reference: "sms_msg_abc",
      campaignId: 9,
      origem: "cobranca"
    });

    const gravado = mock(SmsMessage.create).mock.calls[0][0];
    expect(gravado.reference).toBe("sms_msg_abc");
    expect(gravado.status).toBe("aceito");
    expect(gravado.campaignId).toBe(9);
    expect(gravado.origin).toBe("cobranca");
  });

  /*
   * A Comtele nova não devolve id nenhum (`object` vem nulo), e o índice
   * único é parcial: ele ignora NULOS, mas trataria dois `""` como repetidos
   * — e o segundo envio da empresa falharia ao gravar.
   */
  it("referência vazia vira NULO, nunca string vazia", async () => {
    mock(SmsMessage.create).mockResolvedValue({ id: 1 });

    await RegistrarEnvioDeSmsService({ ...base, reference: "" });
    expect(mock(SmsMessage.create).mock.calls[0][0].reference).toBeNull();

    await RegistrarEnvioDeSmsService({ ...base, reference: "   " });
    expect(mock(SmsMessage.create).mock.calls[1][0].reference).toBeNull();

    await RegistrarEnvioDeSmsService(base);
    expect(mock(SmsMessage.create).mock.calls[2][0].reference).toBeNull();
  });

  /*
   * `statusAt` nulo é uma AFIRMAÇÃO: nenhum evento do provedor chegou ainda.
   * Carimbar a hora daqui faria a tela dizer "status atualizado agora" sobre
   * um status que é só o nosso palpite.
   */
  it("não carimba hora de status no envio", async () => {
    mock(SmsMessage.create).mockResolvedValue({ id: 1 });

    await RegistrarEnvioDeSmsService(base);

    expect(mock(SmsMessage.create).mock.calls[0][0].statusAt).toBeUndefined();
  });

  /*
   * A mensagem JÁ saiu quando isto roda. Se lançasse, o `SendSmsService`
   * devolveria falha para um envio que deu certo.
   */
  it("NUNCA lança: falha ao gravar devolve nulo", async () => {
    mock(SmsMessage.create).mockRejectedValue(new Error("banco fora"));

    await expect(RegistrarEnvioDeSmsService(base)).resolves.toBeNull();
  });
});
