import { QueryTypes } from "sequelize";

import AppError from "../../errors/AppError";
import FiscalSetting from "../../models/FiscalSetting";
import { cifrar } from "../../helpers/segredoDeIntegracao";
import {
  avisosDaTributacao,
  avisosDoCertificado,
  camposFaltando,
  EntradaFiscal,
  OPCOES_REGIME_APURACAO_SN,
  OPCOES_REGIME_ESPECIAL,
  OPCOES_SIMPLES_NACIONAL,
  OPCOES_TIPO_IMUNIDADE,
  OPCOES_TRIBUTACAO_ISS,
  validarConfiguracaoFiscal
} from "../../helpers/configuracaoFiscal";
import { dataBrasil, leiauteDaDps } from "../../helpers/dpsNacional";
import { CertificadoInvalido, lerCertificadoA1 } from "./certificadoA1";

export const OPCOES_FISCAIS = {
  simplesNacional: OPCOES_SIMPLES_NACIONAL,
  regimeApuracaoSN: OPCOES_REGIME_APURACAO_SN,
  regimeEspecial: OPCOES_REGIME_ESPECIAL,
  tributacaoIss: OPCOES_TRIBUTACAO_ISS,
  tipoImunidade: OPCOES_TIPO_IMUNIDADE
};

/** Teto do arquivo .pfx: um A1 tem poucos KB; acima disto não é certificado. */
export const TAMANHO_MAXIMO_PFX = 100 * 1024;

/**
 * O que a tela recebe. **Montado por inclusão**: o certificado e a senha
 * nunca saem, só o que se lê deles (titular, CNPJ, validade).
 */
export const paraTela = (cfg: FiscalSetting | null) => {
  if (!cfg) {
    const vazia = {
      ambiente: "homologacao",
      cnpj: null,
      inscricaoMunicipal: null,
      codigoMunicipio: null,
      simplesNacional: null,
      regimeApuracaoSN: null,
      regimeEspecial: 0,
      serieDps: "1",
      proximoNumeroDps: 1,
      codigoServico: null,
      codigoServicoMunicipal: null,
      descricaoServico: null,
      aliquotaIss: null,
      permitirAtendentes: false,
      templateNotaNome: null,
      templateNotaIdioma: "pt_BR",
      tributacaoIss: 1,
      tipoImunidade: null,
      issRetidoPeloTomador: false,
      codigoNbs: null,
      percentualTributosSN: null,
      ibsCbsCst: null,
      ibsCbsClassTrib: null,
      ibsCbsIndOp: null,
      certificado: null
    };
    return {
      ...vazia,
      faltando: camposFaltando({ ...vazia, temCertificado: false }),
      avisos: [],
      avisosTributacao: []
    };
  }

  const temCertificado = Boolean(cfg.certificadoPfx && cfg.certificadoSenha);
  const certificado = temCertificado
    ? {
        titular: cfg.certificadoTitular,
        cnpj: cfg.certificadoCnpj,
        validoAte: cfg.certificadoValidoAte,
        enviadoEm: cfg.certificadoEnviadoEm
      }
    : null;

  const dados = {
    ambiente: cfg.ambiente,
    cnpj: cfg.cnpj,
    inscricaoMunicipal: cfg.inscricaoMunicipal,
    codigoMunicipio: cfg.codigoMunicipio,
    simplesNacional: cfg.simplesNacional,
    regimeApuracaoSN: cfg.regimeApuracaoSN,
    regimeEspecial: cfg.regimeEspecial,
    serieDps: cfg.serieDps,
    proximoNumeroDps: Number(cfg.proximoNumeroDps),
    codigoServico: cfg.codigoServico,
    codigoServicoMunicipal: cfg.codigoServicoMunicipal,
    descricaoServico: cfg.descricaoServico,
    aliquotaIss: cfg.aliquotaIss === null ? null : Number(cfg.aliquotaIss),
    permitirAtendentes: Boolean(cfg.permitirAtendentes),
    templateNotaNome: cfg.templateNotaNome || null,
    templateNotaIdioma: cfg.templateNotaIdioma || "pt_BR",
    tributacaoIss: cfg.tributacaoIss || 1,
    tipoImunidade: cfg.tipoImunidade ?? null,
    issRetidoPeloTomador: Boolean(cfg.issRetidoPeloTomador),
    codigoNbs: cfg.codigoNbs || null,
    percentualTributosSN:
      cfg.percentualTributosSN === null || cfg.percentualTributosSN === undefined
        ? null
        : Number(cfg.percentualTributosSN),
    ibsCbsCst: cfg.ibsCbsCst || null,
    ibsCbsClassTrib: cfg.ibsCbsClassTrib || null,
    ibsCbsIndOp: cfg.ibsCbsIndOp || null,
    certificado
  };

  const agora = new Date();
  return {
    ...dados,
    // Com qual leiaute a próxima nota sai — a tela mostra, para a virada de
    // 01/12/2026 não ser surpresa.
    leiaute: leiauteDaDps(cfg.ambiente === "producao" ? "producao" : "homologacao", agora),
    faltando: camposFaltando({ ...dados, temCertificado }),
    avisos: avisosDoCertificado(certificado, cfg.cnpj),
    avisosTributacao: avisosDaTributacao(dados, dataBrasil(agora))
  };
};

export const mostrarConfiguracaoFiscal = async (companyId: number) =>
  paraTela(await FiscalSetting.findOne({ where: { companyId } }));

export const salvarConfiguracaoFiscal = async (
  companyId: number,
  entrada: EntradaFiscal
) => {
  const { valores, erros } = validarConfiguracaoFiscal(entrada);
  if (erros.length) throw new AppError(erros.join(" "));

  const atual = await FiscalSetting.findOne({ where: { companyId } });

  // O regime de apuração só vale para ME/EPP — conferido sobre o valor FINAL,
  // porque a tela pode mandar só um dos dois campos.
  const simplesFinal =
    valores.simplesNacional !== undefined
      ? valores.simplesNacional
      : atual?.simplesNacional ?? null;
  if (simplesFinal !== 3) valores.regimeApuracaoSN = null;

  if (atual) {
    await atual.update(valores);
    return paraTela(atual);
  }

  const criada = await FiscalSetting.create({ companyId, ...valores } as any);
  return paraTela(criada);
};

/**
 * Guarda o certificado A1. Abre o arquivo com a senha ANTES de gravar: senha
 * errada ou arquivo que não é certificado é recusado aqui, com o motivo.
 */
export const salvarCertificadoA1 = async (
  companyId: number,
  arquivo: Buffer | undefined,
  senha: string | undefined
) => {
  if (!arquivo || !arquivo.length) {
    throw new AppError("Escolha o arquivo do certificado (.pfx ou .p12).");
  }
  if (arquivo.length > TAMANHO_MAXIMO_PFX) {
    throw new AppError("Arquivo grande demais para um certificado A1.");
  }
  if (!senha) throw new AppError("Informe a senha do certificado.");

  let lido;
  try {
    lido = lerCertificadoA1(arquivo, senha);
  } catch (err) {
    if (err instanceof CertificadoInvalido) throw new AppError(err.message);
    throw err;
  }

  const valores = {
    certificadoPfx: cifrar(arquivo.toString("base64")),
    certificadoSenha: cifrar(senha),
    certificadoTitular: lido.titular,
    certificadoCnpj: lido.cnpj,
    certificadoValidoAte: lido.validoAte,
    certificadoEnviadoEm: new Date()
  };

  const atual = await FiscalSetting.findOne({ where: { companyId } });
  if (atual) {
    await atual.update(valores);
    return paraTela(atual);
  }
  return paraTela(await FiscalSetting.create({ companyId, ...valores } as any));
};

export const removerCertificadoA1 = async (companyId: number) => {
  const atual = await FiscalSetting.findOne({ where: { companyId } });
  if (!atual) return paraTela(null);
  await atual.update({
    certificadoPfx: null,
    certificadoSenha: null,
    certificadoTitular: null,
    certificadoCnpj: null,
    certificadoValidoAte: null,
    certificadoEnviadoEm: null
  } as any);
  return paraTela(atual);
};

/**
 * Reserva o número da próxima DPS. **Um UPDATE só**, com o incremento no
 * banco: duas emissões ao mesmo tempo leem e gravam linhas diferentes porque
 * o Postgres trava a linha durante o UPDATE. Ler, somar em JS e gravar
 * deixaria duas notas com o mesmo número — e o portal recusa a segunda.
 *
 * Usado pela Fase 3 (emissão). Devolve `null` sem configuração.
 */
export const reservarNumeroDps = async (
  companyId: number
): Promise<{ serie: string; numero: number } | null> => {
  const linhas: any[] = await FiscalSetting.sequelize!.query(
    `UPDATE "FiscalSettings"
        SET "proximoNumeroDps" = "proximoNumeroDps" + 1, "updatedAt" = now()
      WHERE "companyId" = :companyId
  RETURNING "serieDps" AS serie, "proximoNumeroDps" - 1 AS numero`,
    { replacements: { companyId }, type: QueryTypes.SELECT }
  );
  if (!linhas.length) return null;
  return { serie: String(linhas[0].serie), numero: Number(linhas[0].numero) };
};
