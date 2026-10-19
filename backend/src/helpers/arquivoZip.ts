import zlib from "zlib";

/**
 * Monta um .zip SEM compressão (método "store"), sem biblioteca nova.
 *
 * Store e não deflate de propósito: foto e vídeo já chegam comprimidos
 * (JPEG, MP4), e comprimir de novo gastaria CPU da VPS para ganhar quase
 * nada.
 *
 * Os arquivos entram inteiros em memória; quem chama limita o total (ver
 * `MidiasDaConversaService`).
 */

export interface ArquivoDoZip {
  nome: string;
  conteudo: Buffer;
  data?: Date;
}

const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

export const crc32 = (buf: Buffer): number => {
  // Node 20.15+ tem o nativo; a tabela cobre versões mais antigas.
  const nativo = (zlib as any).crc32;
  if (typeof nativo === "function") return nativo(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = TABELA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

/** Data e hora no formato do DOS, que é o que o zip guarda. */
const dataDoDos = (d: Date): { hora: number; dia: number } => {
  const ano = Math.max(d.getFullYear(), 1980);
  return {
    hora:
      (d.getHours() << 11) |
      (d.getMinutes() << 5) |
      Math.floor(d.getSeconds() / 2),
    dia: ((ano - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
};

export const montarZip = (arquivos: ArquivoDoZip[]): Buffer => {
  const partes: Buffer[] = [];
  const central: Buffer[] = [];
  let posicao = 0;

  arquivos.forEach(arquivo => {
    const nome = Buffer.from(arquivo.nome, "utf8");
    const crc = crc32(arquivo.conteudo);
    const tamanho = arquivo.conteudo.length;
    const { hora, dia } = dataDoDos(arquivo.data || new Date());
    // bit 11: o nome está em UTF-8 — sem ele, acento vira lixo no Windows.
    const flags = 0x0800;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(dia, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(tamanho, 18);
    local.writeUInt32LE(tamanho, 22);
    local.writeUInt16LE(nome.length, 26);
    local.writeUInt16LE(0, 28);

    const entrada = Buffer.alloc(46);
    entrada.writeUInt32LE(0x02014b50, 0);
    entrada.writeUInt16LE(20, 4);
    entrada.writeUInt16LE(20, 6);
    entrada.writeUInt16LE(flags, 8);
    entrada.writeUInt16LE(0, 10);
    entrada.writeUInt16LE(hora, 12);
    entrada.writeUInt16LE(dia, 14);
    entrada.writeUInt32LE(crc, 16);
    entrada.writeUInt32LE(tamanho, 20);
    entrada.writeUInt32LE(tamanho, 24);
    entrada.writeUInt16LE(nome.length, 28);
    // extra, comentário, disco, atributos internos e externos: zero
    entrada.writeUInt32LE(posicao, 42);

    partes.push(local, nome, arquivo.conteudo);
    central.push(entrada, nome);
    posicao += local.length + nome.length + tamanho;
  });

  const tamanhoCentral = central.reduce((s, b) => s + b.length, 0);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(tamanhoCentral, 12);
  fim.writeUInt32LE(posicao, 16);

  return Buffer.concat([...partes, ...central, fim]);
};
