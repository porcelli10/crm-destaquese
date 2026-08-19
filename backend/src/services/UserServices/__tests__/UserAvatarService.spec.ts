jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("fs", () => ({
  __esModule: true,
  default: {
    existsSync: jest.fn(() => true),
    unlinkSync: jest.fn(),
    renameSync: jest.fn()
  }
}));

import fs from "fs";

import {
  SalvarFotoDoUsuarioService,
  RemoverFotoDoUsuarioService
} from "../UserAvatarService";
import User from "../../../models/User";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;
const OUTRA_EMPRESA = 18;

/**
 * `getDataValue` devolve o NOME do arquivo (é o que está na coluna); a
 * propriedade `profilePicUrl` devolve a URL montada pelo getter do model. O
 * serviço precisa usar cada uma no lugar certo — apagar arquivo por URL não
 * acharia nada em disco.
 */
const usuario = (
  id: number,
  companyId = EMPRESA,
  arquivoAtual: string | null = null
) => {
  const alvo: any = {
    id,
    companyId,
    profilePicUrl: arquivoAtual
      ? `https://api.exemplo/public/${arquivoAtual}`
      : null,
    getDataValue: jest.fn(() => arquivoAtual),
    update: jest.fn(async (dados: any) => {
      alvo.profilePicUrl = dados.profilePicUrl
        ? `https://api.exemplo/public/${dados.profilePicUrl}`
        : null;
    })
  };
  return alvo;
};

const arquivo = (over: Partial<Express.Multer.File> = {}) =>
  ({
    path: "/tmp/upload/foto.jpg",
    mimetype: "image/jpeg",
    size: 20 * 1024,
    originalname: "foto.jpg",
    ...over
  } as Express.Multer.File);

const atendente = (id: number, companyId = EMPRESA) => ({
  id,
  companyId,
  profile: "user"
});
const admin = (id: number, companyId = EMPRESA) => ({
  id,
  companyId,
  profile: "admin"
});

/**
 * `toThrow(AppError)` não funciona neste projeto: o `AppError` não estende
 * `Error` e o jest relata "did not throw" mesmo com a promessa rejeitada — o
 * oposto do que aconteceu. Está documentado no CLAUDE.md.
 */
const erroDe = async (p: Promise<unknown>) => p.catch(e => e);

beforeEach(() => {
  jest.clearAllMocks();
  mock(fs.existsSync).mockReturnValue(true);
});

describe("quem pode trocar a foto de quem", () => {
  it("o atendente troca a própria", async () => {
    const alvo = usuario(7);
    mock(User.findByPk).mockResolvedValue(alvo);

    await SalvarFotoDoUsuarioService(7, arquivo(), atendente(7));

    expect(alvo.update).toHaveBeenCalled();
  });

  /*
   * O caso principal do recurso: fosse só admin, trocar a própria foto viraria
   * um pedido — e a foto nunca seria posta.
   */
  it("o admin troca a de qualquer um da própria empresa", async () => {
    const alvo = usuario(7);
    mock(User.findByPk).mockResolvedValue(alvo);

    await SalvarFotoDoUsuarioService(7, arquivo(), admin(1));

    expect(alvo.update).toHaveBeenCalled();
  });

  it("um atendente NÃO troca a de outro", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7));

    const erro: any = await erroDe(
      SalvarFotoDoUsuarioService(7, arquivo(), atendente(8))
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_NO_PERMISSION");
  });

  /*
   * A empresa é lida do usuário-ALVO no banco, nunca do que o chamador mandou.
   * É a mesma regra do UpdateUserService, e é o que impede um admin de uma
   * empresa de mexer no cadastro de outra.
   */
  it("o admin NÃO alcança usuário de outra empresa", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7, OUTRA_EMPRESA));

    const erro: any = await erroDe(
      SalvarFotoDoUsuarioService(7, arquivo(), admin(1, EMPRESA))
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_NO_PERMISSION");
  });

  /*
   * A recusa vem ANTES de mexer em arquivo. Se a permissão fosse conferida
   * depois, cada tentativa negada deixaria o upload do multer largado em
   * `public/`.
   */
  it("a recusa não deixa o arquivo temporário para trás", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7));

    await erroDe(SalvarFotoDoUsuarioService(7, arquivo(), atendente(8)));

    expect(fs.renameSync).not.toHaveBeenCalled();
    expect(fs.unlinkSync).not.toHaveBeenCalled();
  });

  it("usuário inexistente é 404, não 403", async () => {
    mock(User.findByPk).mockResolvedValue(null);

    const erro: any = await erroDe(
      SalvarFotoDoUsuarioService(999, arquivo(), admin(1))
    );

    expect(erro.message).toBe("ERR_NO_USER_FOUND");
  });
});

describe("o que entra como foto", () => {
  it.each([
    ["image/png", "png"],
    ["image/jpeg", "jpg"],
    ["image/jpg", "jpg"],
    ["image/webp", "webp"]
  ])("aceita %s e grava com a extensão %s", async (mimetype, ext) => {
    const alvo = usuario(7);
    mock(User.findByPk).mockResolvedValue(alvo);

    await SalvarFotoDoUsuarioService(7, arquivo({ mimetype }), atendente(7));

    expect(alvo.update.mock.calls[0][0].profilePicUrl).toMatch(
      new RegExp("\\." + ext + "$")
    );
  });

  it("recusa formato que o navegador não desenha, e limpa o upload", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7));

    const erro: any = await erroDe(
      SalvarFotoDoUsuarioService(
        7,
        arquivo({ mimetype: "application/pdf" }),
        atendente(7)
      )
    );

    expect(erro.message).toBe("ERR_AVATAR_INVALID_TYPE");
    expect(fs.unlinkSync).toHaveBeenCalledWith("/tmp/upload/foto.jpg");
    expect(fs.renameSync).not.toHaveBeenCalled();
  });

  /*
   * O teto importa mais aqui do que na logo da O.S.: a imagem alpine não tem
   * `sharp`, então o arquivo é servido como chegou — e a foto do atendente é
   * baixada por todo mundo que abre a lista de atendimentos.
   */
  it("recusa arquivo acima do teto, e limpa o upload", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7));

    const erro: any = await erroDe(
      SalvarFotoDoUsuarioService(
        7,
        arquivo({ size: 4 * 1024 * 1024 }),
        atendente(7)
      )
    );

    expect(erro.message).toBe("ERR_AVATAR_TOO_LARGE");
    expect(fs.unlinkSync).toHaveBeenCalledWith("/tmp/upload/foto.jpg");
    expect(fs.renameSync).not.toHaveBeenCalled();
  });
});

describe("o arquivo em disco", () => {
  /*
   * O multer usa o nome ORIGINAL do arquivo. Sem um nome próprio, dois
   * atendentes subindo "foto.jpg" sobrescreveriam um ao outro — e a foto de um
   * apareceria no ticket do outro.
   */
  it("o nome carrega o id do usuário, não o nome de origem", async () => {
    const alvo = usuario(7);
    mock(User.findByPk).mockResolvedValue(alvo);

    await SalvarFotoDoUsuarioService(
      7,
      arquivo({ originalname: "foto.jpg" }),
      atendente(7)
    );

    const gravado = alvo.update.mock.calls[0][0].profilePicUrl;
    expect(gravado).toMatch(/^avatar-7-\d+\.jpg$/);
  });

  it("a foto anterior é apagada ao trocar", async () => {
    const alvo = usuario(7, EMPRESA, "avatar-7-111.jpg");
    mock(User.findByPk).mockResolvedValue(alvo);

    await SalvarFotoDoUsuarioService(7, arquivo(), atendente(7));

    expect(mock(fs.unlinkSync).mock.calls[0][0]).toContain("avatar-7-111.jpg");
  });

  /*
   * Só DEPOIS de gravar: apagando antes, uma falha na atualização deixaria o
   * usuário sem foto nenhuma, com a coluna apontando para o vazio.
   */
  it("só apaga a anterior depois de gravar a nova", async () => {
    const ordem: string[] = [];
    const alvo = usuario(7, EMPRESA, "avatar-7-111.jpg");
    alvo.update = jest.fn(async () => {
      ordem.push("update");
    });
    mock(fs.unlinkSync).mockImplementation(() => {
      ordem.push("unlink");
    });
    mock(User.findByPk).mockResolvedValue(alvo);

    await SalvarFotoDoUsuarioService(7, arquivo(), atendente(7));

    expect(ordem).toEqual(["update", "unlink"]);
  });

  it("quem nunca teve foto não tenta apagar nada", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7));

    await SalvarFotoDoUsuarioService(7, arquivo(), atendente(7));

    expect(fs.unlinkSync).not.toHaveBeenCalled();
  });
});

describe("remover a foto", () => {
  it("limpa a coluna e apaga o arquivo", async () => {
    const alvo = usuario(7, EMPRESA, "avatar-7-111.jpg");
    mock(User.findByPk).mockResolvedValue(alvo);

    await RemoverFotoDoUsuarioService(7, atendente(7));

    expect(alvo.update).toHaveBeenCalledWith({ profilePicUrl: null });
    expect(mock(fs.unlinkSync).mock.calls[0][0]).toContain("avatar-7-111.jpg");
  });

  it("sem foto, não faz nada", async () => {
    const alvo = usuario(7);
    mock(User.findByPk).mockResolvedValue(alvo);

    await RemoverFotoDoUsuarioService(7, atendente(7));

    expect(alvo.update).not.toHaveBeenCalled();
    expect(fs.unlinkSync).not.toHaveBeenCalled();
  });

  it("a mesma régua de permissão vale para remover", async () => {
    mock(User.findByPk).mockResolvedValue(usuario(7, EMPRESA, "avatar-7-1.jpg"));

    const erro: any = await erroDe(RemoverFotoDoUsuarioService(7, atendente(8)));

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_NO_PERMISSION");
  });
});
