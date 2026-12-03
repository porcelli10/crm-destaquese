import PDFDocument from "pdfkit";

import { coresDaOs } from "../../helpers/corDaOs";
import {
  ACESSORIOS_DA_COMPRA,
  ACESSORIOS_DA_VENDA,
  lerCondicoes,
  TIPOS_DE_APARELHO,
  tipoDeAparelho,
  usaImei,
  listaDeChaves,
  numero
} from "../../helpers/aparelhoUsado";
import { logger } from "../../utils/logger";

/*
 * Os dois termos do aparelho usado, no desenho do documento da Oficial TI
 * (Termos_Oficial_TI.pdf): aquisição (o vendedor declara que o aparelho é
 * dele e livre de restrição) e venda com garantia (o comprador declara que
 * conferiu o aparelho).
 *
 * O TERMO DE VENDA NUNCA TEM CUSTO. Ele recebe só o que vai para o cliente:
 * o aparelho, o comprador e o preço final. Não há campo de custo na entrada
 * deste módulo — o sigilo é por construção, não por um `if`.
 *
 * PDFKit (JS puro): a imagem do backend é alpine, sem Chromium.
 */

const GRAY = "#555555";
const TINTA = "#1A1A1A";
const FAIXA = "#EEF2F7";

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"
];

export const dinheiroBr = (v: any): string => {
  const [int, dec] = numero(v).toFixed(2).split(".");
  return `R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
};

/** "16 de novembro de 2026", no dia civil do Brasil. */
export const dataPorExtenso = (quando: Date | string | null): string => {
  const d = quando ? new Date(quando) : new Date();
  const br = new Date(d.getTime() - 3 * 60 * 60 * 1000);
  return `${br.getUTCDate()} de ${MESES[br.getUTCMonth()]} de ${br.getUTCFullYear()}`;
};

const valor = (v: any): string => {
  const t = String(v ?? "").trim();
  return t || "—";
};

export interface Loja {
  nome: string;
  cidade: string | null;
  logoPath: string | null;
  cor: string | null;
}

/** Cabeçalho, títulos de seção, linhas de campo e caixinhas. */
const ferramentas = (doc: any, loja: Loja, titulo: string, rodape: string) => {
  const cores = coresDaOs(loja.cor);
  const left = doc.page.margins.left;
  const largura = doc.page.width - left - doc.page.margins.right;

  const cabecalho = () => {
    let y = 34;
    if (loja.logoPath) {
      try {
        doc.image(loja.logoPath, left, y, { fit: [150, 40], valign: "center" });
      } catch (err) {
        logger.warn(`[aparelho-usado] logo não desenhada: ${err}`);
      }
    }
    doc
      .fillColor(TINTA)
      .font("Helvetica-Bold")
      .fontSize(18)
      .text(loja.nome.toUpperCase(), left, y + 2, { width: largura, align: "center" });
    y = doc.y + 4;
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor(cores.texto)
      .text(titulo, left, y, { width: largura, align: "center" });
    y = doc.y + 6;
    doc.rect(left, y, largura, 2).fill(cores.marca);
    doc.y = y + 12;
    doc.fillColor(TINTA);
  };

  const secao = (t: string) => {
    if (doc.y > doc.page.height - 140) doc.addPage();
    const y = doc.y + 4;
    doc.rect(left, y, largura, 18).fill(FAIXA);
    doc.rect(left, y, 3, 18).fill(cores.marca);
    doc
      .fillColor(TINTA)
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .text(t, left + 10, y + 5, { width: largura - 14 });
    doc.y = y + 26;
  };

  /** Uma linha com vários "Rótulo: valor", em colunas de largura relativa. */
  const linha = (campos: { rotulo: string; valor: any; peso?: number }[]) => {
    if (doc.y > doc.page.height - 90) doc.addPage();
    const pesos = campos.map(c => c.peso || 1);
    const total = pesos.reduce((s, p) => s + p, 0);
    const y = doc.y;
    let x = left;
    let maiorAltura = 0;
    campos.forEach((c, i) => {
      const w = (largura * pesos[i]) / total - 8;
      doc.font("Helvetica-Bold").fontSize(9).fillColor(GRAY);
      const rotulo = `${c.rotulo}: `;
      const wr = doc.widthOfString(rotulo);
      doc.text(rotulo, x, y, { width: wr + 2, lineBreak: false });
      doc
        .font("Helvetica")
        .fontSize(9.5)
        .fillColor(TINTA)
        .text(valor(c.valor), x + wr, y, { width: Math.max(w - wr, 30) });
      maiorAltura = Math.max(maiorAltura, doc.y - y);
      x += (largura * pesos[i]) / total;
    });
    doc
      .moveTo(left, y + maiorAltura + 2)
      .lineTo(left + largura, y + maiorAltura + 2)
      .lineWidth(0.4)
      .strokeColor("#D7DCE3")
      .stroke();
    doc.y = y + maiorAltura + 8;
  };

  /** "Rótulo: [x] A  [ ] B  [ ] C" — as caixinhas do documento de papel. */
  const caixas = (
    grupos: { rotulo: string; opcoes: { texto: string; marcado: boolean }[] }[]
  ) => {
    if (doc.y > doc.page.height - 90) doc.addPage();
    let x = left;
    let y = doc.y;
    const fim = left + largura;
    const quebra = () => {
      x = left;
      y += 16;
    };

    grupos.forEach(g => {
      doc.font("Helvetica-Bold").fontSize(9);
      const r = `${g.rotulo}: `;
      const wr = doc.widthOfString(r);
      if (x > left && x + wr + 40 > fim) quebra();
      doc.fillColor(GRAY).text(r, x, y, { lineBreak: false });
      x += wr + 2;

      g.opcoes.forEach(o => {
        doc.font("Helvetica").fontSize(9.5);
        const w = 13 + doc.widthOfString(o.texto) + 10;
        if (x + w > fim) quebra();
        doc.rect(x, y, 9, 9).lineWidth(0.8).strokeColor(TINTA).stroke();
        if (o.marcado) {
          doc
            .moveTo(x + 2, y + 4.5)
            .lineTo(x + 4, y + 7)
            .lineTo(x + 7.5, y + 2)
            .lineWidth(1.4)
            .strokeColor(cores.texto)
            .stroke();
        }
        doc.fillColor(TINTA).text(o.texto, x + 13, y, { lineBreak: false });
        x += w;
      });
      x += 10;
    });

    doc.x = left;
    doc.y = y + 18;
  };

  /**
   * Texto com trechos em negrito marcados como `**assim**`, igual aos
   * destaques do termo de papel. PDFKit alterna a fonte entre pedaços com
   * `continued`, e o justificado vale para o parágrafo inteiro.
   */
  const rico = (t: string, x: number, y: number, width: number) => {
    const partes = t.split("**");
    // O PDFKit come o espaço do INÍCIO de um pedaço emendado ("estéticodo"):
    // ele passa para o fim do pedaço anterior.
    for (let i = 1; i < partes.length; i += 1) {
      if (partes[i].startsWith(" ")) {
        partes[i - 1] += " ";
        partes[i] = partes[i].slice(1);
      }
    }
    // Com `continued`, o justificado estica a última linha de cada pedaço
    // ("exclusivamente     para     defeitos"). Texto com negrito vai à esquerda.
    const align = partes.length > 1 ? "left" : "justify";
    doc.fontSize(9).fillColor(TINTA);
    partes.forEach((parte, i) => {
      const ultima = i === partes.length - 1;
      doc.font(i % 2 === 1 ? "Helvetica-Bold" : "Helvetica");
      if (i === 0) {
        doc.text(parte, x, y, { width, align, continued: !ultima });
      } else {
        doc.text(parte, { continued: !ultima });
      }
    });
    doc.font("Helvetica");
  };

  const paragrafo = (t: string) => {
    rico(t, left, doc.y, largura);
    doc.moveDown(0.3);
  };

  const topicos = (itens: string[]) => {
    itens.forEach(t => {
      if (doc.y > doc.page.height - 80) doc.addPage();
      const y = doc.y;
      doc.font("Helvetica").fontSize(9).fillColor(TINTA).text("•", left + 4, y);
      rico(t, left + 16, y, largura - 16);
      doc.moveDown(0.25);
    });
  };

  const localEData = (quando: Date | string | null) => {
    doc.moveDown(0.6);
    const cidade = loja.cidade || "____________________";
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor(TINTA)
      .text(`${cidade}, ${dataPorExtenso(quando)}.`, left, doc.y, {
        width: largura,
        align: "center"
      });
  };

  const assinaturas = (
    esquerda: { titulo: string; sub: string },
    direita: { titulo: string; sub: string }
  ) => {
    if (doc.y > doc.page.height - 130) doc.addPage();
    const y = doc.y + 44;
    const meia = largura / 2 - 14;
    [esquerda, direita].forEach((a, i) => {
      const x = left + i * (meia + 28);
      doc.moveTo(x, y).lineTo(x + meia, y).lineWidth(1).strokeColor(TINTA).stroke();
      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor(TINTA)
        .text(a.titulo, x, y + 6, { width: meia, align: "center" });
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor(GRAY)
        .text(a.sub, x, doc.y + 1, { width: meia, align: "center" });
    });
    doc.y = y + 40;
  };

  const rodapes = () => {
    const faixa = doc.bufferedPageRange();
    for (let i = 0; i < faixa.count; i += 1) {
      doc.switchToPage(faixa.start + i);
      // Escrever abaixo da margem inferior faz o PDFKit abrir página nova (e
      // cada rodapé virava uma página em branco). Zerar a margem só aqui.
      const margemOriginal = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const y = doc.page.height - 34;
      doc
        .moveTo(left, y - 6)
        .lineTo(left + largura, y - 6)
        .lineWidth(0.4)
        .strokeColor("#D7DCE3")
        .stroke();
      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor(GRAY)
        .text(rodape, left, y, { width: largura / 2, lineBreak: false })
        .text(`Página ${i + 1} de ${faixa.count}`, left + largura / 2, y, {
          width: largura / 2,
          align: "right",
          lineBreak: false
        });
      doc.page.margins.bottom = margemOriginal;
    }
  };

  /**
   * Anexo com as fotos do aparelho, numa grade de 3 colunas. Vai DEPOIS das
   * assinaturas: o termo continua cabendo numa página e as fotos, numa
   * segunda. `doc.image` não anda o cursor (ver o PDF da conversa no
   * CLAUDE.md), então a altura de cada linha é somada à mão.
   */
  const anexoDeFotos = (titulo: string, caminhos: string[]) => {
    if (!caminhos.length) return;
    doc.addPage();
    secao(titulo);
    const colunas = 3;
    const vao = 10;
    const larguraDaCelula = (largura - vao * (colunas - 1)) / colunas;
    const alturaDaCelula = larguraDaCelula * 1.25;
    let y = doc.y;
    caminhos.forEach((caminho, i) => {
      const coluna = i % colunas;
      if (coluna === 0 && i > 0) y += alturaDaCelula + vao;
      if (y + alturaDaCelula > doc.page.height - doc.page.margins.bottom - 20) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      const x = left + coluna * (larguraDaCelula + vao);
      doc.rect(x, y, larguraDaCelula, alturaDaCelula).lineWidth(0.5).strokeColor("#D7DCE3").stroke();
      try {
        doc.image(caminho, x + 3, y + 3, {
          fit: [larguraDaCelula - 6, alturaDaCelula - 6],
          align: "center",
          valign: "center"
        });
      } catch (err) {
        logger.warn(`[aparelho-usado] foto não desenhada no termo: ${err}`);
        doc
          .font("Helvetica")
          .fontSize(8)
          .fillColor(GRAY)
          .text("Foto indisponível", x, y + alturaDaCelula / 2 - 4, {
            width: larguraDaCelula,
            align: "center"
          });
      }
    });
    doc.x = left;
    doc.y = y + alturaDaCelula + vao;
  };

  return { cabecalho, secao, linha, caixas, paragrafo, topicos, localEData, assinaturas, anexoDeFotos, rodapes, left, largura };
};

const marcar = (chaves: string[], lista: { chave: string; rotulo: string }[]) =>
  lista.map(o => ({ texto: o.rotulo, marcado: chaves.includes(o.chave) }));

const capacidadeECor = (a: any) => [a.capacity, a.color].filter(Boolean).join(" / ");
const marcaEModelo = (a: any) => [a.brand, a.model].filter(Boolean).join(" ");
const bateria = (a: any) => {
  const saude =
    a.batteryHealth === null || a.batteryHealth === undefined ? "" : `${a.batteryHealth}%`;
  const ciclos =
    a.batteryCycles === null || a.batteryCycles === undefined ? "" : `${a.batteryCycles} ciclos`;
  return [saude, ciclos].filter(Boolean).join(" · ") || "—";
};

/** IMEI 1 e 2 no celular/tablet; número de série no notebook e nos outros. */
const identificacao = (a: any) =>
  usaImei(a.deviceType)
    ? [
        { rotulo: "IMEI 1", valor: a.imei1 },
        { rotulo: "IMEI 2", valor: a.imei2 }
      ]
    : [
        { rotulo: "Tipo", valor: TIPOS_DE_APARELHO.find(x => x.chave === tipoDeAparelho(a.deviceType))?.rotulo },
        { rotulo: "Número de Série", valor: a.imei1 }
      ];

/** Termo de responsabilidade — aquisição de aparelho usado. */
export const termoDeCompra = (
  aparelho: any,
  loja: Loja,
  fotos: string[] = []
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 44, bufferPages: true });
    const partes: Buffer[] = [];
    doc.on("data", (c: Buffer) => partes.push(c));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);

    try {
      const t = ferramentas(
        doc,
        loja,
        "TERMO DE RESPONSABILIDADE – AQUISIÇÃO DE APARELHO USADO",
        `${loja.nome} – Termo de Aquisição · Aparelho nº ${String(aparelho.number).padStart(4, "0")}`
      );
      const nome = loja.nome;

      t.cabecalho();

      t.secao("1. IDENTIFICAÇÃO DO VENDEDOR (RESPONSÁVEL PELA ENTREGA)");
      t.linha([
        { rotulo: "Nome Completo", valor: aparelho.sellerName, peso: 2 },
        { rotulo: "CPF", valor: aparelho.sellerDocument, peso: 1 }
      ]);
      t.linha([
        { rotulo: "RG", valor: aparelho.sellerRg, peso: 1 },
        { rotulo: "Telefone / WhatsApp", valor: aparelho.sellerPhone, peso: 2 }
      ]);
      t.linha([{ rotulo: "Endereço", valor: aparelho.sellerAddress }]);

      t.secao("2. APARELHO ENTREGUE (USADO)");
      t.linha([
        { rotulo: "Marca / Modelo", valor: marcaEModelo(aparelho), peso: 3 },
        { rotulo: "Capacidade / Cor", valor: capacidadeECor(aparelho), peso: 2 }
      ]);
      t.linha(identificacao(aparelho));
      t.linha([
        { rotulo: "Saúde da Bateria", valor: bateria(aparelho) },
        { rotulo: "Valor Pago ao Vendedor", valor: dinheiroBr(aparelho.purchasePrice) }
      ]);
      const acessorios = listaDeChaves(aparelho.accessories, ACESSORIOS_DA_COMPRA);
      t.caixas([
        {
          rotulo: "Acompanha",
          opcoes: [
            ...marcar(acessorios, ACESSORIOS_DA_COMPRA),
            {
              texto: `Outros: ${aparelho.accessoriesOther || "________"}`,
              marcado: Boolean(String(aparelho.accessoriesOther || "").trim())
            }
          ]
        }
      ]);

      t.secao("3. CONDIÇÕES DECLARADAS E VERIFICADAS");
      const c = lerCondicoes(aparelho.conditions);
      t.caixas([
        {
          rotulo: "Marcas de uso",
          opcoes: [
            { texto: "Não", marcado: c.marcasDeUso === "nao" },
            { texto: "Sim", marcado: c.marcasDeUso === "sim" }
          ]
        },
        {
          rotulo: "Tela",
          opcoes: [
            { texto: "OK", marcado: c.tela === "ok" },
            { texto: "Marcas", marcado: c.tela === "marcas" },
            { texto: "Trocada", marcado: c.tela === "trocada" }
          ]
        },
        ...(tipoDeAparelho(aparelho.deviceType) === "notebook"
          ? [
              { rotulo: "Teclado", opcoes: [{ texto: "OK", marcado: c.teclado === "ok" }, { texto: "Com defeito", marcado: c.teclado === "defeito" }] },
              { rotulo: "Trackpad", opcoes: [{ texto: "OK", marcado: c.trackpad === "ok" }, { texto: "Com defeito", marcado: c.trackpad === "defeito" }] },
              { rotulo: "Portas", opcoes: [{ texto: "OK", marcado: c.portas === "ok" }, { texto: "Com defeito", marcado: c.portas === "defeito" }] }
            ]
          : [
              { rotulo: "Câmeras", opcoes: [{ texto: "OK", marcado: c.cameras === "ok" }] },
              { rotulo: "Face/Touch ID", opcoes: [{ texto: "OK", marcado: c.biometria === "ok" }] }
            ])
      ]);
      t.linha([{ rotulo: "Observação Técnica", valor: aparelho.technicalNote }]);

      t.secao("4. DECLARAÇÕES E RESPONSABILIDADES DO VENDEDOR");
      t.topicos([
        `Declaro, sob as penas da lei, que sou o legítimo responsável pela comercialização e entrega do aparelho acima descrito à loja **${nome}**, tendo a livre disposição sobre o mesmo.`,
        "Declaro que as informações fornecidas neste documento são verdadeiras e que o aparelho **não é objeto de furto, roubo, apropriação indébita, fraude, financiamento em aberto, restrição de uso junto a operadoras (blacklist), acionamento de seguro ou de qualquer outro impedimento de circulação ou comercialização**.",
        "Declaro que a conta Apple ID / Google anterior foi devidamente removida e que todos os mecanismos de segurança foram desativados, permitindo a plena utilização posterior pela loja.",
        "Declaro ter tido total ciência da inspeção técnica inicial realizada no ato da negociação, constatando a existência de eventuais avarias, marcas, danos líquidos, quedas ou manutenções anteriores.",
        "Estou ciente de que o valor de compra foi fixado com base na avaliação presencial, não cabendo revisões posteriores após a concretização da venda."
      ]);

      t.secao("5. CONFERÊNCIA E ACEITE");
      t.paragrafo(
        "O vendedor declara estar de acordo com a avaliação técnica e o valor pago, nos termos da legislação aplicável. O vendedor declara estar ciente de que, caso seja posteriormente identificada restrição de propriedade, bloqueio, impedimento de uso, fraude ou qualquer outra irregularidade anterior à entrega, **a responsabilidade cível e criminal recairá exclusiva e integralmente sobre o vendedor qualificado neste termo**, respondendo por eventuais perdas e danos causados à loja ou a terceiros."
      );

      t.localEData(aparelho.purchasedAt);
      t.assinaturas(
        { titulo: "VENDEDOR", sub: `CPF: ${aparelho.sellerDocument || "_____________________"}` },
        { titulo: `${nome.toUpperCase()} / RESPONSÁVEL`, sub: "Documento Interno" }
      );
      t.anexoDeFotos("ANEXO – FOTOS DO APARELHO NO ATO DA AQUISIÇÃO", fotos);
      t.rodapes();
      doc.end();
    } catch (err) {
      reject(err);
    }
  });

/**
 * Termo de venda e garantia. Recebe o aparelho já SERIALIZADO para o cliente:
 * quem chama passa só os campos públicos, sem custo nenhum.
 */
export const termoDeVenda = (
  aparelho: any,
  loja: Loja,
  fotos: string[] = []
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 44, bufferPages: true });
    const partes: Buffer[] = [];
    doc.on("data", (c: Buffer) => partes.push(c));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);

    try {
      const novo = aparelho.condition === "novo";
      const t = ferramentas(
        doc,
        loja,
        novo ? "TERMO DE VENDA E GARANTIA DE APARELHO NOVO" : "TERMO DE VENDA E GARANTIA DE APARELHO USADO",
        `${loja.nome} – Termo de Venda e Garantia · Aparelho nº ${String(aparelho.number).padStart(4, "0")}`
      );
      const nome = loja.nome;
      t.cabecalho();

      t.secao("1. IDENTIFICAÇÃO DO COMPRADOR");
      t.linha([
        { rotulo: "Nome Completo", valor: aparelho.buyerName, peso: 2 },
        { rotulo: "CPF", valor: aparelho.buyerDocument, peso: 1 }
      ]);
      t.linha([
        { rotulo: "RG", valor: aparelho.buyerRg, peso: 1 },
        { rotulo: "Telefone / WhatsApp", valor: aparelho.buyerPhone, peso: 2 }
      ]);
      t.linha([{ rotulo: "Endereço", valor: aparelho.buyerAddress }]);

      t.secao("2. IDENTIFICAÇÃO DO APARELHO VENDIDO");
      t.linha([
        { rotulo: "Marca / Modelo", valor: marcaEModelo(aparelho), peso: 3 },
        { rotulo: "Capacidade / Cor", valor: capacidadeECor(aparelho), peso: 2 }
      ]);
      // Novo pode não ter IMEI cadastrado: a linha só sai com algum valor.
      if (!novo || aparelho.imei1) t.linha(identificacao(aparelho));
      t.linha(
        novo
          ? [
              { rotulo: "Condição", valor: "Novo" },
              { rotulo: "Valor da Venda", valor: dinheiroBr(aparelho.salePrice) }
            ]
          : [
              { rotulo: "Saúde da Bateria", valor: bateria(aparelho) },
              { rotulo: "Valor da Venda", valor: dinheiroBr(aparelho.salePrice) }
            ]
      );
      const forma = String(aparelho.salePaymentMethod || "").toLowerCase();
      const acessorios = listaDeChaves(aparelho.saleAccessories, ACESSORIOS_DA_VENDA);
      t.caixas([
        {
          rotulo: "Forma de Pagamento",
          opcoes: [
            { texto: "Pix", marcado: forma === "pix" },
            { texto: "Dinheiro", marcado: forma === "dinheiro" },
            { texto: "Cartão (Débito/Crédito)", marcado: forma.startsWith("cartão") },
            ...(forma === "transferência" ? [{ texto: "Transferência", marcado: true }] : [])
          ]
        },
        { rotulo: "Acompanha", opcoes: marcar(acessorios, ACESSORIOS_DA_VENDA) }
      ]);

      t.secao("3. CONDIÇÕES DO APARELHO NO ATO DA VENDA");
      t.paragrafo(
        novo
          ? "O comprador declara ter recebido o aparelho **novo**, conferido a embalagem e os acessórios, e testado o funcionamento no ato da compra."
          : "O comprador declara ter inspecionado o aparelho no ato da compra, testado todas as funções (câmeras, áudio, Wi-Fi, redes móveis, Face ID / Touch ID) e estar ciente do **estado estético** do aparelho (marcas de uso, riscos ou detalhes informados previamente pela loja)."
      );

      t.secao("4. TERMOS DE GARANTIA");
      const dias = numero(aparelho.warrantyDays);
      // O texto da garantia escrito no cadastro (ex.: "1 ano de garantia Apple").
      if (aparelho.warrantyNote) t.paragrafo(String(aparelho.warrantyNote));
      t.topicos([
        dias > 0
          ? `A loja **${nome}** concede garantia legal/contratual pelo período de ${dias} dias, **exclusivamente para defeitos de funcionamento técnico** das peças cobertas.`
          : `A loja **${nome}** concede a garantia legal prevista no Código de Defesa do Consumidor, **exclusivamente para defeitos de funcionamento técnico** das peças cobertas.`,
        "**A garantia ANULA-SE imediatamente** em casos de:"
      ]);
      [
        "a. Quedas, impactos ou amassados posteriores à entrega.",
        "b. Danos causados por contato com água ou líquidos (oxidação).",
        "c. Sinais de violação do aparelho, tentativa de conserto por terceiros ou abertura do dispositivo.",
        "d. Bloqueios de conta (iCloud/Google) gerados por esquecimento de senha do próprio comprador."
      ].forEach(l => {
        doc.font("Helvetica").fontSize(9).fillColor(TINTA).text(l, t.left + 28, doc.y, {
          width: t.largura - 28
        });
        doc.moveDown(0.15);
      });

      t.localEData(aparelho.soldAt);
      t.assinaturas(
        { titulo: "COMPRADOR", sub: `CPF: ${aparelho.buyerDocument || "_____________________"}` },
        { titulo: `${nome.toUpperCase()} / RESPONSÁVEL`, sub: "Comprovante de Venda e Garantia" }
      );
      t.anexoDeFotos("ANEXO – FOTOS DO APARELHO NO ATO DA VENDA", fotos);
      t.rodapes();
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
