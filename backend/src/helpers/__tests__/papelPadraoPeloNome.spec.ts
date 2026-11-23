import { papelPadraoPeloNome } from "../papelDaColuna";

describe("papelPadraoPeloNome", () => {
  it("Fechado e Serviço finalizado nascem como fechamento, em qualquer grafia", () => {
    for (const nome of ["Fechado", "FECHADO", " fechado ", "Serviço finalizado", "SERVIÇO  FINALIZADO", "Servico finalizado"]) {
      expect(papelPadraoPeloNome(nome)).toBe("closed");
    }
  });

  it("nome que só contém a palavra não entra (o regex do relatório cuida dele)", () => {
    for (const nome of ["Fechado sem sucesso", "Não fechado", "Serviço finalizado - Jupi", "Finalizado", "Agendado", "", null]) {
      expect(papelPadraoPeloNome(nome)).toBeNull();
    }
  });
});
