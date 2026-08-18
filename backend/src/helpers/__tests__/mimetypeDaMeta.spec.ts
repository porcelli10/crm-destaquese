import { mimetypeDaMeta } from "../mimetypeDaMeta";

/**
 * A lista que a Cloud API aceita no upload, copiada da própria recusa que ela
 * devolveu em produção em 2026-08-18. O teste compara contra ela porque o
 * ponto do helper é justamente cair dentro desta lista.
 */
const ACEITOS_PELA_META = [
  "audio/aac",
  "audio/mp4",
  "audio/mpeg",
  "audio/amr",
  "audio/ogg",
  "audio/opus",
  "application/pdf",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/3gpp"
];

describe("mimetypeDaMeta", () => {
  /*
   * O bug que motivou o helper: o gravador do painel rotula o blob como
   * "audio/mp3" e a Meta recusa com (#100), então NENHUM áudio gravado saía
   * pelo canal oficial.
   */
  it("traduz o audio/mp3 do gravador para o audio/mpeg que a Meta aceita", () => {
    expect(mimetypeDaMeta("audio/mp3")).toBe("audio/mpeg");
    expect(ACEITOS_PELA_META).toContain(mimetypeDaMeta("audio/mp3"));
  });

  it("cobre os outros apelidos de MP3", () => {
    ["audio/mpg", "audio/mpeg3", "audio/x-mp3", "audio/x-mpeg", "audio/x-mpeg-3"].forEach(
      apelido => {
        expect(mimetypeDaMeta(apelido)).toBe("audio/mpeg");
      }
    );
  });

  it("traduz m4a para mp4 e os apelidos de jpeg", () => {
    expect(mimetypeDaMeta("audio/m4a")).toBe("audio/mp4");
    expect(mimetypeDaMeta("audio/x-m4a")).toBe("audio/mp4");
    expect(mimetypeDaMeta("image/jpg")).toBe("image/jpeg");
    expect(mimetypeDaMeta("image/pjpeg")).toBe("image/jpeg");
  });

  it("não mexe no que a Meta já aceita", () => {
    ACEITOS_PELA_META.forEach(tipo => {
      expect(mimetypeDaMeta(tipo)).toBe(tipo);
    });
  });

  /*
   * A comparação da Meta é pela string inteira: o parâmetro do codec derruba um
   * tipo que ela aceitaria.
   */
  it("descarta os parâmetros do mimetype", () => {
    expect(mimetypeDaMeta("audio/ogg; codecs=opus")).toBe("audio/ogg");
    expect(mimetypeDaMeta("audio/mp3;charset=binary")).toBe("audio/mpeg");
  });

  it("normaliza caixa e espaço", () => {
    expect(mimetypeDaMeta("  AUDIO/MP3 ")).toBe("audio/mpeg");
    expect(mimetypeDaMeta("Image/JPG")).toBe("image/jpeg");
  });

  /*
   * webm NÃO é ogg. Renomear faria a Meta aceitar o upload e entregar um áudio
   * que não toca — falha silenciosa, pior do que a recusa.
   */
  it("NÃO inventa tradução para container diferente", () => {
    expect(mimetypeDaMeta("audio/webm")).toBe("audio/webm");
    expect(mimetypeDaMeta("audio/wav")).toBe("audio/wav");
    expect(mimetypeDaMeta("video/quicktime")).toBe("video/quicktime");
  });

  it("desconhecido volta como veio, e vazio não quebra", () => {
    expect(mimetypeDaMeta("application/octet-stream")).toBe(
      "application/octet-stream"
    );
    expect(mimetypeDaMeta(undefined)).toBe("");
    expect(mimetypeDaMeta("")).toBe("");
  });
});
