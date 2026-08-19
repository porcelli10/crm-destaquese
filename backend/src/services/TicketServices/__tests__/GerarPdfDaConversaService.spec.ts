import fs from "fs";
import path from "path";
import { PassThrough } from "stream";

import { desenharConversa, autorDaMensagem } from "../GerarPdfDaConversaService";

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

/*
 * O que importa aqui é que o documento SAIA — e saia inteiro. O PDFKit não
 * lança quando o texto é impossível de desenhar nem quando a imagem não cabe:
 * ele escreve por cima, e o defeito só aparece abrindo o arquivo. Por isso os
 * testes conferem o PDF produzido, não os argumentos passados.
 */

const pastaPublica = path.resolve(__dirname, "..", "..", "..", "..", "public");
const imagemDeTeste = "teste-pdf-conversa.png";

const gerar = (mensagens: any[], opcoes: any = {}): Promise<Buffer> => {
  const pedacos: Buffer[] = [];
  const destino = new PassThrough();
  destino.on("data", (d: Buffer) => pedacos.push(d));

  return desenharConversa({
    destino,
    ticket: { id: 42, whatsapp: { name: "Oficial" }, user: { name: "Ana" } },
    mensagens,
    empresaNome: "Loja do Teste",
    nomeDoContato: "João da Silva",
    numero: "5511999998888",
    inicio: null,
    fim: null,
    comImagens: true,
    ...opcoes
  }).then(() => Buffer.concat(pedacos));
};

const msg = (extra: any = {}) => ({
  id: "x",
  body: "oi",
  fromMe: false,
  mediaType: "conversation",
  isDeleted: false,
  createdAt: new Date("2026-08-19T12:00:00Z"),
  ...extra
});

const paginas = (pdf: Buffer): number =>
  (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;

describe("desenharConversa", () => {
  beforeAll(() => {
    if (!fs.existsSync(pastaPublica)) fs.mkdirSync(pastaPublica, { recursive: true });
    fs.copyFileSync(
      path.resolve(__dirname, "..", "..", "..", "..", "..", "brands", "atendimento_destaque_se-logo.png"),
      path.join(pastaPublica, imagemDeTeste)
    );
  });

  afterAll(() => {
    const alvo = path.join(pastaPublica, imagemDeTeste);
    if (fs.existsSync(alvo)) fs.unlinkSync(alvo);
  });

  it("produz um PDF válido com o cabeçalho e a mensagem", async () => {
    const pdf = await gerar([msg({ body: "Bom dia, tudo bem?" })]);

    expect(pdf.slice(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(800);
    expect(paginas(pdf)).toBe(1);
  });

  /*
   * 9,1% das mensagens da base têm emoji, e as fontes padrão do PDF não
   * desenham nenhum. Sem o `textoParaPdf` o PDFKit escreveria lixo — o teste
   * garante que a mensagem não derruba a geração.
   */
  it("aguenta mensagem com emoji e mensagem só de emoji", async () => {
    const pdf = await gerar([
      msg({ body: "Segue o orçamento 📱💸 obrigado!" }),
      msg({ body: "👍", fromMe: true, origin: "user", user: { name: "Ana" } })
    ]);

    expect(pdf.slice(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(800);
  });

  it("embute a imagem quando o arquivo existe", async () => {
    const semImagem = await gerar([msg({ body: "sem foto" })]);
    const comImagem = await gerar([
      msg({ mediaType: "image", mediaUrl: imagemDeTeste, body: "olha a foto" })
    ]);

    // A imagem embutida pesa: se ela não tivesse entrado, os dois teriam
    // tamanho parecido.
    expect(comImagem.length).toBeGreaterThan(semImagem.length * 3);
  });

  it("não embute quando `comImagens` está desligado", async () => {
    const pdf = await gerar(
      [msg({ mediaType: "image", mediaUrl: imagemDeTeste })],
      { comImagens: false }
    );

    expect(pdf.length).toBeLessThan(3000);
  });

  /*
   * Arquivo que sumiu do servidor é o caso COMUM: 94,7% da mídia anterior a
   * 2026-08-14 se perdeu. Tem de virar linha de texto, nunca erro.
   */
  it("não quebra quando o arquivo da mídia não existe mais", async () => {
    const pdf = await gerar([
      msg({ mediaType: "image", mediaUrl: "arquivo-que-nao-existe.jpg" }),
      msg({ mediaType: "audio", mediaUrl: "sumiu.mp3" }),
      msg({ mediaType: "media_placeholder", mediaUrl: null })
    ]);

    expect(pdf.slice(0, 5).toString()).toBe("%PDF-");
  });

  /*
   * O PDFKit não avança `doc.y` depois da imagem e não quebra página por ela.
   * Com muitas fotos, um layout errado empilharia tudo numa página só — a
   * contagem de páginas é o que denuncia.
   */
  it("quebra página quando as imagens não cabem", async () => {
    const muitas = Array.from({ length: 12 }, () =>
      msg({ mediaType: "image", mediaUrl: imagemDeTeste })
    );
    const pdf = await gerar(muitas);

    expect(paginas(pdf)).toBeGreaterThan(1);
  });

  it("escreve o aviso quando não há mensagem no período", async () => {
    const pdf = await gerar([]);
    expect(pdf.slice(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(500);
  });

  it("aguenta uma conversa longa", async () => {
    const longa = Array.from({ length: 400 }, (_, i) =>
      msg({ body: `mensagem número ${i} com um texto de tamanho razoável` })
    );
    const pdf = await gerar(longa);

    expect(paginas(pdf)).toBeGreaterThan(5);
  });
});

describe("autorDaMensagem", () => {
  it("mensagem do cliente sai com o nome do contato", () => {
    expect(autorDaMensagem({ fromMe: false }, "João")).toEqual({
      nome: "João",
      nossa: false
    });
  });

  it("usa o mesmo vocabulário do selo de autoria da tela", () => {
    expect(
      autorDaMensagem({ fromMe: true, origin: "user", user: { name: "Ana" } }, "J")
        .nome
    ).toBe("Ana (pelo CRM)");
    expect(autorDaMensagem({ fromMe: true, origin: "phone" }, "J").nome).toBe(
      "Atendente (pelo celular)"
    );
    expect(autorDaMensagem({ fromMe: true, origin: "ai" }, "J").nome).toBe(
      "Agente de IA"
    );
    expect(autorDaMensagem({ fromMe: true, origin: "system" }, "J").nome).toBe(
      "Envio automático do sistema"
    );
  });

  /*
   * `origin` nulo é anterior a 2026-08-07 e não pode ser chutado: dizer
   * "Agente de IA" ali seria inventar autoria que o banco não registrou.
   */
  it("não chuta autoria quando o origin é nulo", () => {
    expect(autorDaMensagem({ fromMe: true, origin: null }, "J").nome).toBe(
      "Atendimento"
    );
  });
});
