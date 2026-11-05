import Contact from "../../models/Contact";
import { logger } from "../../utils/logger";
import {
  CAMPOS_DE_ENDERECO,
  lerDocumento,
  montarTextoDoEndereco,
  normalizarTomador
} from "../../helpers/tomadorDaNota";

/*
 * O tomador da NFS-e entre a O.S. e o CONTATO (Fase 2, 2026-11-05).
 *
 * A O.S. é um documento: guarda o que foi digitado no dia. O contato é a
 * memória: a próxima O.S. do mesmo cliente nasce preenchida a partir dele.
 */

/** Instância do Sequelize ou objeto simples → objeto simples. */
export const comoObjeto = (m: any): Record<string, any> =>
  m && typeof m.get === "function" ? m.get({ plain: true }) : m || {};

const vazio = (v: any) => v === undefined || v === null || String(v).trim() === "";

/** Campo da O.S. → campo do contato. */
const PARES: [string, string][] = [
  ["customerDocument", "document"],
  ["customerEmail", "email"],
  ["customerBirthDate", "birthDate"],
  ...CAMPOS_DE_ENDERECO.map(c => [c, c] as [string, string])
];

/**
 * Normaliza os campos do tomador presentes no `payload` (muta o objeto) e,
 * quando há endereço em campos, monta o texto de `address` que o PDF imprime.
 * `atual` é a O.S. gravada, para montar o texto com os campos que não vieram.
 */
export const aplicarTomador = (
  payload: Record<string, any>,
  atual: Record<string, any> = {}
): void => {
  Object.assign(payload, normalizarTomador(payload));

  const mexeuNoEndereco = CAMPOS_DE_ENDERECO.some(c => payload[c] !== undefined);
  if (!mexeuNoEndereco) return;

  const textoMontado = montarTextoDoEndereco({ ...atual, ...payload });
  if (textoMontado) payload.address = textoMontado;
};

/**
 * Preenche no `dados` da O.S. o que estiver VAZIO a partir do contato. Nunca
 * sobrescreve o que veio digitado.
 */
export const preencherDoContato = (
  dados: Record<string, any>,
  contato: Contact | null | undefined
): void => {
  if (!contato) return;
  const endereçoDigitado = CAMPOS_DE_ENDERECO.some(c => !vazio(dados[c]));
  PARES.forEach(([daOs, doContato]) => {
    // O endereço vem INTEIRO do contato ou não vem: misturar campo a campo
    // montaria um endereço que não existe (a rua de um e o número de outro).
    if (CAMPOS_DE_ENDERECO.includes(daOs) && endereçoDigitado) return;
    const valor = (contato as any)[doContato];
    if (vazio(dados[daOs]) && !vazio(valor)) dados[daOs] = valor;
  });
};

/**
 * Guarda no contato o que ele ainda não tem. **Nunca sobrescreve**: o que um
 * atendente já gravou no cadastro vale mais que a O.S. de hoje — a mesma
 * régua do nome do contato. Nunca lança: roda depois de a O.S. estar salva.
 */
export const guardarTomadorNoContato = async (
  contactId: number | null | undefined,
  companyId: number,
  os: Record<string, any>
): Promise<void> => {
  if (!contactId) return;
  try {
    const contato = await Contact.findOne({ where: { id: contactId, companyId } });
    if (!contato) return;

    const mudancas: Record<string, any> = {};

    const doc = lerDocumento(os.customerDocument);
    if (vazio((contato as any).document) && doc.valido) mudancas.document = doc.formatado;
    if (vazio(contato.email) && !vazio(os.customerEmail)) mudancas.email = os.customerEmail;
    if (vazio((contato as any).birthDate) && !vazio(os.customerBirthDate)) {
      mudancas.birthDate = os.customerBirthDate;
    }

    // O endereço vai inteiro, e só quando o contato não tem nenhum e o da O.S.
    // tem ao menos a rua.
    const contatoSemEndereco = CAMPOS_DE_ENDERECO.every(c => vazio((contato as any)[c]));
    if (contatoSemEndereco && !vazio(os.addressStreet)) {
      CAMPOS_DE_ENDERECO.forEach(c => {
        if (!vazio(os[c])) mudancas[c] = os[c];
      });
    }

    if (Object.keys(mudancas).length) await contato.update(mudancas);
  } catch (err: any) {
    logger.warn(
      `[os-tomador] não guardou o tomador no contato ${contactId}: ${err?.message}`
    );
  }
};
