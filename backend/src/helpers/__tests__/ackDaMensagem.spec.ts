import { deveAplicarAck } from "../ackDaMensagem";

describe("deveAplicarAck", () => {
  it("deixa o progresso normal andar", () => {
    expect(deveAplicarAck(1, 2)).toBe(true); // pendente -> enviada
    expect(deveAplicarAck(2, 3)).toBe(true); // enviada -> entregue
    expect(deveAplicarAck(3, 4)).toBe(true); // entregue -> lida
  });

  it("ignora status atrasado que voltaria no tempo", () => {
    expect(deveAplicarAck(3, 2)).toBe(false);
    expect(deveAplicarAck(4, 3)).toBe(false);
    expect(deveAplicarAck(2, 2)).toBe(false);
  });

  /*
   * O caso que ficou meses invisível: a mensagem nasce em 1, a Meta aceita o
   * POST e recusa depois, por webhook, com failed -> 0. Com `>` puro, zero
   * nunca passa e o reloginho fica para sempre.
   */
  it("APLICA a falha, que é menor que qualquer progresso", () => {
    expect(deveAplicarAck(1, 0)).toBe(true); // era o bug: ficava no reloginho
    expect(deveAplicarAck(2, 0)).toBe(true);
    expect(deveAplicarAck(3, 0)).toBe(true);
    expect(deveAplicarAck(4, 0)).toBe(true);
  });

  it("não repete a falha que já está gravada", () => {
    expect(deveAplicarAck(0, 0)).toBe(false);
  });

  it("falha é terminal: status posterior não a desfaz", () => {
    // A Meta reenvia webhook, e um `delivered` atrasado apagaria o vermelho.
    expect(deveAplicarAck(0, 2)).toBe(false);
    expect(deveAplicarAck(0, 3)).toBe(false);
    expect(deveAplicarAck(0, 4)).toBe(false);
  });
});
