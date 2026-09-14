/*
 * O botão "Desconectar" numa conexão de Instagram respondia 200 e não fazia
 * nada — o controller só sabia derrubar sessão Baileys. Levantado em
 * 2026-09-14: "aperto em desconectar e não funciona".
 */
jest.mock("axios", () => ({ __esModule: true, default: { delete: jest.fn() } }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../instagramApi", () => ({
  __esModule: true,
  GRAPH_BASE: "https://graph.instagram.com"
}));

import axios from "axios";
import DesconectarInstagramService from "../DesconectarInstagramService";

const mock = (fn: any) => fn as jest.Mock;

const conexao = () =>
  ({
    id: 74,
    instagramUserId: "17841423621880371",
    instagramAccessToken: "IGAA-token",
    update: jest.fn()
  } as any);

beforeEach(() => {
  jest.clearAllMocks();
  mock(axios.delete).mockResolvedValue({ data: { success: true } });
});

it("desinscreve o app dos webhooks da conta, com o token dela", async () => {
  await DesconectarInstagramService(conexao());

  expect(axios.delete).toHaveBeenCalledWith(
    "https://graph.instagram.com/me/subscribed_apps",
    expect.objectContaining({ params: { access_token: "IGAA-token" } })
  );
});

it("marca DISCONNECTED e apaga o token — mas não a identidade da conta", async () => {
  const w = conexao();

  await DesconectarInstagramService(w);

  expect(w.update).toHaveBeenCalledWith({
    status: "DISCONNECTED",
    instagramAccessToken: null,
    instagramTokenExpiresAt: null
  });
  // instagramUserId não entra no update: a linha continua dizendo qual conta era.
  expect(w.update.mock.calls[0][0]).not.toHaveProperty("instagramUserId");
});

it("a Meta recusando a desinscrição não impede a desconexão local", async () => {
  // Token vencido, por exemplo: o que a pessoa quer é a conexão fora do ar.
  mock(axios.delete).mockRejectedValue({ response: { data: { error: { code: 190 } } } });
  const w = conexao();

  await DesconectarInstagramService(w);

  expect(w.update).toHaveBeenCalledWith(
    expect.objectContaining({ status: "DISCONNECTED", instagramAccessToken: null })
  );
});

it("sem token não chama a Meta, só desconecta", async () => {
  const w = conexao();
  w.instagramAccessToken = null;

  await DesconectarInstagramService(w);

  expect(axios.delete).not.toHaveBeenCalled();
  expect(w.update).toHaveBeenCalledWith(
    expect.objectContaining({ status: "DISCONNECTED" })
  );
});
