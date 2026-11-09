import {
  avisosDoCertificado,
  camposFaltando,
  cnpjValido,
  validarConfiguracaoFiscal
} from "../configuracaoFiscal";

describe("cnpjValido", () => {
  it("aceita CNPJ com máscara e dígito certo", () => {
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
  });
  it("recusa dígito errado e repetido", () => {
    expect(cnpjValido("11222333000180")).toBe(false);
    expect(cnpjValido("11111111111111")).toBe(false);
  });
});

describe("validarConfiguracaoFiscal", () => {
  it("normaliza o que veio da tela (códigos do layout da DPS)", () => {
    const { valores, erros } = validarConfiguracaoFiscal({
      ambiente: "homologacao",
      cnpj: "11.222.333/0001-81",
      codigoMunicipio: "1302603",
      simplesNacional: "3",
      regimeApuracaoSN: "1",
      regimeEspecial: "0",
      serieDps: "001",
      proximoNumeroDps: "42",
      codigoServico: "14.01.01",
      aliquotaIss: "2,5"
    });
    expect(erros).toEqual([]);
    expect(valores).toMatchObject({
      cnpj: "11222333000181",
      simplesNacional: 3,
      regimeApuracaoSN: 1,
      regimeEspecial: 0,
      serieDps: "1",
      proximoNumeroDps: 42,
      codigoServico: "140101",
      aliquotaIss: 2.5
    });
  });

  it("campo ausente não mexe no gravado", () => {
    const { valores } = validarConfiguracaoFiscal({ serieDps: "1" });
    expect(Object.keys(valores)).toEqual(["serieDps"]);
  });

  it("devolve TODOS os erros de uma vez", () => {
    const { erros } = validarConfiguracaoFiscal({
      cnpj: "123",
      codigoMunicipio: "13",
      regimeEspecial: 9,
      proximoNumeroDps: "0",
      aliquotaIss: "7"
    });
    expect(erros).toHaveLength(5);
  });

  it("regime de apuração só vale para ME/EPP", () => {
    const { valores } = validarConfiguracaoFiscal({
      simplesNacional: 2,
      regimeApuracaoSN: 1
    });
    expect(valores.regimeApuracaoSN).toBeNull();
  });

  it("regime especial em branco é 'Nenhum' (0), não erro", () => {
    expect(validarConfiguracaoFiscal({ regimeEspecial: "" }).valores.regimeEspecial).toBe(0);
  });

  it("ambiente fora da lista é recusado, nunca cai em produção", () => {
    const { valores, erros } = validarConfiguracaoFiscal({ ambiente: "prod" });
    expect(erros).toHaveLength(1);
    expect(valores.ambiente).toBeUndefined();
  });
});

describe("camposFaltando", () => {
  it("lista o que impede a emissão", () => {
    expect(camposFaltando({ simplesNacional: 3 })).toEqual(
      expect.arrayContaining([
        "CNPJ",
        "Regime de apuração do Simples Nacional",
        "Certificado digital A1"
      ])
    );
  });
  it("vazia quando está tudo lá", () => {
    expect(
      camposFaltando({
        cnpj: "1",
        inscricaoMunicipal: "1",
        codigoMunicipio: "1",
        simplesNacional: 1,
        codigoServico: "1",
        temCertificado: true
      })
    ).toEqual([]);
  });
});

describe("avisosDoCertificado", () => {
  const agora = new Date("2026-11-05T12:00:00Z");
  it("vencido e CNPJ diferente", () => {
    const avisos = avisosDoCertificado(
      { cnpj: "11222333000181", validoAte: "2026-10-01T00:00:00Z" },
      "99999999000191",
      agora
    );
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toMatch(/VENCIDO/);
  });
  it("avisa quando vence em até 30 dias", () => {
    expect(
      avisosDoCertificado({ validoAte: "2026-11-20T00:00:00Z" }, null, agora)[0]
    ).toMatch(/vence em 14/);
  });
});

describe("revisão do leiaute (2026-11-09)", () => {
  const {
    avisosDaTributacao,
    camposFaltando: falta,
    cnpjValido: cnpjOk,
    validarConfiguracaoFiscal: validar
  } = require("../configuracaoFiscal");

  it("aceita o CNPJ alfanumérico do exemplo da Receita e guarda as letras", () => {
    expect(cnpjOk("12.ABC.345/01DE-35")).toBe(true);
    expect(cnpjOk("12.ABC.345/01DE-36")).toBe(false);
    expect(validar({ cnpj: "12.abc.345/01de-35" }).valores.cnpj).toBe("12ABC34501DE35");
  });

  it("NBS tem 9 dígitos; CST 3; classificação e indicador 6", () => {
    const { erros } = validar({
      codigoNbs: "123",
      ibsCbsCst: "1",
      ibsCbsClassTrib: "12",
      ibsCbsIndOp: "1"
    });
    expect(erros).toHaveLength(4);
    expect(validar({ codigoNbs: "1.1502.20.00" }).valores.codigoNbs).toBe("115022000");
  });

  it("tipo de imunidade some quando a tributação não é imunidade", () => {
    expect(validar({ tributacaoIss: 1, tipoImunidade: 3 }).valores.tipoImunidade).toBeNull();
    expect(validar({ tributacaoIss: 2, tipoImunidade: 3 }).valores.tipoImunidade).toBe(3);
    expect(validar({ tributacaoIss: 3 }).erros).toHaveLength(1); // exportação fora
  });

  it("meio grupo de IBS/CBS é pendência", () => {
    expect(falta({ ibsCbsCst: "000" }).join()).toMatch(/IBS\/CBS/);
    expect(falta({ ibsCbsCst: "000", ibsCbsClassTrib: "000001" }).join()).not.toMatch(/IBS\/CBS/);
  });

  it("Regime Normal sem IBS/CBS avisa a partir de 01/10/2026", () => {
    expect(avisosDaTributacao({ simplesNacional: 1, codigoNbs: "1" }, "2026-09-30")).toHaveLength(0);
    expect(avisosDaTributacao({ simplesNacional: 1, codigoNbs: "1" }, "2026-10-01")[0]).toMatch(
      /desconformidade/
    );
  });
});
