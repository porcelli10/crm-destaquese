/*
 * A gravação da conta de e-mail.
 *
 * Dois grupos de teste aqui não são zelo — são as duas formas de o Gmail
 * falhar em silêncio, e as duas apareceram antes de existir preset:
 *
 * 1. **O preset decide no servidor.** Se servidor, porta e segurança viessem
 *    da tela, uma aba com bundle antigo gravaria uma integração `gmail` sem
 *    servidor nenhum, e ela falharia na conexão sem dizer por quê.
 * 2. **Trocar de provedor exige credencial nova.** A senha em branco preserva
 *    a guardada, e a guardada pertence ao provedor anterior: a chave `re_` do
 *    Resend não autentica em SMTP. Sem esta regra, trocar de Resend para
 *    Gmail grava uma integração com cara de completa que leva 535 depois.
 */
jest.mock("axios", () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn() }
}));

/*
 * O transporte recusa a autenticação de propósito: o que estes testes medem é
 * a guarda ANTES da rede. Um `verify` que passasse esconderia a diferença
 * entre "a guarda deixou seguir" e "não havia guarda nenhuma".
 */
jest.mock("nodemailer", () => ({
  __esModule: true,
  default: {
    createTransport: () => ({
      verify: async () => {
        throw Object.assign(new Error("Invalid login: 535"), { code: "EAUTH" });
      }
    })
  }
}));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

const findOne = jest.fn();
const create = jest.fn();

jest.mock("../../../models/EmailIntegration", () => ({
  __esModule: true,
  default: {
    findOne: (...a: any[]) => findOne(...a),
    create: (...a: any[]) => create(...a),
    // O "Testar" monta a integração em memória, sem gravar nada.
    build: (v: any) => v
  }
}));

import { salvar, testar } from "../EmailIntegrationService";

/** Uma linha já gravada, com o `update` mesclando em si mesma. */
const gravada = (over: any = {}) => {
  const linha: any = {
    id: 1,
    companyId: 7,
    provider: "resend",
    host: null,
    port: 587,
    secure: false,
    username: null,
    password: "re_chave_antiga",
    fromEmail: "loja@gmail.com",
    fromName: null,
    replyTo: null,
    active: true,
    lastError: "O Resend recusou o remetente: o domínio não está verificado.",
    lastCheckedAt: new Date(),
    ...over
  };
  linha.update = jest.fn(async (campos: any) => {
    Object.entries(campos).forEach(([k, v]) => {
      // O Sequelize não grava `undefined` — é assim que a senha em branco
      // preserva a que está lá, e o teste precisa imitar isso.
      if (v !== undefined) linha[k] = v;
    });
    return linha;
  });
  return linha;
};

beforeEach(() => {
  findOne.mockReset();
  create.mockReset();
  create.mockImplementation(async (campos: any) => ({ ...campos }));
});

describe("salvar — o preset do Gmail", () => {
  it("preenche servidor, porta e segurança sozinho", async () => {
    findOne.mockResolvedValue(null);

    const r = await salvar({
      companyId: 7,
      provider: "gmail",
      username: "loja@gmail.com",
      password: "abcdefghijklmnop"
    } as any);

    expect(r.host).toBe("smtp.gmail.com");
    expect(r.port).toBe(587);
    // STARTTLS, não SSL direto: é a porta que atravessa mais rede corporativa.
    expect(r.secure).toBe(false);
  });

  /*
   * A tela do preset não desenha esses campos, então o que chega neles é
   * sobra de um provedor escolhido antes — obedecer a ela gravaria um Gmail
   * apontando para o servidor da hospedagem.
   */
  it("ignora servidor e porta mandados pela tela", async () => {
    findOne.mockResolvedValue(null);

    const r = await salvar({
      companyId: 7,
      provider: "gmail",
      host: "mail.sualoja.com.br",
      port: 465,
      secure: true,
      username: "loja@gmail.com",
      password: "abcdefghijklmnop"
    } as any);

    expect(r.host).toBe("smtp.gmail.com");
    expect(r.port).toBe(587);
    expect(r.secure).toBe(false);
  });

  /*
   * O Google reescreve o `From` que não bate com a conta autenticada. Guardar
   * outro endereço aqui gravaria uma promessa que o Gmail não cumpre — e
   * silenciosa: a loja veria um remetente na tela e o cliente receberia outro.
   */
  it("o remetente é o próprio usuário, mesmo se a tela mandar outro", async () => {
    findOne.mockResolvedValue(null);

    const r = await salvar({
      companyId: 7,
      provider: "gmail",
      username: "loja@gmail.com",
      fromEmail: "financeiro@sualoja.com.br",
      password: "abcdefghijklmnop"
    } as any);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ fromEmail: "loja@gmail.com" })
    );
  });

  /* Herdar o remetente do provedor anterior produziria o mesmo estrago. */
  it("não herda o remetente de um provedor anterior", async () => {
    findOne.mockResolvedValue(
      gravada({ provider: "smtp", fromEmail: "financeiro@sualoja.com.br" })
    );

    const r = await salvar({
      companyId: 7,
      provider: "gmail",
      username: "loja@gmail.com",
      password: "abcdefghijklmnop"
    } as any);

    expect(r.fromEmail).toBe("loja@gmail.com");
  });

  /* O servidor é do preset, então cobrá-lo da tela seria pedir o impossível. */
  it("não exige o campo servidor", async () => {
    findOne.mockResolvedValue(null);

    await expect(
      salvar({
        companyId: 7,
        provider: "gmail",
        username: "loja@gmail.com",
        password: "abcdefghijklmnop"
      } as any)
    ).resolves.toBeDefined();
  });
});

describe("salvar — a frase do erro aponta o campo certo", () => {
  /*
   * "Informe um endereço de envio" manda procurar um campo que a tela do
   * preset não desenha — o remetente dele é o usuário.
   */
  it("no Gmail, endereço faltando fala em endereço Gmail", async () => {
    findOne.mockResolvedValue(null);

    const erro = await salvar({
      companyId: 7,
      provider: "gmail",
      password: "abcdefghijklmnop"
    } as any).catch(e => e);

    expect(erro.message).toMatch(/endereço Gmail/i);
  });

  it("no SMTP continua falando em endereço de envio", async () => {
    findOne.mockResolvedValue(null);

    const erro = await salvar({
      companyId: 7,
      provider: "smtp",
      host: "mail.loja.com.br",
      password: "x"
    } as any).catch(e => e);

    expect(erro.message).toMatch(/endereço de envio/i);
  });
});

describe("salvar — trocar de provedor exige credencial nova", () => {
  it("recusa a troca de Resend para Gmail com a senha em branco", async () => {
    findOne.mockResolvedValue(gravada({ provider: "resend" }));

    const erro = await salvar({
      companyId: 7,
      provider: "gmail",
      username: "loja@gmail.com"
    } as any).catch(e => e);

    expect(erro.message).toMatch(/trocar de provedor/i);
    expect(erro.message).toMatch(/senha de app/i);
  });

  it("a chave do Resend NÃO sobrevive à troca", async () => {
    const linha = gravada({ provider: "resend", password: "re_chave_antiga" });
    findOne.mockResolvedValue(linha);

    await salvar({
      companyId: 7,
      provider: "gmail",
      username: "loja@gmail.com",
      password: "abcdefghijklmnop"
    } as any);

    expect(linha.password).toBe("abcdefghijklmnop");
  });

  /*
   * O caso comum da edição não pode ser atingido: quem só troca o nome que
   * aparece, ou pausa o envio, não tem a senha em mãos.
   */
  it("no MESMO provedor, a senha em branco continua preservando a guardada", async () => {
    // Um Gmail gravado SEMPRE tem username: o remetente dele é o usuário, e a
    // própria validação recusaria a gravação sem ele.
    const linha = gravada({
      provider: "gmail",
      username: "loja@gmail.com",
      password: "senha-de-app"
    });
    findOne.mockResolvedValue(linha);

    await salvar({ companyId: 7, provider: "gmail", active: false } as any);

    expect(linha.password).toBe("senha-de-app");
    expect(linha.active).toBe(false);
  });

  it("e sem provedor nenhum no corpo, o guardado vale e não é troca", async () => {
    const linha = gravada({
      provider: "gmail",
      username: "loja@gmail.com",
      password: "senha-de-app"
    });
    findOne.mockResolvedValue(linha);

    await salvar({ companyId: 7, fromName: "Sua Loja" } as any);

    expect(linha.password).toBe("senha-de-app");
    expect(linha.fromName).toBe("Sua Loja");
  });
});

/*
 * A senha de app do Gmail é emitida POR CONTA. Trocar a conta e deixar o campo
 * em branco preserva a senha da conta anterior, e o 535 que volta lê como "sua
 * senha está errada" — quando ela está certa e é de outra conta.
 *
 * Aconteceu em 2026-09-01, com a empresa 1 já ligada em destaqueseapi@gmail.com.
 */
describe("trocar de CONTA exige credencial nova", () => {
  const gmailGravado = (over: any = {}) =>
    gravada({
      provider: "gmail",
      host: "smtp.gmail.com",
      username: "destaqueseapi@gmail.com",
      fromEmail: "destaqueseapi@gmail.com",
      password: "senha-de-app-da-primeira",
      ...over
    });

  it("recusa a conta nova com a senha em branco, e NOMEIA a conta antiga", async () => {
    findOne.mockResolvedValue(gmailGravado());

    const erro = await salvar({
      companyId: 7,
      provider: "gmail",
      username: "outra@gmail.com"
    } as any).catch(e => e);

    expect(erro.message).toMatch(/trocar de conta/i);
    expect(erro.message).toContain("destaqueseapi@gmail.com");
    expect(erro.message).toMatch(/senha de app/i);
  });

  it("a senha da conta antiga NÃO sobrevive à troca", async () => {
    const linha = gmailGravado();
    findOne.mockResolvedValue(linha);

    await salvar({
      companyId: 7,
      provider: "gmail",
      username: "outra@gmail.com",
      password: "senha-de-app-da-outra"
    } as any);

    expect(linha.password).toBe("senha-de-app-da-outra");
    expect(linha.username).toBe("outra@gmail.com");
    // No preset o remetente acompanha a conta, senão sobraria o endereço antigo.
    expect(linha.fromEmail).toBe("outra@gmail.com");
  });

  it("maiúscula e espaço não fazem troca de conta", async () => {
    const linha = gmailGravado();
    findOne.mockResolvedValue(linha);

    await salvar({
      companyId: 7,
      provider: "gmail",
      username: "  DestaqueseAPI@Gmail.com  ",
      fromName: "Destaque-se"
    } as any);

    expect(linha.password).toBe("senha-de-app-da-primeira");
    expect(linha.fromName).toBe("Destaque-se");
  });

  /*
   * O Resend não tem usuário. Sem esta ressalva, preencher o campo pela
   * primeira vez seria lido como troca e pediria a chave de novo a quem só
   * quis pausar o envio.
   */
  it("conta anterior VAZIA não conta como troca", async () => {
    const linha = gravada({ provider: "smtp", username: null, password: "guardada" });
    findOne.mockResolvedValue(linha);

    await salvar({
      companyId: 7,
      provider: "smtp",
      host: "smtp.hostinger.com",
      username: "financeiro@sualoja.com.br"
    } as any);

    expect(linha.password).toBe("guardada");
  });
});

/*
 * O mesmo no "Testar", e aqui importa mais: é o passo em que a pessoa está
 * conferindo se a senha de app que ela tem presta. Deixar ir até o Google
 * devolveria um 535 traduzido como "a senha da conta não funciona" — a frase
 * que faz alguém gerar uma segunda senha de app para o mesmo problema.
 */
describe("testar — a credencial guardada é do par (provedor, conta)", () => {
  it("recusa antes da rede quando a conta mudou e a senha veio em branco", async () => {
    findOne.mockResolvedValue(
      gravada({
        provider: "gmail",
        host: "smtp.gmail.com",
        username: "destaqueseapi@gmail.com",
        password: "senha-de-app-da-primeira"
      })
    );

    const r = await testar(7, { provider: "gmail", username: "outra@gmail.com" } as any);

    expect(r.ok).toBe(false);
    expect(r.erro).toContain("destaqueseapi@gmail.com");
    expect(r.erro).toContain("outra@gmail.com");
  });

  it("não recusa quando a senha da conta nova veio junto", async () => {
    findOne.mockResolvedValue(
      gravada({
        provider: "gmail",
        host: "smtp.gmail.com",
        username: "destaqueseapi@gmail.com",
        password: "senha-de-app-da-primeira"
      })
    );

    const r = await testar(7, {
      provider: "gmail",
      username: "outra@gmail.com",
      password: "senha-de-app-da-outra"
    } as any);

    // Passou da guarda: o que responde daqui em diante é o Google, não nós.
    expect(r.erro || "").not.toContain("vale só para a conta");
  });
});
