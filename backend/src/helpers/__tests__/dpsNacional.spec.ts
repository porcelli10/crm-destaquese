import {
  dataHoraBrasil,
  descontoDoServico,
  escaparXml,
  idDaDps,
  leiauteDaDps,
  limparCnpj,
  montarDps
} from "../dpsNacional";

const base = {
  ambiente: "homologacao" as const,
  emitidaEm: new Date("2026-11-05T02:30:00Z"),
  serie: "1",
  numero: 42,
  prestador: {
    cnpj: "11222333000181",
    inscricaoMunicipal: "12345",
    codigoMunicipio: "1302603",
    simplesNacional: 3,
    regimeApuracaoSN: 1,
    regimeEspecial: 0
  },
  tomador: {
    documento: "52998224725",
    nome: "Maria & Filhos <Ltda>",
    email: "maria@x.com",
    telefone: "(92) 99123-4567",
    endereco: {
      cep: "69005010",
      codigoMunicipio: "1302603",
      rua: "Rua Barroso",
      numero: "120",
      bairro: "Centro"
    }
  },
  servico: {
    codigoTributacaoNacional: "140101",
    descricao: "Troca de tela",
    valor: 150,
    desconto: 10,
    aliquotaIss: 2
  }
};

describe("idDaDps", () => {
  it("tem 45 caracteres no formato do leiaute", () => {
    const id = idDaDps("1302603", "11222333000181", "1", 42);
    expect(id).toHaveLength(45);
    expect(id.startsWith("DPS1302603211222333000181")).toBe(true);
    expect(id).toBe("DPS130260321122233300018100001000000000000042");
  });
});

describe("dataHoraBrasil", () => {
  it("02:30 UTC é 23:30 do dia anterior no Brasil", () => {
    expect(dataHoraBrasil(new Date("2026-11-05T02:30:00Z"))).toBe("2026-11-04T23:30:00-03:00");
  });
});

describe("montarDps", () => {
  const { id, xml } = montarDps(base);

  it("o Id do infDPS é o calculado", () => {
    expect(xml).toContain(`<infDPS Id="${id}">`);
  });
  it("homologação é tpAmb 2; data no fuso do Brasil", () => {
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(xml).toContain("<dCompet>2026-11-04</dCompet>");
  });
  it("regime do Simples com o código da tela", () => {
    expect(xml).toContain(
      "<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>"
    );
  });
  it("escapa o nome do tomador", () => {
    expect(xml).toContain("<xNome>Maria &amp; Filhos &lt;Ltda&gt;</xNome>");
  });
  it("valor, desconto e alíquota", () => {
    expect(xml).toContain("<vServ>150.00</vServ>");
    expect(xml).toContain("<vDescIncond>10.00</vDescIncond>");
    expect(xml).toContain("<pAliq>2.00</pAliq>");
  });
  it("sem documento, o tomador fica de fora inteiro", () => {
    const sem = montarDps({ ...base, tomador: { ...base.tomador, documento: null } }).xml;
    expect(sem).not.toContain("<toma>");
  });
  it("MEI não leva regime de apuração nem alíquota", () => {
    const mei = montarDps({
      ...base,
      prestador: { ...base.prestador, simplesNacional: 2 }
    }).xml;
    expect(mei).not.toContain("regApTribSN");
    expect(mei).not.toContain("pAliq");
  });
});

describe("leiaute (NT 004 × NT 009)", () => {
  it("homologação é sempre NT 009 (produção restrita desde 20/10/2026)", () => {
    expect(leiauteDaDps("homologacao", new Date("2026-11-09T12:00:00Z"))).toBe("nt009");
  });
  it("produção vira NT 009 em 01/12/2026, meia-noite do Brasil", () => {
    expect(leiauteDaDps("producao", new Date("2026-12-01T02:59:59Z"))).toBe("nt004");
    expect(leiauteDaDps("producao", new Date("2026-12-01T03:00:00Z"))).toBe("nt009");
  });

  const nt009 = montarDps({ ...base, servico: { ...base.servico, codigoNbs: "115022000" } });
  const nt004 = montarDps({
    ...base,
    leiaute: "nt004",
    servico: { ...base.servico, codigoNbs: "115022000" }
  });

  it("NT 009: versao 1.01 e finNFSe logo depois de tpEmit", () => {
    expect(nt009.leiaute).toBe("nt009");
    expect(nt009.xml).toContain('versao="1.01"');
    expect(nt009.xml).toContain("<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>");
  });
  it("NT 004: versao 1.00 e sem finNFSe", () => {
    expect(nt004.xml).toContain('versao="1.00"');
    expect(nt004.xml).not.toContain("finNFSe");
  });
  it("cNBS antes da descrição no 1.01, depois no 1.00 (ordem do XSD)", () => {
    expect(nt009.xml).toMatch(/<cNBS>115022000<\/cNBS><xDescServ>/);
    expect(nt004.xml).toMatch(/<\/xDescServ><cNBS>115022000<\/cNBS>/);
  });
  it("tpRetISSQN antes de pAliq no 1.01, depois no 1.00 (ordem do XSD)", () => {
    expect(nt009.xml).toContain("<tpRetISSQN>1</tpRetISSQN><pAliq>2.00</pAliq>");
    expect(nt004.xml).toContain("<pAliq>2.00</pAliq><tpRetISSQN>1</tpRetISSQN>");
  });
});

describe("tributos", () => {
  it("sem percentual do Simples: indTotTrib = 0", () => {
    expect(montarDps(base).xml).toContain("<totTrib><indTotTrib>0</indTotTrib></totTrib>");
  });
  it("com percentual do Simples: pTotTribSN (Lei 12.741)", () => {
    const xml = montarDps({ ...base, tributos: { percentualTributosSN: 6 } }).xml;
    expect(xml).toContain("<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>");
  });
  it("ISS retido só com tomador EMPRESA", () => {
    const pf = montarDps({ ...base, tributos: { issRetidoPeloTomador: true } }).xml;
    expect(pf).toContain("<tpRetISSQN>1</tpRetISSQN>");
    const pj = montarDps({
      ...base,
      tomador: { ...base.tomador, documento: "11222333000181" },
      tributos: { issRetidoPeloTomador: true }
    }).xml;
    expect(pj).toContain("<tpRetISSQN>2</tpRetISSQN>");
  });
  it("imunidade: tribISSQN 2, tipo informado e sem alíquota", () => {
    const xml = montarDps({ ...base, tributos: { tributacaoIss: 2, tipoImunidade: 3 } }).xml;
    expect(xml).toContain("<tribISSQN>2</tribISSQN><tpImunidade>3</tpImunidade>");
    expect(xml).not.toContain("pAliq");
  });
  it("IBS/CBS: só com CST e classificação, e só no 1.01", () => {
    const ibsCbs = { cst: "000", classTrib: "000001", indOp: "030101" };
    const xml = montarDps({ ...base, tributos: { ibsCbs } }).xml;
    expect(xml).toContain(
      "<IBSCBS><indFinal>1</indFinal><cIndOp>030101</cIndOp><indDest>0</indDest>" +
        "<valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS></infDPS>"
    );
    expect(montarDps({ ...base, leiaute: "nt004", tributos: { ibsCbs } }).xml).not.toContain(
      "IBSCBS"
    );
    expect(
      montarDps({ ...base, tributos: { ibsCbs: { cst: "000", classTrib: "" } } }).xml
    ).not.toContain("IBSCBS");
  });
  it("tomador empresa não é consumo final (indFinal 0)", () => {
    const xml = montarDps({
      ...base,
      tomador: { ...base.tomador, documento: "11222333000181" },
      tributos: { ibsCbs: { cst: "000", classTrib: "000001" } }
    }).xml;
    expect(xml).toContain("<indFinal>0</indFinal>");
  });
});

describe("CNPJ alfanumérico", () => {
  it("guarda as letras (o schema aceita [0-9A-Z]{14})", () => {
    expect(limparCnpj("12.ABC.345/01DE-35")).toBe("12ABC34501DE35");
    expect(idDaDps("1302603", "12ABC34501DE35", "1", 1)).toContain("212ABC34501DE35");
  });
});

describe("utilidades", () => {
  it("escaparXml remove caractere de controle", () => {
    expect(escaparXml("a\u0001b")).toBe("ab");
  });
  it("desconto proporcional ao serviço", () => {
    expect(descontoDoServico(20, 150, 50)).toBe(15);
    expect(descontoDoServico(0, 150, 50)).toBe(0);
  });
});
