import {
  dataHoraBrasil,
  descontoDoServico,
  escaparXml,
  idDaDps,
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

describe("utilidades", () => {
  it("escaparXml remove caractere de controle", () => {
    expect(escaparXml("a\u0001b")).toBe("ab");
  });
  it("desconto proporcional ao serviço", () => {
    expect(descontoDoServico(20, 150, 50)).toBe(15);
    expect(descontoDoServico(0, 150, 50)).toBe(0);
  });
});
