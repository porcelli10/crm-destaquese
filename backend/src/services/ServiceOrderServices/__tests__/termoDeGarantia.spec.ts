const findOne = jest.fn();
const create = jest.fn();

jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: {
    findOne: (...a: any[]) => findOne(...a),
    create: (...a: any[]) => create(...a)
  }
}));

import {
  salvarTermoDeGarantia,
  termoParaTela,
  termoDeGarantia,
  TERMO_PADRAO,
  LIMITE_DO_TERMO
} from "../serviceOrderChecklist";

const linha = (value: string) => ({
  value,
  update: jest.fn(),
  destroy: jest.fn()
});

beforeEach(() => jest.clearAllMocks());

describe("termo de garantia da O.S.", () => {
  it("sem linha vale o padrão, e a tela diz isso", async () => {
    findOne.mockResolvedValue(null);
    expect(await termoDeGarantia(1)).toBe(TERMO_PADRAO);
    expect(await termoParaTela(1)).toMatchObject({
      texto: TERMO_PADRAO,
      usandoPadrao: true,
      desligado: false
    });
  });

  it("grava texto próprio, sem as pontas e com quebra de linha normalizada", async () => {
    findOne.mockResolvedValue(null);
    await salvarTermoDeGarantia(1, { texto: "  Linha 1\r\nLinha 2  ", imprimir: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: 1, key: "serviceOrderWarrantyTerms", value: "Linha 1\nLinha 2" })
    );
  });

  it("atualiza a linha que já existe", async () => {
    const l = linha("antigo");
    findOne.mockResolvedValue(l);
    await salvarTermoDeGarantia(1, { texto: "novo" });
    expect(l.update).toHaveBeenCalledWith({ value: "novo" });
  });

  it("texto igual ao padrão ou vazio apaga a linha (não congela uma cópia)", async () => {
    const l = linha("antigo");
    findOne.mockResolvedValue(l);
    await salvarTermoDeGarantia(1, { texto: TERMO_PADRAO });
    await salvarTermoDeGarantia(1, { texto: "   " });
    expect(l.destroy).toHaveBeenCalledTimes(2);
    expect(create).not.toHaveBeenCalled();
  });

  it("imprimir false grava off e o PDF sai sem termo", async () => {
    findOne.mockResolvedValue(null);
    await salvarTermoDeGarantia(1, { texto: "qualquer", imprimir: false });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ value: "off" }));
    findOne.mockResolvedValue(linha("off"));
    expect(await termoDeGarantia(1)).toBe("");
    expect((await termoParaTela(1)).desligado).toBe(true);
  });

  it("'off' digitado como texto não desliga por acidente", async () => {
    findOne.mockResolvedValue(null);
    await salvarTermoDeGarantia(1, { texto: "off" });
    expect(create).not.toHaveBeenCalled();
  });

  it("acima do teto é recusado, não cortado", async () => {
    findOne.mockResolvedValue(null);
    await expect(
      salvarTermoDeGarantia(1, { texto: "a".repeat(LIMITE_DO_TERMO + 1) })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(create).not.toHaveBeenCalled();
  });
});
