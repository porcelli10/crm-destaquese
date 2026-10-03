jest.mock("axios", () => ({
  __esModule: true,
  default: { post: jest.fn() }
}));
jest.mock("../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() }
}));

import axios from "axios";
import postComNovaTentativa from "../postComNovaTentativa";

const post = axios.post as jest.Mock;
const erroHttp = (status: number) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status } });

beforeEach(() => jest.clearAllMocks());

describe("postComNovaTentativa", () => {
  it("deu certo de primeira: uma chamada só", async () => {
    post.mockResolvedValue({ status: 200 });

    await postComNovaTentativa("http://x", { a: 1 });

    expect(post).toHaveBeenCalledTimes(1);
  });

  it("5xx e falha de rede: tenta de novo e entrega", async () => {
    post
      .mockRejectedValueOnce(erroHttp(502))
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValue({ status: 200 });

    await expect(postComNovaTentativa("http://x", {})).resolves.toMatchObject({
      status: 200
    });
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("desiste depois de três tentativas e devolve o último erro", async () => {
    post.mockRejectedValue(erroHttp(503));

    await expect(postComNovaTentativa("http://x", {})).rejects.toThrow("HTTP 503");
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("4xx é recusa do destino: não repete", async () => {
    post.mockRejectedValue(erroHttp(400));

    await expect(postComNovaTentativa("http://x", {})).rejects.toThrow("HTTP 400");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("429 repete", async () => {
    post.mockRejectedValueOnce(erroHttp(429)).mockResolvedValue({ status: 200 });

    await postComNovaTentativa("http://x", {});

    expect(post).toHaveBeenCalledTimes(2);
  });
});
