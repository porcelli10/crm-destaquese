import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import FiscalSetting from "../../models/FiscalSetting";
import ServiceInvoice from "../../models/ServiceInvoice";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import { decifrar } from "../../helpers/segredoDeIntegracao";
import { descontoDoServico, montarDps } from "../../helpers/dpsNacional";
import {
  faltaNoEndereco,
  lerDocumento,
  pendenciasDaNfse,
  subtotaisDaOs
} from "../../helpers/tomadorDaNota";
import { logger } from "../../utils/logger";
import { paraTela, reservarNumeroDps } from "./ConfiguracaoFiscalService";
import { abrirChaveECertificado, CertificadoInvalido } from "./certificadoA1";
import { assinarDps, assinarXml } from "./assinarDps";
import {
  MOTIVOS_CANCELAMENTO,
  montarPedidoDeCancelamento,
  validarCancelamento
} from "../../helpers/eventoNacional";
import {
  baixarDanfse,
  buscarNfse,
  consultarDps,
  Credencial,
  enviarDps,
  enviarEvento,
  ResultadoDoEnvio
} from "./sefinNacional";

/*
 * Emissão da NFS-e a partir da O.S. (Fase 3).
 *
 * A ordem é o desenho:
 *   1. confere tudo (pendências, nota já existente, certificado);
 *   2. reserva o número da DPS (UPDATE condicional — nunca repete);
 *   3. monta e assina a DPS;
 *   4. GRAVA a nota como "processando" — antes de enviar;
 *   5. envia, e aplica o resultado.
 *
 * Gravar antes de enviar é o que torna a queda segura: se o processo morrer
 * ou o portal não responder, a linha "processando" existe, bloqueia uma
 * segunda emissão da mesma O.S. (índice parcial) e guarda a DPS EXATA que
 * foi mandada — o "Consultar no portal" pergunta por ela e, se não chegou,
 * reenvia a MESMA, com o mesmo número. Emitir outra às cegas poderia gerar
 * duas notas para o mesmo conserto.
 */

/** O que a tela recebe de uma nota: sem os XMLs. */
export const notaParaTela = (n: ServiceInvoice) => ({
  id: n.id,
  serviceOrderId: n.serviceOrderId,
  ambiente: n.ambiente,
  serie: n.serie,
  numeroDps: Number(n.numeroDps),
  status: n.status,
  chaveAcesso: n.chaveAcesso,
  numeroNfse: n.numeroNfse,
  valorServico: Number(n.valorServico),
  tomadorNome: n.tomadorNome,
  motivo: n.motivo,
  autorizadaEm: n.autorizadaEm,
  canceladaEm: n.canceladaEm,
  motivoCancelamento: n.motivoCancelamento,
  createdAt: n.createdAt,
  temXml: Boolean(n.nfseXml),
  leiaute: n.leiaute || null
});

export const credencialDaEmpresa = (cfg: FiscalSetting): Credencial => {
  if (!cfg.certificadoPfx || !cfg.certificadoSenha) {
    throw new AppError("Envie o certificado A1 em Configurações › Nota fiscal.");
  }
  const pfx = decifrar(cfg.certificadoPfx);
  const senha = decifrar(cfg.certificadoSenha);
  if (pfx === null || senha === null) {
    throw new AppError(
      "Não deu para abrir o certificado guardado. Envie o certificado de novo em Configurações › Nota fiscal."
    );
  }
  if (cfg.certificadoValidoAte && new Date(cfg.certificadoValidoAte) < new Date()) {
    throw new AppError("O certificado A1 está vencido. Envie um novo em Configurações › Nota fiscal.");
  }
  try {
    return abrirChaveECertificado(Buffer.from(pfx, "base64"), senha);
  } catch (err) {
    if (err instanceof CertificadoInvalido) throw new AppError(err.message);
    throw err;
  }
};

const descricaoDoServico = (os: ServiceOrder, cfg: FiscalSetting): string => {
  if (cfg.descricaoServico && cfg.descricaoServico.trim()) {
    return `${cfg.descricaoServico.trim()} (O.S. nº ${os.number})`;
  }
  const servicos = (os.items || [])
    .filter(i => i.type !== "peca")
    .map(i => i.description)
    .filter(Boolean)
    .join(", ");
  const aparelho = [os.equipmentType, os.brand, os.model].filter(Boolean).join(" ");
  return [
    servicos || "Serviço de assistência técnica",
    aparelho ? `— ${aparelho}` : "",
    `(O.S. nº ${os.number})`
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * Baixa e guarda o DANFSe oficial assim que a nota é autorizada. Sem
 * `await`: o portal do PDF oscila, e a emissão já deu certo — falhar aqui
 * não pode parecer falha da nota. Quem pedir o PDF depois tenta de novo.
 */
const guardarDanfseEmSegundoPlano = (nota: ServiceInvoice, cred: Credencial) => {
  if (!nota.chaveAcesso) return;
  baixarDanfse(nota.ambiente as any, cred, nota.chaveAcesso)
    .then(async r => {
      if (r.tipo === "ok") {
        await nota.update({ danfsePdf: r.pdf, danfseBaixadoEm: new Date() } as any);
      } else {
        logger.warn(`[nfse] nota ${nota.id}: DANFSe ainda não disponível — ${r.motivo}`);
      }
    })
    .catch(err => logger.warn(`[nfse] nota ${nota.id}: falha ao guardar o DANFSe: ${err}`));
};

const aplicarResultado = async (nota: ServiceInvoice, r: ResultadoDoEnvio) => {
  if (r.tipo === "autorizada") {
    await nota.update({
      status: "autorizada",
      chaveAcesso: r.chaveAcesso,
      numeroNfse: r.numeroNfse,
      nfseXml: r.nfseXml,
      autorizadaEm: new Date(),
      motivo: r.alertas.length ? `Alertas do portal: ${r.alertas.join(" · ")}` : null
    } as any);
    return;
  }
  if (r.tipo === "rejeitada") {
    await nota.update({ status: "rejeitada", motivo: r.motivo } as any);
    return;
  }
  await nota.update({
    motivo: `${r.motivo} Use "Consultar no portal" antes de emitir de novo.`
  } as any);
};

export const emitirNfseDaOs = async ({
  serviceOrderId,
  companyId,
  userId
}: {
  serviceOrderId: number | string;
  companyId: number;
  userId: number;
}) => {
  const os = await ServiceOrder.findOne({
    where: { id: serviceOrderId, companyId },
    include: [{ model: ServiceOrderItem, as: "items" }]
  });
  if (!os) throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);

  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  if (!cfg) {
    throw new AppError("Configure a nota fiscal em Configurações › Nota fiscal.");
  }

  const items = (os.items || []).map(i => ({
    type: i.type,
    quantity: Number(i.quantity),
    unitPrice: Number(i.unitPrice)
  }));
  const osPlano = os.get({ plain: true }) as any;

  const { pendencias } = pendenciasDaNfse(osPlano, items, paraTela(cfg).faltando);
  if (pendencias.length) {
    throw new AppError(`Antes de emitir: ${pendencias.join(" ")}`);
  }

  const existente = await ServiceInvoice.findOne({
    where: {
      serviceOrderId: os.id,
      ambiente: cfg.ambiente,
      status: { [Op.in]: ["processando", "autorizada"] }
    }
  });
  if (existente?.status === "autorizada") {
    throw new AppError(
      `Esta O.S. já tem a NFS-e nº ${existente.numeroNfse || "(sem número)"} autorizada.`
    );
  }
  if (existente) {
    throw new AppError(
      'Há uma emissão desta O.S. sem resposta do portal. Use "Consultar no portal" antes de emitir outra.'
    );
  }

  const cred = credencialDaEmpresa(cfg);

  const reserva = await reservarNumeroDps(companyId);
  if (!reserva) throw new AppError("Configure a nota fiscal em Configurações › Nota fiscal.");

  const { servicos, pecas } = subtotaisDaOs(items);
  const desconto = descontoDoServico(Number(os.discount) || 0, servicos, pecas);
  const doc = lerDocumento(os.customerDocument);
  const enderecoCompleto = faltaNoEndereco(osPlano).length === 0;
  const emitidaEm = new Date(Date.now() - 60 * 1000); // folga para o relógio do portal

  const { id: idDps, xml, leiaute } = montarDps({
    ambiente: cfg.ambiente === "producao" ? "producao" : "homologacao",
    emitidaEm,
    serie: reserva.serie,
    numero: reserva.numero,
    prestador: {
      cnpj: cfg.cnpj,
      inscricaoMunicipal: cfg.inscricaoMunicipal,
      codigoMunicipio: cfg.codigoMunicipio,
      simplesNacional: cfg.simplesNacional,
      regimeApuracaoSN: cfg.regimeApuracaoSN,
      regimeEspecial: cfg.regimeEspecial
    },
    tomador: {
      documento: doc.valido ? doc.digitos : null,
      nome: os.customerName,
      email: os.customerEmail,
      telefone: os.customerPhone,
      endereco: enderecoCompleto
        ? {
            cep: os.addressZip,
            codigoMunicipio: os.addressCityCode,
            rua: os.addressStreet,
            numero: os.addressNumber,
            complemento: os.addressComplement,
            bairro: os.addressDistrict
          }
        : null
    },
    servico: {
      codigoTributacaoNacional: cfg.codigoServico,
      codigoTributacaoMunicipal: cfg.codigoServicoMunicipal,
      codigoNbs: cfg.codigoNbs,
      descricao: descricaoDoServico(os, cfg),
      valor: servicos,
      desconto,
      aliquotaIss: cfg.aliquotaIss === null ? null : Number(cfg.aliquotaIss)
    },
    tributos: {
      tributacaoIss: (cfg.tributacaoIss || 1) as any,
      tipoImunidade: cfg.tipoImunidade,
      issRetidoPeloTomador: Boolean(cfg.issRetidoPeloTomador),
      percentualTributosSN:
        cfg.percentualTributosSN === null ? null : Number(cfg.percentualTributosSN),
      ibsCbs:
        cfg.ibsCbsCst && cfg.ibsCbsClassTrib
          ? { cst: cfg.ibsCbsCst, classTrib: cfg.ibsCbsClassTrib, indOp: cfg.ibsCbsIndOp }
          : null
    }
  });

  const assinado = assinarDps(xml, cred.chavePem, cred.certificadoBase64);

  let nota: ServiceInvoice;
  try {
    nota = await ServiceInvoice.create({
      companyId,
      serviceOrderId: os.id,
      userId,
      ambiente: cfg.ambiente,
      serie: reserva.serie,
      numeroDps: reserva.numero,
      idDps,
      leiaute,
      status: "processando",
      valorServico: servicos - desconto,
      tomadorNome: os.customerName,
      tomadorDocumento: doc.valido ? doc.formatado : null,
      dpsXml: assinado
    } as any);
  } catch (err: any) {
    if (err?.name === "SequelizeUniqueConstraintError") {
      throw new AppError("Já há uma emissão em andamento para esta O.S.");
    }
    throw err;
  }

  const resultado = await enviarDps(nota.ambiente as any, cred, assinado);
  await aplicarResultado(nota, resultado);
  if (resultado.tipo === "autorizada") guardarDanfseEmSegundoPlano(nota, cred);

  logger.info(
    `[nfse] empresa ${companyId}, O.S. ${os.id}, DPS ${reserva.serie}/${reserva.numero} (${nota.ambiente}): ${resultado.tipo}`
  );

  return notaParaTela(nota);
};

/**
 * Nota "processando" (o portal não respondeu): pergunta ao portal pela MESMA
 * DPS. Se chegou, busca a nota autorizada; se não chegou, reenvia a mesma
 * DPS — mesmo número, mesmo XML assinado. Nunca gera uma DPS nova.
 */
export const consultarNfse = async (notaId: number | string, companyId: number) => {
  const nota = await ServiceInvoice.findOne({ where: { id: notaId, companyId } });
  if (!nota) throw new AppError("Nota não encontrada.", 404);
  if (nota.status !== "processando") return notaParaTela(nota);

  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  if (!cfg) throw new AppError("Configure a nota fiscal em Configurações › Nota fiscal.");
  const cred = credencialDaEmpresa(cfg);
  const ambiente = nota.ambiente as "homologacao" | "producao";

  const consulta = await consultarDps(ambiente, cred, nota.idDps);
  if (consulta.tipo === "encontrada") {
    const { nfseXml, numeroNfse } = await buscarNfse(ambiente, cred, consulta.chaveAcesso);
    await nota.update({
      status: "autorizada",
      chaveAcesso: consulta.chaveAcesso,
      numeroNfse,
      nfseXml,
      autorizadaEm: new Date(),
      motivo: null
    } as any);
    guardarDanfseEmSegundoPlano(nota, cred);
    return notaParaTela(nota);
  }
  if (consulta.tipo === "incerto") {
    await nota.update({ motivo: `Consulta sem resposta: ${consulta.motivo}` } as any);
    return notaParaTela(nota);
  }

  const reenvio = await enviarDps(ambiente, cred, nota.dpsXml);
  await aplicarResultado(nota, reenvio);
  if (reenvio.tipo === "autorizada") guardarDanfseEmSegundoPlano(nota, cred);
  return notaParaTela(nota);
};

export const notasDaOs = async (serviceOrderId: number | string, companyId: number) => {
  const notas = await ServiceInvoice.findAll({
    where: { serviceOrderId, companyId },
    attributes: { exclude: ["danfsePdf"] },
    order: [["createdAt", "DESC"]]
  });
  return notas.map(notaParaTela);
};

export const xmlDaNota = async (notaId: number | string, companyId: number) => {
  const nota = await ServiceInvoice.findOne({ where: { id: notaId, companyId } });
  if (!nota) throw new AppError("Nota não encontrada.", 404);
  return {
    nome: nota.chaveAcesso
      ? `NFSe-${nota.chaveAcesso}.xml`
      : `DPS-${nota.serie}-${nota.numeroDps}.xml`,
    xml: nota.nfseXml || nota.dpsXml
  };
};

/**
 * Cancela uma nota autorizada. O evento é assinado como a DPS e enviado ao
 * portal; a nota só vira "cancelada" quando o portal REGISTRA o evento.
 *
 * Recusa e falta de resposta LANÇAM com o motivo, e a nota continua
 * autorizada. Tentar de novo é seguro: se o cancelamento já tinha chegado, o
 * portal responde "evento já registrado", e isso conta como cancelado.
 */
export const cancelarNfse = async ({
  notaId,
  companyId,
  codigoMotivo,
  justificativa
}: {
  notaId: number | string;
  companyId: number;
  codigoMotivo: any;
  justificativa: any;
}) => {
  const nota = await ServiceInvoice.findOne({ where: { id: notaId, companyId } });
  if (!nota) throw new AppError("Nota não encontrada.", 404);
  if (nota.status === "cancelada") return notaParaTela(nota);
  if (nota.status !== "autorizada" || !nota.chaveAcesso) {
    throw new AppError("Só nota autorizada pode ser cancelada.");
  }

  const erro = validarCancelamento(codigoMotivo, justificativa);
  if (erro) throw new AppError(erro);

  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  if (!cfg) throw new AppError("Configure a nota fiscal em Configurações › Nota fiscal.");
  const cred = credencialDaEmpresa(cfg);
  const ambiente = nota.ambiente as "homologacao" | "producao";

  const { xml } = montarPedidoDeCancelamento({
    ambiente,
    chaveAcesso: nota.chaveAcesso,
    cnpjAutor: cfg.cnpj,
    codigoMotivo: Number(codigoMotivo),
    justificativa: String(justificativa),
    quando: new Date(Date.now() - 60 * 1000)
  });
  const assinado = assinarXml(xml, "infPedReg", cred.chavePem, cred.certificadoBase64);

  const r = await enviarEvento(ambiente, cred, nota.chaveAcesso, assinado);

  if (r.tipo === "rejeitado") {
    throw new AppError(`O portal recusou o cancelamento: ${r.motivo}`);
  }
  if (r.tipo === "incerto") {
    throw new AppError(
      `${r.motivo} A nota continua autorizada; tente cancelar de novo — se o cancelamento já tiver chegado, o portal confirma.`
    );
  }

  const rotulo =
    MOTIVOS_CANCELAMENTO.find(m => m.codigo === Number(codigoMotivo))?.rotulo || "";
  await nota.update({
    status: "cancelada",
    canceladaEm: new Date(),
    motivoCancelamento: `${rotulo}: ${String(justificativa).trim()}`,
    eventoCancelamentoXml: r.eventoXml || assinado,
    // O DANFSe guardado é o da nota AUTORIZADA; depois do cancelamento ele
    // mentiria. O próximo pedido baixa o novo do portal.
    danfsePdf: null,
    danfseBaixadoEm: null
  } as any);

  logger.info(
    `[nfse] empresa ${companyId}, nota ${nota.id} (NFS-e ${nota.numeroNfse}) cancelada (${ambiente})`
  );

  return notaParaTela(nota);
};
