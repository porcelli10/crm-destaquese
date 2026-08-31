/*
 * A prévia de uma linha do contato compartilhado, para o Painel "Ao vivo".
 *
 * Só ela existe no backend, e por um motivo: aquele painel corta o corpo em
 * 120 caracteres NO SERVIDOR, e um payload de contatos cortado no meio deixa
 * de ser JSON válido — o parser da tela recusaria e o card mostraria meio JSON.
 *
 * Os payloads são os REAIS, copiados da produção em 2026-08-28.
 */
import { resumoDeContatoNoCorpo } from "../previaDeContatoCompartilhado";

const UM = JSON.stringify([
  {
    name: {
      first_name: "Fortmaxx",
      last_name: "Elu",
      formatted_name: "Fortmaxx Elu"
    },
    phones: [
      { phone: "+55 98 9944-1111", wa_id: "559899441111", type: "Celular" }
    ],
    vcard: "QkVHSU46VkNBUkQK",
    origin: "other"
  }
]);

describe("resumoDeContatoNoCorpo", () => {
  it("resume o payload real do WhatsApp", () => {
    expect(resumoDeContatoNoCorpo(UM)).toBe("Contato: Fortmaxx Elu");
  });

  it("dois contatos entram os dois", () => {
    const corpo = JSON.stringify([
      { name: { formatted_name: "Ana" }, vcard: "x" },
      { name: { formatted_name: "Bruno" }, vcard: "x" }
    ]);

    expect(resumoDeContatoNoCorpo(corpo)).toBe("Contatos: Ana e Bruno");
  });

  it("muitos contatos viram contagem, não lista", () => {
    // Três mensagens em produção trazem 257 contatos numa mensagem só.
    const corpo = JSON.stringify(
      Array.from({ length: 257 }, (_, i) => ({
        name: { formatted_name: `C${i}` },
        vcard: "x"
      }))
    );

    expect(resumoDeContatoNoCorpo(corpo)).toBe(
      "257 contatos: C0, C1 e mais 255"
    );
  });

  it("monta o nome pelas partes quando não há formatted_name", () => {
    const corpo = JSON.stringify([
      {
        name: { first_name: "RITECH", middle_name: "Eletronicos" },
        vcard: "x"
      }
    ]);

    expect(resumoDeContatoNoCorpo(corpo)).toBe("Contato: RITECH Eletronicos");
  });

  it("sem nome nenhum, vale a organização e depois o telefone", () => {
    const porEmpresa = JSON.stringify([
      { org: { company: "Fortmaxx" }, vcard: "x" }
    ]);
    const porTelefone = JSON.stringify([
      { phones: [{ phone: "+55 62 9458-8045" }], vcard: "x" }
    ]);

    expect(resumoDeContatoNoCorpo(porEmpresa)).toBe("Contato: Fortmaxx");
    expect(resumoDeContatoNoCorpo(porTelefone)).toBe(
      "Contato: +55 62 9458-8045"
    );
  });

  describe("devolve null (e o chamador segue com o corpo cru)", () => {
    it.each([
      ["texto comum", "bom dia, tudo bem?"],
      ["texto que começa parecido", '[{"isto":"não é contato"}]'],
      ["array vazio", "[]"],
      ["objeto solto", '{"vcard":"abc"}'],
      ["vazio", ""],
      ["nulo", null],
      ["indefinido", undefined],
      ["localização", "https://maps.google.com/maps?q=-23,-46"]
    ])("%s", (_rotulo, corpo) => {
      expect(resumoDeContatoNoCorpo(corpo as any)).toBeNull();
    });

    it("payload TRUNCADO — o caso que motivou este helper existir", () => {
      /*
       * Se o corte viesse antes da tradução, é isto que chegaria ao card. O
       * `JSON.parse` falha, e falhar aqui tem de significar "siga com o corpo",
       * nunca uma exceção no meio do painel.
       */
      expect(resumoDeContatoNoCorpo(UM.slice(0, 120))).toBeNull();
    });

    it("contato sem nome, sem organização e sem telefone", () => {
      expect(resumoDeContatoNoCorpo('[{"vcard":"","origin":"other"}]')).toBeNull();
    });
  });
});
