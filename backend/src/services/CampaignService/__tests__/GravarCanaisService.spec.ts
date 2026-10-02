/*
 * A gravacao dos canais de uma campanha.
 *
 * O que estes testes protegem e a ORDEM: validar antes de apagar. Sem ela, um
 * erro de digitacao no terceiro canal deixa a campanha SEM CANAL NENHUM — e
 * campanha sem canal dispara para o vazio, sem erro em lugar nenhum.
 */
const destroy = jest.fn();
const bulkCreate = jest.fn();

jest.mock("../../../models/CampaignChannel", () => ({
  __esModule: true,
  default: {
    destroy: (...a: any[]) => destroy(...a),
    bulkCreate: (...a: any[]) => bulkCreate(...a)
  }
}));

const findAllMidias = jest.fn();
jest.mock("../../../models/MediaAsset", () => ({
  __esModule: true,
  default: { findAll: (...a: any[]) => findAllMidias(...a) }
}));

jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: (fn: any) => fn("T") }
}));

import GravarCanaisService from "../GravarCanaisService";

describe("GravarCanaisService", () => {
  beforeEach(() => jest.clearAllMocks());

  it("grava os canais na ordem do atraso", async () => {
    await GravarCanaisService(7, [
      { channel: "email", delayMinutes: 120, subject: "Oferta", message: "oi" },
      { channel: "whatsapp", delayMinutes: 0, templateName: "interesse" },
      { channel: "sms", delayMinutes: 30, message: "promo" }
    ]);

    expect(destroy).toHaveBeenCalled();

    const gravados = bulkCreate.mock.calls[0][0];
    expect(gravados.map((c: any) => c.channel)).toEqual([
      "whatsapp",
      "sms",
      "email"
    ]);
    expect(gravados.every((c: any) => c.campaignId === 7)).toBe(true);
  });

  it("recusa ANTES de apagar", async () => {
    const erro = await GravarCanaisService(7, [
      { channel: "sms", message: "ok" },
      { channel: "email", message: "sem assunto" }
    ]).catch(e => e);

    expect(erro.message).toMatch(/assunto/i);
    // O ponto: a campanha continua com os canais que tinha.
    expect(destroy).not.toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  });

  /*
   * Um erro por vez faria a pessoa salvar tres vezes para achar os tres.
   */
  it("devolve TODOS os problemas de uma vez", async () => {
    const erro = await GravarCanaisService(7, [
      { channel: "email", message: "sem assunto" },
      { channel: "whatsapp", message: "texto livre nao serve" }
    ]).catch(e => e);

    expect(erro.message).toMatch(/assunto/i);
    expect(erro.message).toMatch(/template/i);
  });

  /*
   * `undefined` e "a tela nao mandou o campo" — edicao parcial, integracao
   * antiga. Tratar como lista vazia apagaria os canais de quem so mudou o nome
   * da campanha.
   */
  it("campo ausente nao mexe em nada", async () => {
    await GravarCanaisService(7, undefined);

    expect(destroy).not.toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  });

  it("lista vazia tira todos, e nao tenta criar nenhum", async () => {
    await GravarCanaisService(7, []);

    expect(destroy).toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  });

  describe("midia do cabecalho", () => {
    const canalComMidia = (headerMediaId: any) => [
      { channel: "whatsapp", templateName: "promo", headerMediaId }
    ];

    it("grava quando a midia e da empresa e e imagem, video ou PDF", async () => {
      findAllMidias.mockResolvedValue([{ id: 5, mediaType: "video", name: "v.mp4" }]);

      await GravarCanaisService(7, canalComMidia(5), 9);

      expect(bulkCreate.mock.calls[0][0][0].headerMediaId).toBe(5);
    });

    it("a midia e procurada DENTRO da empresa — id de outro cliente nao existe", async () => {
      findAllMidias.mockResolvedValue([]);

      const erro: any = await GravarCanaisService(7, canalComMidia(5), 9).catch(e => e);

      expect(findAllMidias.mock.calls[0][0].where.companyId).toBe(9);
      expect(erro.message).toMatch(/não existe nesta empresa/);
      expect(destroy).not.toHaveBeenCalled();
    });

    it("audio e recusado: a Meta nao aceita audio no cabecalho de template", async () => {
      findAllMidias.mockResolvedValue([{ id: 5, mediaType: "audio", name: "aviso.ogg" }]);

      const erro: any = await GravarCanaisService(7, canalComMidia(5), 9).catch(e => e);

      expect(erro.message).toMatch(/imagem, vídeo ou PDF/);
      // Valida ANTES de apagar: um erro aqui nao pode zerar os canais.
      expect(destroy).not.toHaveBeenCalled();
      expect(bulkCreate).not.toHaveBeenCalled();
    });

    it("sem midia, nao consulta a biblioteca", async () => {
      await GravarCanaisService(7, [{ channel: "whatsapp", templateName: "x" }], 9);

      expect(findAllMidias).not.toHaveBeenCalled();
    });
  });
});
