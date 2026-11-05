import { dataHoraBrasil, escaparXml, NAMESPACE_NFSE, VERSAO_APLICATIVO } from "./dpsNacional";

/*
 * Pedido de registro de EVENTO da NFS-e nacional — hoje só o cancelamento
 * (e101101). Puro: monta o XML sem assinatura.
 *
 * CONFERIR no primeiro cancelamento real, como a DPS: o Id do `infPedReg`
 * ("PRE" + chave de 50 + tipo de evento 6 + número do pedido 3) e a versão.
 * O motivo da recusa do portal diz o que ajustar.
 */

export const VERSAO_EVENTO = "1.00";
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

export const idDoPedidoDeEvento = (chave: string, tipo: string, numero = 1): string =>
  `PRE${chave}${tipo}${String(numero).padStart(3, "0")}`;

export const montarPedidoDeCancelamento = (d: {
  ambiente: "homologacao" | "producao";
  chaveAcesso: string;
  cnpjAutor: string;
  codigoMotivo: number;
  justificativa: string;
  quando: Date;
  numeroPedido?: number;
}): { id: string; xml: string } => {
  const numero = d.numeroPedido || 1;
  const id = idDoPedidoDeEvento(d.chaveAcesso, EVENTO_CANCELAMENTO, numero);
  const xml =
    `<pedRegEvento xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_EVENTO}">` +
    `<infPedReg Id="${id}">` +
    `<tpAmb>${d.ambiente === "producao" ? 1 : 2}</tpAmb>` +
    `<verAplic>${VERSAO_APLICATIVO}</verAplic>` +
    `<dhEvento>${dataHoraBrasil(d.quando)}</dhEvento>` +
    `<CNPJAutor>${String(d.cnpjAutor).replace(/\D/g, "")}</CNPJAutor>` +
    `<chNFSe>${d.chaveAcesso}</chNFSe>` +
    `<nPedRegEvento>${numero}</nPedRegEvento>` +
    `<e${EVENTO_CANCELAMENTO}>` +
    `<xDesc>Cancelamento de NFS-e</xDesc>` +
    `<cMotivo>${d.codigoMotivo}</cMotivo>` +
    `<xMotivo>${escaparXml(String(d.justificativa).replace(/\s+/g, " ").trim())}</xMotivo>` +
    `</e${EVENTO_CANCELAMENTO}>` +
    `</infPedReg></pedRegEvento>`;
  return { id, xml };
};
