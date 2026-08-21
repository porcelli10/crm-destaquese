import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import ffmpegPath from "@ffmpeg-installer/ffmpeg";
import { converterParaNotaDeVoz, ehGravacaoDoPainel,
  corpoDaMidia
} from "../notaDeVoz";

describe("ehGravacaoDoPainel", () => {
  /*
   * A convenção não é nova: o canal Baileys decide o `ptt` por ela desde
   * sempre, e o canal oficial passou a decidir o `voice` pela mesma pergunta.
   */
  it("reconhece o nome que o gravador do painel produz", () => {
    expect(ehGravacaoDoPainel("audio-record-site-1787055377442.mp3")).toBe(true);
    expect(
      ehGravacaoDoPainel("1787055377701_audio-record-site-1787055377442.mp3")
    ).toBe(true);
  });

  /*
   * Um arquivo de áudio ANEXADO pelo clipe deve continuar chegando como
   * arquivo: virar nota de voz mudaria a mensagem que o cliente recebe.
   */
  it("não confunde anexo com gravação", () => {
    expect(ehGravacaoDoPainel("musica.mp3")).toBe(false);
    expect(ehGravacaoDoPainel("audio do cliente.ogg")).toBe(false);
    expect(ehGravacaoDoPainel("")).toBe(false);
    expect(ehGravacaoDoPainel(undefined)).toBe(false);
  });
});

describe("converterParaNotaDeVoz", () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "nota-de-voz-"));
  const entrada = path.join(pasta, "audio-record-site-teste.mp3");
  let convertido: string | null = null;

  beforeAll(() => {
    // 1s de silêncio em MP3, gerado na hora: o teste não pode depender de um
    // binário de áudio versionado no repositório.
    execFileSync(ffmpegPath.path, [
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=44100:cl=stereo",
      "-t",
      "1",
      "-b:a",
      "128k",
      "-y",
      entrada
    ]);
  });

  afterAll(() => {
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  /*
   * MP3 nunca vira nota de voz, em nenhuma circunstância: a Meta exige Ogg com
   * OPUS, mono. Este teste checa o que o ffmpeg realmente produziu, não os
   * argumentos que passamos.
   */
  it("produz Ogg com codec Opus, mono", async () => {
    convertido = await converterParaNotaDeVoz(entrada);

    expect(convertido).not.toBeNull();
    expect(convertido!.endsWith(".ogg")).toBe(true);
    expect(fs.statSync(convertido!).size).toBeGreaterThan(0);

    // spawnSync porque o ffmpeg descreve o arquivo no STDERR, e um "-i" sem
    // arquivo de saída ainda sai com código != 0.
    const sonda = spawnSync(ffmpegPath.path, ["-i", convertido!], {
      encoding: "utf8"
    });
    const descricao = String(sonda.stderr);

    expect(descricao).toMatch(/Audio: opus/);
    expect(descricao).toMatch(/mono/);
  }, 60000);

  it("não apaga o original — quem decide isso é quem chama", () => {
    expect(fs.existsSync(entrada)).toBe(true);
  });

  /*
   * Null não é erro: quem chama segue com o arquivo original e a mensagem sai
   * como arquivo de áudio. Áudio entregue com a aparência errada é melhor do
   * que áudio não entregue.
   */
  it("devolve null quando o arquivo não dá para converter", async () => {
    const quebrado = path.join(pasta, "audio-record-site-quebrado.mp3");
    fs.writeFileSync(quebrado, "isto não é um áudio");

    const resultado = await converterParaNotaDeVoz(quebrado);

    expect(resultado).toBeNull();
    // e não deixa meia conversão em disco, que o painel serviria quebrada
    expect(fs.existsSync(path.join(pasta, "audio-record-site-quebrado-voz.ogg"))).toBe(
      false
    );
  }, 60000);

  it("devolve null quando o arquivo não existe", async () => {
    expect(await converterParaNotaDeVoz(path.join(pasta, "nao-existe.mp3"))).toBeNull();
  }, 60000);
});

describe("o texto da mensagem de mídia", () => {
  /*
   * O defeito relatado: o gravador do painel batiza o arquivo de
   * `audio-record-site-<timestamp>.mp3`, e sem legenda esse nome virava o
   * corpo da mensagem — aparecia embaixo do player E como prévia da conversa
   * na lista de atendimentos. Medido em 2026-08-21: 205 mensagens e 34 cards.
   */
  it("gravação do painel sem legenda não vira texto nenhum", () => {
    expect(corpoDaMidia("", "audio-record-site-1787322308454.mp3")).toBe("");
    expect(corpoDaMidia(undefined, "audio-record-site-1787322308454.mp3")).toBe(
      ""
    );
  });

  /*
   * Arquivo que a pessoa ESCOLHEU enviar é outra história: "orcamento.pdf" diz
   * alguma coisa no balão e no card. O defeito era o nome técnico, não a ideia
   * de mostrar o nome.
   */
  it("arquivo anexado continua mostrando o nome", () => {
    expect(corpoDaMidia("", "orcamento.pdf")).toBe("orcamento.pdf");
  });

  it("havendo legenda, é ela que vale — inclusive na gravação", () => {
    expect(corpoDaMidia("segue o áudio", "audio-record-site-1.mp3")).toBe(
      "segue o áudio"
    );
    expect(corpoDaMidia("segue o orçamento", "orcamento.pdf")).toBe(
      "segue o orçamento"
    );
  });

  /*
   * O painel ANTIGO mandava o nome do arquivo como legenda, e era essa a causa
   * real do defeito. O bundle foi corrigido, mas a aba aberta do atendente
   * pode ficar dias sem recarregar — sem esta guarda a correção só valeria
   * para quem desse F5.
   */
  it("legenda que é o próprio nome do arquivo não vira texto", () => {
    const nome = "audio-record-site-1787325912531.mp3";
    expect(corpoDaMidia(nome, nome)).toBe("");
  });

  it("mas uma legenda de verdade continua valendo", () => {
    expect(
      corpoDaMidia("ouve isso", "audio-record-site-1787325912531.mp3")
    ).toBe("ouve isso");
  });

  it("sem nome nenhum devolve vazio, nunca undefined", () => {
    expect(corpoDaMidia(undefined, undefined)).toBe("");
  });
});
