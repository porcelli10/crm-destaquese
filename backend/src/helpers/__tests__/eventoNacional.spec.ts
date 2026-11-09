import {
  idDoPedidoDeEvento,
  montarPedidoDeCancelamento,
  validarCancelamento
} from "../eventoNacional";
import { classificarEvento } from "../../services/FiscalServices/sefinNacional";

const CHAVE = "1".repeat(50);

describe("pedido de cancelamento", () => {
  it("Id = PRE + chave + 101101 (59 caracteres, o pattern do XSD)", () => {
    const id = idDoPedidoDeEvento(CHAVE, "101101");
    expect(id).toBe(`PRE${CHAVE}101101`);
    expect(id).toHaveLength(59);
  });

  it("monta o evento com motivo e justificativa escapada", () => {
    const { xml } = montarPedidoDeCancelamento({
      ambiente: "homologacao",
      chaveAcesso: CHAVE,
      cnpjAutor: "11.222.333/0001-81",
      codigoMotivo: 1,
      justificativa: "Valor errado & cliente pediu",
      quando: new Date("2026-11-05T15:00:00Z")
    });
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE}101101">`);
    expect(xml).not.toContain("nPedRegEvento");
    // homologação já é NT 009
    expect(xml).toContain('versao="1.01"');
    expect(xml).toContain("<tpAmb>2</tpAmb>");
    expect(xml).toContain("<CNPJAutor>11222333000181</CNPJAutor>");
    expect(xml).toContain("<cMotivo>1</cMotivo>");
    expect(xml).toContain("<xMotivo>Valor errado &amp; cliente pediu</xMotivo>");
    expect(xml).toContain("<dhEvento>2026-11-05T12:00:00-03:00</dhEvento>");
  });

  it("valida motivo e o mínimo de 15 caracteres", () => {
    expect(validarCancelamento(5, "x".repeat(20))).toMatch(/motivo/);
    expect(validarCancelamento(1, "curto")).toMatch(/15 caracteres/);
    expect(validarCancelamento(2, "Serviço não foi feito")).toBeNull();
  });
});

describe("classificarEvento", () => {
  it("2xx é registrado", () => {
    expect(classificarEvento(201, {}).tipo).toBe("registrado");
  });
  it("evento já registrado é SUCESSO (reenvio de cancelamento que chegou)", () => {
    expect(
      classificarEvento(400, { erros: [{ descricao: "Evento já registrado para a NFS-e" }] }).tipo
    ).toBe("registrado");
  });
  it("prazo vencido é recusa, com o motivo", () => {
    const r: any = classificarEvento(400, {
      erros: [{ codigo: "E1", descricao: "Prazo de cancelamento expirado" }]
    });
    expect(r.tipo).toBe("rejeitado");
    expect(r.motivo).toMatch(/Prazo/);
  });
  it("5xx é incerto", () => {
    expect(classificarEvento(502, {}).tipo).toBe("incerto");
  });
});
