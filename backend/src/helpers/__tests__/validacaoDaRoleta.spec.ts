import {
  ehCelularBrasileiroCompleto,
  ehEmailValido
} from "../numeroBrasileiro";

describe("ehCelularBrasileiroCompleto", () => {
  it.each([
    "11999990000",
    "5511999990000",
    "(11) 99999-0000",
    "+55 21 98888-7777"
  ])("aceita celular completo %s", n => {
    expect(ehCelularBrasileiroCompleto(n)).toBe(true);
  });

  it.each([
    ["", "vazio"],
    ["1199999000", "10 dígitos (sem o 9)"],
    ["119999900001", "12 dígitos"],
    ["11899990000", "sem o 9 na frente"],
    ["01999990000", "DDD com zero"],
    ["551199999000", "55 + 10 dígitos"],
    ["17 dígitos ig 12345678901234567", "IGSID"]
  ])("recusa %s (%s)", n => {
    expect(ehCelularBrasileiroCompleto(n)).toBe(false);
  });
});

describe("ehEmailValido", () => {
  it.each(["a@b.co", " nome@email.com ", "nome.sobrenome@sub.dominio.com.br"])(
    "aceita %s",
    e => expect(ehEmailValido(e)).toBe(true)
  );
  it.each(["", "teste", "a@b", "a@b.c", "a b@c.com", "@x.com", "a@.com"])(
    "recusa %s",
    e => expect(ehEmailValido(e)).toBe(false)
  );
});
