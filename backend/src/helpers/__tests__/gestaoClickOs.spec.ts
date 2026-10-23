// A O.S. completa aberta pelo agente no GestãoClick (2026-10-23, Rei do Celular).
import {
  camposParaCompletar,
  cepFormatado,
  dataDeNascimento,
  linkDaOs,
  origemDaConversa,
  precosDoModelo,
  termoDaBusca
} from "../gestaoClick";

describe("origemDaConversa", () => {
  it("a frase pronta do botão decide: site vira ADS, Instagram vira Instagram", () => {
    expect(origemDaConversa("Olá! Vim pelo site e gostaria de um orçamento", "official")).toBe("site");
    expect(origemDaConversa("Vim pelo Instagram", "official")).toBe("instagram");
    expect(origemDaConversa("oi, minha tela quebrou", "official")).toBe("whatsapp");
  });

  it("a conexão do Instagram é Instagram sem precisar de frase", () => {
    expect(origemDaConversa("oi", "instagram")).toBe("instagram");
  });

  it("sem primeira mensagem, WhatsApp", () => {
    expect(origemDaConversa(null, undefined)).toBe("whatsapp");
  });
});

describe("dataDeNascimento", () => {
  it("aceita o jeito brasileiro e o ISO", () => {
    expect(dataDeNascimento("03/08/1980")).toBe("1980-08-03");
    expect(dataDeNascimento("3-8-1980")).toBe("1980-08-03");
    expect(dataDeNascimento("1980-08-03")).toBe("1980-08-03");
    expect(dataDeNascimento("03/08/80")).toBe("1980-08-03");
  });

  it("data impossível ou futura não vai", () => {
    expect(dataDeNascimento("31/02/1990")).toBeNull();
    expect(dataDeNascimento("01/01/2999")).toBeNull();
    expect(dataDeNascimento("ontem")).toBeNull();
  });
});

describe("cepFormatado e linkDaOs", () => {
  it("CEP vai no formato 00000-000", () => {
    expect(cepFormatado("08673200")).toBe("08673-200");
    expect(cepFormatado("08673-200")).toBe("08673-200");
    expect(cepFormatado("0867")).toBeNull();
  });

  it("o PDF público da O.S. sai do hash", () => {
    expect(linkDaOs("K6vLerM")).toBe("https://gestaoclick.com/os/K6vLerM");
    expect(linkDaOs("")).toBeNull();
    expect(linkDaOs("../x")).toBeNull();
  });
});

describe("camposParaCompletar", () => {
  const novos = { cpf: "33459047801", data_nascimento: "1980-08-03", endereco: { cep: "08655-110" } };

  it("só o que a loja deixou em branco", () => {
    expect(camposParaCompletar({ cpf: "", data_nascimento: "1990-01-01", enderecos: [] }, novos)).toEqual({
      cpf: "33459047801",
      enderecos: [{ endereco: { cep: "08655-110" } }]
    });
  });

  it("cadastro de empresa (CNPJ) não ganha CPF", () => {
    expect(camposParaCompletar({ cpf: "", cnpj: "12.345.678/0001-00", data_nascimento: "x", enderecos: [{}] }, novos)).toEqual({});
  });
});

describe("precosDoModelo", () => {
  // Grafias reais do catálogo da Rei do Celular (23/10).
  const catalogo = [
    { id: "1", nome: "Frontal Samsung M12", valor_venda: "280.00", ativo: "1" },
    { id: "2", nome: "Frontal  Samsung M54 incell", valor_venda: "300.00", ativo: "1" },
    { id: "3", nome: "bateria  a35", valor_venda: "180.00", ativo: "1" },
    { id: "4", nome: "Frontal iPhone 13", valor_venda: "450.00", ativo: "1" },
    { id: "5", nome: "Frontal iPhone 13 Pro Max", valor_venda: "900.00", ativo: "1" },
    { id: "6", nome: "Frontal iPhone 13 OLED", valor_venda: "650.00", ativo: "1" },
    { id: "7", nome: "Capa iPhone 13", valor_venda: "40.00", ativo: "1" },
    { id: "8", nome: "Frontal Moto G84 5G", valor_venda: "320.00", ativo: "1" },
    { id: "9", nome: "Frontal iPhone 13", valor_venda: "0.00", ativo: "1" },
    { id: "10", nome: "Camera Frontal iPhone 13", valor_venda: "340.00", ativo: "1" }
  ];

  it("a peça do modelo, com as qualidades que houver; sem as variantes Pro/Max", () => {
    expect(precosDoModelo(catalogo, "iPhone 13", "tela").map(p => p.id)).toEqual(["4", "6"]);
  });

  it("marca no pedido não atrapalha", () => {
    expect(precosDoModelo(catalogo, "Samsung Galaxy M12", "tela")).toEqual([
      { id: "1", nome: "Frontal Samsung M12", valor: 280 }
    ]);
    expect(precosDoModelo(catalogo, "Moto G84", "tela").map(p => p.id)).toEqual(["8"]);
  });

  it("bateria só casa bateria; acessório nunca vira preço de reparo", () => {
    expect(precosDoModelo(catalogo, "a35", "bateria").map(p => p.id)).toEqual(["3"]);
    expect(precosDoModelo(catalogo, "a35", "tela")).toEqual([]);
  });

  it("o termo da busca é o token com número", () => {
    expect(termoDaBusca("iPhone 13")).toBe("13");
    expect(termoDaBusca("Samsung Galaxy A54")).toBe("a54");
    expect(termoDaBusca("")).toBeNull();
  });
});
