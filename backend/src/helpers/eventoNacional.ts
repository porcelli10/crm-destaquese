import {
  dataHoraBrasil,
  escaparXml,
  LeiauteDps,
  leiauteDaDps,
  limparCnpj,
  NAMESPACE_NFSE,
  VERSAO_APLICATIVO,
  VERSAO_POR_LEIAUTE
} from "./dpsNacional";

/*
 * Pedido de registro de EVENTO da NFS-e nacional — hoje só o cancelamento
 * (e101101). Puro: monta o XML sem assinatura.
 *
 * Conferido contra os XSD oficiais (1.00 e 1.01 da NT 009) em 2026-11-09. A
 * primeira versão errava duas coisas que o schema recusa: o Id levava um
 * número de pedido de 3 dígitos no fim (são 59 caracteres: "PRE" + chave de
 * 50 + tipo de evento de 6), e havia um `nPedRegEvento` que não existe no
 * leiaute. Nenhum cancelamento teria passado.
 */

/** @deprecated a versão sai do leiaute (`VERSAO_POR_LEIAUTE`). */
export const VERSAO_EVENTO = VERSAO_POR_LEIAUTE.nt004;
export const EVENTO_CANCELAMENTO = "101101";

export const MOTIVOS_CANCELAMENTO = [
  { codigo: 1, rotulo: "Erro na emissão" },
  { codigo: 2, rotulo: "Serviço não prestado" },
  { codigo: 9, rotulo: "Outros" }
];

/** O portal exige uma justificativa com pelo menos 15 caracteres. */
export const MINIMO_DA_JUSTIFICATIVA = 15;

export const validarCancelamento = (
  codigo: any,
  justificativa: any
): string | null => {
  if (!MOTIVOS_CANCELAMENTO.some(m => m.codigo === Number(codigo))) {
    return "Escolha o motivo do cancelamento.";
  }
  const texto = String(justificativa ?? "").trim();
  if (texto.length < MINIMO_DA_JUSTIFICATIVA) {
    return `Escreva a justificativa com pelo menos ${MINIMO_DA_JUSTIFICATIVA} caracteres.`;
  }
  if (texto.length > 255) return "A justificativa tem no máximo 255 caracteres.";
  return null;
};

export const idDoPedidoDeEvento = (chave: string, tipo: string): string =>
  `PRE${chave}${tipo}`;

export const montarPedidoDeCancelamento = (d: {
  ambiente: "homologacao" | "producao";
  chaveAcesso: string;
  cnpjAutor: string;
  codigoMotivo: number;
  justificativa: string;
  quando: Date;
  /** Ausente = decide pela data e pelo ambiente, como a DPS. */
  leiaute?: LeiauteDps;
}): { id: string; xml: string } => {
  const leiaute = d.leiaute || leiauteDaDps(d.ambiente, d.quando);
  const id = idDoPedidoDeEvento(d.chaveAcesso, EVENTO_CANCELAMENTO);
  const xml =
    `<pedRegEvento xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_POR_LEIAUTE[leiaute]}">` +
    `<infPedReg Id="${id}">` +
    `<tpAmb>${d.ambiente === "producao" ? 1 : 2}</tpAmb>` +
    `<verAplic>${VERSAO_APLICATIVO}</verAplic>` +
    `<dhEvento>${dataHoraBrasil(d.quando)}</dhEvento>` +
    `<CNPJAutor>${limparCnpj(d.cnpjAutor)}</CNPJAutor>` +
    `<chNFSe>${d.chaveAcesso}</chNFSe>` +
    `<e${EVENTO_CANCELAMENTO}>` +
    `<xDesc>Cancelamento de NFS-e</xDesc>` +
    `<cMotivo>${d.codigoMotivo}</cMotivo>` +
    `<xMotivo>${escaparXml(String(d.justificativa).replace(/\s+/g, " ").trim())}</xMotivo>` +
    `</e${EVENTO_CANCELAMENTO}>` +
    `</infPedReg></pedRegEvento>`;
  return { id, xml };
};
