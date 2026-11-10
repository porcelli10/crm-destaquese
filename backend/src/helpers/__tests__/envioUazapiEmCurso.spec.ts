jest.mock("../../libs/cache", () => ({ cacheLayer: { set: jest.fn(), get: jest.fn(), del: jest.fn() } }));
jest.mock("../../utils/logger", () => ({ logger: { warn: jest.fn() } }));

import { esperarGravacaoDoEco } from "../envioUazapiEmCurso";

const semDormir = async () => undefined;

describe("esperarGravacaoDoEco", () => {
  it("sem envio em curso decide na hora (resposta pelo celular não espera)", async () => {
    const existe = jest.fn(async () => false);
    const emCurso = jest.fn(async () => false);
    const dormir = jest.fn(semDormir);
    expect(await esperarGravacaoDoEco(existe, emCurso, { dormir })).toBe(false);
    expect(dormir).not.toHaveBeenCalled();
    expect(existe).toHaveBeenCalledTimes(1);
  });

  it("eco chega antes da gravação: espera e acha a Message (caso 10/11)", async () => {
    let checagens = 0;
    const existe = jest.fn(async () => ++checagens >= 3);
    const emCurso = jest.fn(async () => true);
    expect(await esperarGravacaoDoEco(existe, emCurso, { dormir: semDormir })).toBe(true);
  });

  it("envio gravou e desmarcou durante a espera: a última checagem acha", async () => {
    let curso = 2;
    let gravou = false;
    const emCurso = jest.fn(async () => (curso-- > 0 ? true : ((gravou = true), false)));
    const existe = jest.fn(async () => gravou);
    expect(await esperarGravacaoDoEco(existe, emCurso, { dormir: semDormir })).toBe(true);
  });

  it("respeita o teto de espera", async () => {
    const existe = jest.fn(async () => false);
    const emCurso = jest.fn(async () => true);
    const dormir = jest.fn(semDormir);
    expect(await esperarGravacaoDoEco(existe, emCurso, { maxMs: 900, passoMs: 300, dormir })).toBe(false);
    expect(dormir).toHaveBeenCalledTimes(3);
  });
});
