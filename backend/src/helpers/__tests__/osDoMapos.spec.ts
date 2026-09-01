import {
  ehDoTelefone,
  numeroDaOs,
  osParaOAgente
} from "../osDoMapos";

describe("numeroDaOs", () => {
  it("entende como o cliente escreve", () => {
    expect(numeroDaOs("386")).toBe(386);
    expect(numeroDaOs("OS 386")).toBe(386);
    expect(numeroDaOs("#386")).toBe(386);
    expect(numeroDaOs("os-386")).toBe(386);
    expect(numeroDaOs(386)).toBe(386);
  });

  it("recusa o que não é número", () => {
    expect(numeroDaOs("")).toBeNull();
    expect(numeroDaOs("minha ordem")).toBeNull();
    expect(numeroDaOs(null)).toBeNull();
    expect(numeroDaOs("0")).toBeNull();
  });
});

/*
 * A regra mais importante do módulo.
 *
 * Os números de O.S. são sequenciais: sem esta conferência, qualquer pessoa
 * digita "382" no WhatsApp da loja e recebe o aparelho, o defeito e o valor de
 * um cliente que não é ela.
 */
describe("ehDoTelefone", () => {
  it("o dono reconhece a própria O.S.", () => {
    expect(ehDoTelefone("5532998231576", "5532998231576")).toBe(true);
  });

  /*
   * Os dois lados gravam como quiseram: o MapOS guarda com o nono dígito e o
   * contato do CRM pode estar sem — é o mesmo defeito que já obrigou a mesclar
   * 43 contatos à mão em 2026-07-17.
   */
  it("as duas grafias do 9º dígito são a mesma pessoa", () => {
    expect(ehDoTelefone("5532998231576", "553298231576")).toBe(true);
    expect(ehDoTelefone("553298231576", "5532998231576")).toBe(true);
  });

  it("máscara e espaço não atrapalham", () => {
    expect(ehDoTelefone("(32) 99823-1576", "5532998231576")).toBe(true);
  });

  it("OUTRA pessoa não recebe a O.S.", () => {
    expect(ehDoTelefone("5532998231576", "5531988887777")).toBe(false);
  });

  /*
   * O.S. sem telefone cadastrado não pode virar "de todo mundo": sem dono
   * conhecido, ninguém é o dono.
   */
  it("sem telefone dos dois lados, é NÃO", () => {
    expect(ehDoTelefone("", "5532998231576")).toBe(false);
    expect(ehDoTelefone("5532998231576", "")).toBe(false);
    expect(ehDoTelefone(null, null)).toBe(false);
  });
});

describe("osParaOAgente", () => {
  const cru = {
    idOs: "386",
    status: "Andamento",
    descricaoProduto: "Notebook Dell",
    dataInicial: "2026-09-01 16:17:00",
    prazo: "2026-09-16 16:17:00",
    conclusao: null,
    dataFinal: null,
    valorTotal: "250.00",
    // tudo daqui para baixo NÃO pode sair
    laudoTecnico: "placa oxidada, cliente não aprovou",
    anotacoes_reservadas: "cliente reclamão",
    observacoes: "avisar o Douglas",
    custo_terceirizado: "80.00",
    custo_venda: "120.00",
    nomeCliente: "FULANO DE TAL",
    wppCliente: "5532998231576",
    clientes_id: "268"
  };

  it("devolve o que o cliente precisa saber", () => {
    const r = osParaOAgente(cru);

    expect(r).toEqual({
      numero: 386,
      status: "Andamento",
      equipamento: "Notebook Dell",
      aberturaEm: "2026-09-01 16:17:00",
      prazoEm: "2026-09-16 16:17:00",
      conclusaoEm: null,
      valorTotal: 250
    });
  });

  /*
   * A resposta é montada por INCLUSÃO. Este teste é a trava: se alguém trocar
   * por "devolve o registro e apaga o que não deve", uma coluna nova do lado
   * deles passa a sair pela rota do agente sem ninguém notar.
   */
  it("NÃO deixa escapar nada interno da loja", () => {
    const texto = JSON.stringify(osParaOAgente(cru));

    for (const proibido of [
      "laudo",
      "oxidada",
      "reclamão",
      "Douglas",
      "custo",
      "80.00",
      "120.00",
      "FULANO",
      "5532998231576",
      "268"
    ]) {
      expect(texto).not.toContain(proibido);
    }
  });

  it("valor ausente é null, nunca zero", () => {
    // Zero afirmaria um orçamento de graça; ausente é "ainda não orçado".
    expect(osParaOAgente({ ...cru, valorTotal: null }).valorTotal).toBeNull();
  });

  it("a conclusão cai para dataFinal quando não há conclusao", () => {
    const r = osParaOAgente({ ...cru, conclusao: null, dataFinal: "2026-09-10" });
    expect(r.conclusaoEm).toBe("2026-09-10");
  });
});
