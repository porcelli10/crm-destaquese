/**
 * Os valores esperados aqui não são inventados: saíram da medição do backup
 * real do Igor - IBTECH (439.259 mensagens, 2026-08-18). Se alguém mudar uma
 * destas regras, que seja de propósito.
 */
import fs from "fs";
import os from "os";
import path from "path";
import {
  lerCsv,
  lerCsvDoAgente,
  dataDoAgente,
  classificarNumero,
  agruparPorIdentidade,
  grafiasPossiveis,
  ackDoBackup,
  tipoDeMidia,
  ehArquivoDeErro,
  nomeDoArquivo,
  idSintetico,
  temAssinaturaDeAtendente,
  nomeNaAssinatura,
  corpoParaComparar,
  ehMensagemDeTexto
} from "../backupDeConversas";

const comArquivo = (conteudo: string, usar: (caminho: string) => void): void => {
  const caminho = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "backup-")),
    "backup.csv"
  );
  fs.writeFileSync(caminho, conteudo, "utf8");
  try {
    usar(caminho);
  } finally {
    fs.unlinkSync(caminho);
  }
};

describe("lerCsv", () => {
  it("lê as colunas do arquivo real", () => {
    comArquivo(
      '"number","ticket_id","createdAt","ack","fromMe","body","mediaType","mediaUrl","messageId","originalName"\n' +
        '"559281225939",472111,"2026-02-21T00:13:07.687Z",3,false,"Oi","text","","3AE6732BDD5C9FEA970B",\n',
      caminho => {
        const linhas = Array.from(lerCsv(caminho));
        expect(linhas).toHaveLength(1);
        expect(linhas[0].number).toBe("559281225939");
        expect(linhas[0].ticket_id).toBe("472111");
        expect(linhas[0].ack).toBe("3");
        expect(linhas[0].fromMe).toBe("false");
        expect(linhas[0].body).toBe("Oi");
        expect(linhas[0].messageId).toBe("3AE6732BDD5C9FEA970B");
        expect(linhas[0].originalName).toBe("");
      }
    );
  });

  /*
   * O caso que quebra qualquer leitura por linha: a assinatura do atendente
   * vem numa linha e o texto na seguinte, DENTRO do campo `body`. Um
   * `split("\n")` partiria a mensagem em duas e o resto viraria coluna
   * inventada — em 51.869 mensagens do arquivo real.
   */
  it("mantém inteiro o corpo que tem quebra de linha", () => {
    comArquivo(
      '"number","ticket_id","createdAt","ack","fromMe","body","mediaType","mediaUrl","messageId","originalName"\n' +
        '"559281225939",472113,"2026-02-21T00:28:38.779Z",2,true,"*Administrador*:\nteste","chat","","3EB03187B8A6FC62804154",\n',
      caminho => {
        const linhas = Array.from(lerCsv(caminho));
        expect(linhas).toHaveLength(1);
        expect(linhas[0].body).toBe("*Administrador*:\nteste");
        expect(linhas[0].mediaType).toBe("chat");
      }
    );
  });

  it("entende aspas dobradas dentro do campo", () => {
    comArquivo(
      '"number","body"\n' + '"5511999999999","ele disse ""oi"" pra mim"\n',
      caminho => {
        const linhas = Array.from(lerCsv(caminho));
        expect(linhas[0].body).toBe('ele disse "oi" pra mim');
      }
    );
  });

  it("entrega a última linha mesmo sem quebra no fim do arquivo", () => {
    comArquivo('"number","body"\n"5511999999999","sem newline final"', caminho => {
      const linhas = Array.from(lerCsv(caminho));
      expect(linhas).toHaveLength(1);
      expect(linhas[0].body).toBe("sem newline final");
    });
  });

  /*
   * O acento tem de sobreviver à fronteira do buffer de leitura (1 MB). Sem o
   * `StringDecoder`, o caractere partido ao meio vira "?" — e o defeito só
   * apareceria depois do primeiro megabyte, ou seja, nunca num teste pequeno.
   */
  it("não corrompe acento espalhado por um arquivo grande", () => {
    const enchimento = "ção-ãé".repeat(200000); // bem acima de 1 MB
    comArquivo(
      `"number","body"\n"5511999999999","${enchimento}"\n`,
      caminho => {
        const linhas = Array.from(lerCsv(caminho));
        expect(linhas[0].body).toBe(enchimento);
        expect(linhas[0].body).not.toContain("�");
      }
    );
  });
});

describe("dataDoAgente", () => {
  /*
   * O Postgres do Supabase exporta `+00`, que NÃO é ISO válido: `Date.parse`
   * devolve NaN e toda comparação com NaN é falsa. Foi assim que uma
   * conferência inteira deste arquivo contra a produção deu "zero em comum" —
   * os dois lados estavam certos e só a data não era legível, sem erro nenhum.
   */
  it("entende o +00 que o Postgres exporta", () => {
    expect(dataDoAgente("2026-08-12 00:05:23.985643+00")).toBe(
      "2026-08-12T00:05:23.985Z"
    );
  });

  it("entende também o fuso completo e o Z", () => {
    expect(dataDoAgente("2026-08-12 00:05:23.985+00:00")).toBe(
      "2026-08-12T00:05:23.985Z"
    );
    expect(dataDoAgente("2026-08-12T00:05:23.985Z")).toBe(
      "2026-08-12T00:05:23.985Z"
    );
  });

  it("data ilegível vira vazio, nunca a data de hoje", () => {
    expect(dataDoAgente("")).toBe("");
    expect(dataDoAgente("nao e data")).toBe("");
  });
});

describe("lerCsvDoAgente", () => {
  const ARQUIVO =
    "id,telefone,role,content,datahora,cliente_id\n" +
    "422914,559284693949,user,Boa noite,2026-08-12 00:21:10.590082+00,igor-ibtech\n" +
    '422917,559284693949,assistant,"Boa noite! Já te explico.",2026-08-12 00:21:43.836887+00,igor-ibtech\n';

  it("traduz as colunas do agente para o formato do importador", () => {
    comArquivo(ARQUIVO, caminho => {
      const linhas = Array.from(lerCsvDoAgente(caminho));
      expect(linhas).toHaveLength(2);
      expect(linhas[0].number).toBe("559284693949");
      expect(linhas[0].fromMe).toBe("false");
      expect(linhas[0].body).toBe("Boa noite");
      expect(linhas[0].createdAt).toBe("2026-08-12T00:21:10.590Z");
    });
  });

  /*
   * É a autoria que este arquivo tem e o CSV do CRM não: `role: assistant` é a
   * IA respondendo, e na conversa isso vira o selo do robô.
   */
  it("marca a resposta do assistant como sendo da IA", () => {
    comArquivo(ARQUIVO, caminho => {
      const linhas = Array.from(lerCsvDoAgente(caminho));
      expect(linhas[1].fromMe).toBe("true");
      expect(linhas[1].origem).toBe("ai");
      // Recebida não leva autor: quem escreveu foi o cliente.
      expect(linhas[0].origem).toBeUndefined();
    });
  });

  /*
   * Enviada entra como 2 ("enviada"), não 3 ("entregue"): sabe-se que o agente
   * mandou, não que a operadora entregou. Afirmar entrega é o erro que pintava
   * de verde mensagem recusada, documentado no CLAUDE.md.
   */
  it("não afirma entrega que não tem como saber", () => {
    comArquivo(ARQUIVO, caminho => {
      const linhas = Array.from(lerCsvDoAgente(caminho));
      expect(linhas[1].ack).toBe("2");
      expect(linhas[0].ack).toBe("0");
    });
  });

  it("não inventa mídia nem id de mensagem", () => {
    comArquivo(ARQUIVO, caminho => {
      const linhas = Array.from(lerCsvDoAgente(caminho));
      expect(linhas[0].mediaUrl).toBe("");
      expect(linhas[0].messageId).toBe("");
      expect(linhas[0].mediaType).toBe("text");
    });
  });
});

describe("classificarNumero", () => {
  it("aceita o telefone brasileiro com e sem o nono dígito", () => {
    expect(classificarNumero("559281225939")).toBe("telefone");
    expect(classificarNumero("5592981225939")).toBe("telefone");
  });

  it("aceita o IGSID de 17 dígitos do Instagram", () => {
    expect(classificarNumero("17841449794283839")).toBe("telefone");
  });

  /*
   * Grupo não existe na Cloud API, e o CRM de origem ainda colava
   * `__deleted__<id>` no jid ao apagar. Importar isso criaria um contato
   * inalcançável a partir de um identificador já corrompido.
   */
  it("recusa o jid de grupo, inclusive o que veio marcado como apagado", () => {
    expect(classificarNumero("559282703078-1601322548")).toBe("grupo");
    expect(classificarNumero("559282703078-1601322548__deleted__473751")).toBe(
      "grupo"
    );
  });

  it("recusa o que não é número", () => {
    expect(classificarNumero("")).toBe("outro");
    expect(classificarNumero("   ")).toBe("outro");
    expect(classificarNumero("abc")).toBe("outro");
    expect(classificarNumero("5511")).toBe("outro");
  });
});

describe("agruparPorIdentidade", () => {
  /*
   * O índice único de `Contacts` é `(number, companyId)`: as duas grafias do
   * mesmo celular passam as duas, viram duas pessoas e a conversa do cliente
   * racha em duas. Foi esse defeito que obrigou a mesclar 43 pares à mão em
   * 2026-07-17 — e no backup real são 20 pares dentro do próprio arquivo.
   */
  it("junta as duas grafias do mesmo celular numa identidade só", () => {
    const mapa = agruparPorIdentidade(["559233008264", "5592933008264"]);
    expect(mapa.get("559233008264")).toBe(mapa.get("5592933008264"));
  });

  it("prefere a grafia SEM o nono dígito, que é como a base está gravada", () => {
    const mapa = agruparPorIdentidade(["5592933008264", "559233008264"]);
    expect(mapa.get("5592933008264")).toBe("559233008264");
  });

  it("não depende da ordem em que os números aparecem no arquivo", () => {
    const a = agruparPorIdentidade(["5592933008264", "559233008264"]);
    const b = agruparPorIdentidade(["559233008264", "5592933008264"]);
    expect(a.get("559233008264")).toBe(b.get("559233008264"));
    expect(a.get("5592933008264")).toBe(b.get("5592933008264"));
  });

  it("NÃO funde pessoas diferentes", () => {
    const mapa = agruparPorIdentidade(["559233008264", "559233008265"]);
    expect(mapa.get("559233008264")).not.toBe(mapa.get("559233008265"));
  });

  it("deixa em paz o que não é celular brasileiro", () => {
    const igsid = "17841449794283839";
    const mapa = agruparPorIdentidade([igsid, "351912345678"]);
    expect(mapa.get(igsid)).toBe(igsid);
    expect(mapa.get("351912345678")).toBe("351912345678");
  });
});

describe("grafiasPossiveis", () => {
  /*
   * A busca no banco tem de perguntar pelas duas grafias. Perguntando só pela
   * do arquivo, o contato gravado na outra não é encontrado — e um segundo
   * contato nasce para a mesma pessoa.
   */
  it("pergunta pelas duas grafias de cada número", () => {
    const grafias = grafiasPossiveis(["559233008264"]);
    expect(grafias).toContain("559233008264");
    expect(grafias).toContain("5592933008264");
  });

  it("não repete grafia quando os números do arquivo são variantes um do outro", () => {
    const grafias = grafiasPossiveis(["559233008264", "5592933008264"]);
    expect(grafias).toHaveLength(2);
  });
});

describe("ackDoBackup", () => {
  /*
   * A escala é a do Baileys nos dois sistemas — 1 pendente, 2 enviada,
   * 3 entregue, 4 lida. A ÚNICA diferença é a falha, que lá é -1 e aqui é 0.
   * Errar isso não dá erro em lugar nenhum: pinta de entregue uma mensagem que
   * a operadora recusou, que é o bug de 2026-08-07 documentado no CLAUDE.md.
   */
  it("traduz a falha de -1 para 0", () => {
    expect(ackDoBackup("-1", true)).toBe(0);
  });

  it("mantém 1 a 4 como estão", () => {
    expect(ackDoBackup("1", true)).toBe(1);
    expect(ackDoBackup("2", true)).toBe(2);
    expect(ackDoBackup("3", true)).toBe(3);
    expect(ackDoBackup("4", true)).toBe(4);
  });

  it("mensagem recebida é sempre 0, como no resto do sistema", () => {
    expect(ackDoBackup("3", false)).toBe(0);
    expect(ackDoBackup("4", false)).toBe(0);
  });

  it("valor ilegível não vira número inventado", () => {
    expect(ackDoBackup("", true)).toBe(0);
    expect(ackDoBackup("abc", true)).toBe(0);
  });

  it("não deixa passar valor acima da escala", () => {
    expect(ackDoBackup("99", true)).toBe(5);
  });
});

describe("tipoDeMidia", () => {
  it("sem arquivo é texto, seja qual for o rótulo da origem", () => {
    expect(tipoDeMidia("text", false)).toBe("conversation");
    expect(tipoDeMidia("chat", false)).toBe("conversation");
    expect(tipoDeMidia("image", false)).toBe("conversation");
  });

  it("colapsa os apelidos de imagem, inclusive figurinha", () => {
    expect(tipoDeMidia("image", true)).toBe("image");
    expect(tipoDeMidia("image/jpeg", true)).toBe("image");
    // A tela não tem caso para "sticker": o balão sairia vazio.
    expect(tipoDeMidia("sticker", true)).toBe("image");
  });

  it("colapsa os apelidos de vídeo e áudio", () => {
    expect(tipoDeMidia("video", true)).toBe("video");
    expect(tipoDeMidia("video/mp4", true)).toBe("video");
    expect(tipoDeMidia("audio", true)).toBe("audio");
    expect(tipoDeMidia("ptt", true)).toBe("audio");
  });

  it("o que não é imagem, áudio nem vídeo continua sendo anexo", () => {
    expect(tipoDeMidia("document", true)).toBe("document");
    expect(tipoDeMidia("application", true)).toBe("application");
  });
});

describe("ehArquivoDeErro", () => {
  /*
   * 7.744 dos 9.613 "vídeos" do backup real têm esta extensão, e todos
   * respondem `text/html` quando buscados: são páginas de erro que o CRM de
   * origem salvou batizando o arquivo pelo content-type. Baixá-las encheria a
   * conversa de balões de vídeo que não tocam.
   */
  it("reconhece a página de erro salva com nome de vídeo", () => {
    expect(
      ehArquivoDeErro(
        "https://storage/o/26a55707_sd5sk9.html-charsetutf-8"
      )
    ).toBe(true);
  });

  it("não confunde com arquivo de verdade", () => {
    expect(ehArquivoDeErro("https://storage/o/foto.jpeg")).toBe(false);
    expect(ehArquivoDeErro("https://storage/o/video.mp4")).toBe(false);
    expect(ehArquivoDeErro("")).toBe(false);
  });
});

describe("nomeDoArquivo", () => {
  it("grava na raiz de public: sem barra no nome", () => {
    const nome = nomeDoArquivo("https://storage/n/a/b/o/pasta/foto.jpeg");
    expect(nome).not.toContain("/");
    expect(nome).toContain("foto.jpeg");
  });

  /*
   * O storage antigo repete o mesmo nome em pastas diferentes. Sem o hash da
   * URL no nome, um arquivo sobrescreveria o outro e a imagem de uma conversa
   * apareceria dentro de outra — falha silenciosa e impossível de rastrear.
   */
  it("não deixa dois arquivos de pastas diferentes colidirem", () => {
    const a = nomeDoArquivo("https://storage/o/pasta-a/foto.jpeg");
    const b = nomeDoArquivo("https://storage/o/pasta-b/foto.jpeg");
    expect(a).not.toBe(b);
  });

  it("é estável: a mesma URL dá sempre o mesmo nome", () => {
    const url = "https://storage/o/pasta/foto.jpeg";
    expect(nomeDoArquivo(url)).toBe(nomeDoArquivo(url));
  });
});

describe("idSintetico", () => {
  const linha = {
    ticket_id: "472111",
    createdAt: "2026-02-21T00:13:07.687Z",
    fromMe: "false",
    body: "Oi"
  };

  /*
   * As mensagens sem id do backup só podem ser reconhecidas pelo próprio
   * conteúdo. Com um uuid, cada rodada gravaria todas de novo — e reimportar
   * duplicaria justamente as linhas mais frágeis.
   */
  it("é determinístico, para reimportar não duplicar", () => {
    expect(idSintetico(linha, 9)).toBe(idSintetico(linha, 9));
  });

  it("separa empresas: o mesmo texto em empresas diferentes não colide", () => {
    expect(idSintetico(linha, 9)).not.toBe(idSintetico(linha, 18));
  });

  it("separa mensagens diferentes do mesmo atendimento", () => {
    expect(idSintetico(linha, 9)).not.toBe(
      idSintetico({ ...linha, body: "Oi de novo" }, 9)
    );
  });
});

describe("corpoParaComparar", () => {
  /*
   * A mesma mensagem tem textos diferentes nos dois sistemas: o CRM antigo
   * escrevia a assinatura do atendente dentro do corpo e o atual não. Sem tirar
   * a assinatura, nada casaria e a janela inteira entraria duplicada na tela.
   */
  it("ignora a assinatura que só um dos sistemas escrevia", () => {
    expect(corpoParaComparar("*Gabriel Batista*:\nbom dia")).toBe(
      corpoParaComparar("bom dia")
    );
  });

  it("ignora caixa e variação de espaço", () => {
    expect(corpoParaComparar("  Bom   Dia\n\n")).toBe(corpoParaComparar("bom dia"));
  });

  it("continua separando mensagens diferentes", () => {
    expect(corpoParaComparar("bom dia")).not.toBe(corpoParaComparar("boa tarde"));
  });

  it("corpo vazio e mídia sem legenda dão a mesma chave vazia", () => {
    expect(corpoParaComparar("")).toBe("");
    expect(corpoParaComparar(null as any)).toBe("");
  });
});

describe("ehMensagemDeTexto", () => {
  /*
   * Só duas classes, de propósito: o `mediaType` exato não sobrevive à
   * comparação entre sistemas — a mesma foto é `image` de um lado e pode ser
   * `media_placeholder` do outro, quando o arquivo não veio. O que precisa ser
   * impedido é um texto casar com um áudio só porque ficaram perto no relógio.
   */
  it("reconhece os apelidos de texto dos dois sistemas", () => {
    expect(ehMensagemDeTexto("conversation")).toBe(true);
    expect(ehMensagemDeTexto("chat")).toBe(true);
    expect(ehMensagemDeTexto("text")).toBe(true);
    expect(ehMensagemDeTexto("")).toBe(true);
  });

  it("mídia não é texto, inclusive a que não veio", () => {
    expect(ehMensagemDeTexto("image")).toBe(false);
    expect(ehMensagemDeTexto("audio")).toBe(false);
    expect(ehMensagemDeTexto("media_placeholder")).toBe(false);
  });
});

describe("temAssinaturaDeAtendente", () => {
  it("reconhece a assinatura que o CRM de origem escrevia no corpo", () => {
    expect(temAssinaturaDeAtendente("*Gabriel Batista*:\nbom dia")).toBe(true);
    expect(temAssinaturaDeAtendente("*Administrador*:\nteste")).toBe(true);
  });

  /*
   * Negrito comum do WhatsApp não é assinatura. Marcar como "respondida por
   * uma pessoa" uma mensagem que talvez tenha saído do agente de IA seria
   * inventar autoria — exatamente o que a regra do `origin` nulo evita.
   */
  it("não confunde com negrito no meio da mensagem", () => {
    expect(temAssinaturaDeAtendente("*promoção* de hoje")).toBe(false);
    expect(temAssinaturaDeAtendente("bom dia *Gabriel*:\nvamos")).toBe(false);
    expect(temAssinaturaDeAtendente("")).toBe(false);
  });

  it("não aceita nome com quebra de linha nem nome quilométrico", () => {
    expect(temAssinaturaDeAtendente("*a\nb*:\ntexto")).toBe(false);
    expect(temAssinaturaDeAtendente(`*${"x".repeat(80)}*:\ntexto`)).toBe(false);
  });
});

describe("nomeNaAssinatura", () => {
  it("devolve o nome de quem assinou", () => {
    expect(nomeNaAssinatura("*Jamili Santos*:\nsó entrar em contato")).toBe(
      "Jamili Santos"
    );
    expect(nomeNaAssinatura("*Administrador*:\nboa noite")).toBe(
      "Administrador"
    );
  });

  it("devolve null quando não há assinatura", () => {
    expect(nomeNaAssinatura("*promoção* de hoje")).toBeNull();
    expect(nomeNaAssinatura("")).toBeNull();
  });

  /*
   * As duas perguntas — "foi uma pessoa?" e "qual pessoa?" — saem da MESMA
   * régua. Divergindo, a mensagem contaria como humana e o nome não seria
   * encontrado: o atendimento iria para a aba Equipe sem atendente nenhum,
   * onde os Relatórios voltariam a contá-lo como IA.
   */
  it("concorda com temAssinaturaDeAtendente em todos os casos", () => {
    const casos = [
      "*Gabriel Batista*:\nbom dia",
      "*promoção* de hoje",
      "bom dia *Gabriel*:\nvamos",
      "*a\nb*:\ntexto",
      `*${"x".repeat(80)}*:\ntexto`,
      ""
    ];
    casos.forEach(corpo => {
      expect(nomeNaAssinatura(corpo) !== null).toBe(
        temAssinaturaDeAtendente(corpo)
      );
    });
  });
});
