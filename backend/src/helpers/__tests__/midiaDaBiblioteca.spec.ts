import {
  AUDIO_ACEITO,
  TAMANHO_MAXIMO,
  ehNotaDeVozPronta,
  tipoDeMidia
} from "../midiaDaBiblioteca";

describe("midiaDaBiblioteca", () => {
  describe("tipoDeMidia", () => {
    it("deriva do primário do mimetype", () => {
      expect(tipoDeMidia("image/jpeg")).toBe("image");
      expect(tipoDeMidia("audio/ogg; codecs=opus")).toBe("audio");
      expect(tipoDeMidia("video/mp4")).toBe("video");
    });

    /*
     * O desconhecido vira `document` e NÃO é recusado: um PDF de tabela de
     * preços é passo legítimo de funil, e barrar o que o navegador não soube
     * nomear recusaria arquivo bom.
     */
    it("o que não é imagem, áudio nem vídeo é documento", () => {
      expect(tipoDeMidia("application/pdf")).toBe("document");
      expect(tipoDeMidia("")).toBe("document");
      expect(tipoDeMidia(null)).toBe("document");
      expect(tipoDeMidia(undefined)).toBe("document");
    });

    it("não se importa com maiúsculas", () => {
      expect(tipoDeMidia("IMAGE/PNG")).toBe("image");
    });
  });

  describe("ehNotaDeVozPronta", () => {
    /*
     * É esta pergunta que impede o sender de converter — e o caminho de
     * conversão APAGA o arquivo de origem, o que destruiria a biblioteca no
     * primeiro envio.
     */
    it("Ogg e Opus já estão prontos", () => {
      expect(ehNotaDeVozPronta("audio/ogg")).toBe(true);
      expect(ehNotaDeVozPronta("audio/ogg; codecs=opus")).toBe(true);
      expect(ehNotaDeVozPronta("audio/opus")).toBe(true);
    });

    it("o resto precisa de conversão", () => {
      expect(ehNotaDeVozPronta("audio/mpeg")).toBe(false);
      expect(ehNotaDeVozPronta("audio/mp3")).toBe(false);
      expect(ehNotaDeVozPronta("audio/mp4")).toBe(false);
      expect(ehNotaDeVozPronta("image/png")).toBe(false);
      expect(ehNotaDeVozPronta(null)).toBe(false);
    });
  });

  it("o teto é o da Cloud API, 16 MB", () => {
    expect(TAMANHO_MAXIMO).toBe(16 * 1024 * 1024);
  });

  /*
   * `audio/mp3` NÃO está na lista, e não é esquecimento: o canônico de MP3 é
   * `audio/mpeg` (RFC 3003), e a Meta compara a string exata. Foi essa
   * diferença que fez o áudio do painel nunca sair no canal oficial até
   * 2026-08-18.
   */
  it("a lista de áudio usa o mimetype canônico, não o apelido", () => {
    expect(AUDIO_ACEITO).toContain("audio/mpeg");
    expect(AUDIO_ACEITO).not.toContain("audio/mp3");
  });
});
