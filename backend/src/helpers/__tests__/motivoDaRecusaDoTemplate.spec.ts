import { motivoDaRecusaDoTemplate } from "../motivoDaRecusaDoTemplate";

const meta = (error: any) => ({ response: { data: { error } } });

describe("motivoDaRecusaDoTemplate", () => {
  it("traduz o subcódigo conhecido (o caso real do carrossel)", () => {
    expect(
      motivoDaRecusaDoTemplate(
        meta({
          message: "Invalid parameter",
          error_subcode: 2388293,
          error_user_title: "Params Words Ratio Exceeds Limit"
        })
      )
    ).toMatch(/variáveis demais/);
  });

  it("card de carrossel sem botão (o caso da HQZ)", () => {
    expect(
      motivoDaRecusaDoTemplate(meta({ message: "Invalid parameter", error_subcode: 2388312 }))
    ).toMatch(/pelo menos um botão/);
  });

  it("subcódigo desconhecido mostra o texto da Meta, e não o 'Invalid parameter'", () => {
    const r = motivoDaRecusaDoTemplate(
      meta({ message: "Invalid parameter", error_subcode: 1, error_user_title: "X", error_user_msg: "Y" })
    );
    expect(r).toBe("A Meta recusou o template: X — Y");
  });

  it("sem detalhe nenhum cai na mensagem da Meta e depois na genérica", () => {
    expect(motivoDaRecusaDoTemplate(meta({ message: "Invalid parameter" }))).toBe("Invalid parameter");
    expect(motivoDaRecusaDoTemplate({ response: { data: { message: "hub" } } })).toBe("hub");
    expect(motivoDaRecusaDoTemplate(new Error("x"))).toBe("Não foi possível criar o template");
  });
});
