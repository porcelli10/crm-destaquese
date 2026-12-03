import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import { Op, literal } from "sequelize";
import Contact from "../../models/Contact";
import ServiceOrder from "../../models/ServiceOrder";
import { brazilianNumberVariants, comDdiDoBrasil } from "../../helpers/numeroBrasileiro";
import { numeroDaOs, soDigitos } from "../../helpers/osDoMapos";
import { rotuloDaOs } from "./serviceOrderStatus";
import { linkPublicoDaOs } from "./valoresDaOs";

/**
 * O que o agente pode dizer ao cliente sobre uma O.S. do CRM.
 *
 * Mesmos nomes de campo da consulta ao InforOS (`helpers/osDoMapos`), de
 * propósito: o agente já sabe ler aquele formato, e uma loja que um dia migre
 * de um para o outro não muda de vocabulário. O `link` é o acréscimo — a
 * página pública de acompanhamento, que o InforOS não tem.
 */
export interface OsDoCrmParaOAgente {
  numero: number;
  status: string;
  equipamento: string | null;
  problema: string | null;
  aberturaEm: string | null;
  prazoEm: string | null;
  conclusaoEm: string | null;
  valorTotal: number | null;
  link: string | null;
}

export type MotivoDaConsulta = "nao_encontrada" | "sem_os_no_telefone";

export interface ResultadoDaConsultaNoCrm {
  ok: boolean;
  os?: OsDoCrmParaOAgente;
  lista?: OsDoCrmParaOAgente[];
  total?: number;
  motivo?: MotivoDaConsulta;
}

/** Mesmo teto da consulta ao InforOS, pelo mesmo motivo (ver lá). */
const MAXIMO_NA_LISTA = 5;

/**
 * Montada por INCLUSÃO, campo a campo — a mesma régua da O.S. pública e da
 * consulta ao InforOS. Ficam de fora `internalNotes` (recado entre técnicos),
 * `diagnosis`/`solution` (decisão de 2026-09-01: o laudo não vai ao cliente
 * pelo agente), `devicePassword`, documento e endereço. O `problema` entra
 * porque foi o próprio cliente quem o relatou.
 */
const paraOAgente = (os: ServiceOrder): OsDoCrmParaOAgente => ({
  numero: os.number,
  status: rotuloDaOs(os),
  equipamento:
    [os.equipmentType, os.brand, os.model].filter(Boolean).join(" · ") || null,
  problema: os.reportedIssue || null,
  aberturaEm: os.createdAt ? new Date(os.createdAt).toISOString() : null,
  prazoEm: os.deliveryForecast
    ? new Date(os.deliveryForecast).toISOString()
    : null,
  conclusaoEm: os.closedAt ? new Date(os.closedAt).toISOString() : null,
  valorTotal:
    os.totalValue === null || os.totalValue === undefined
      ? null
      : Number(os.totalValue),
  link: linkPublicoDaOs(os) || null
});

interface Request {
  companyId: number;
  telefone: string;
  numero?: string;
}

/**
 * As O.S. do CRM de quem está perguntando — a consulta do agente de IA.
 *
 * ## É uma integração À PARTE da do InforOS, por decisão do Fabio (2026-09-18)
 *
 * A RaphaTech consulta o InforOS por `GET /api/service-orders` e aquele
 * caminho não foi tocado. Esta rota (`GET /api/os`) responde pelas O.S.
 * criadas NO CRM — as 65 da Leo Cell, as 21 da empresa 46 —, que até aqui
 * nenhuma rota do agente enxergava: o cliente perguntava "como está a O.S.
 * 12?" e o agente respondia que a loja não tinha integração.
 *
 * ## A regra de dono é a mesma, e é a que não pode afrouxar
 *
 * O número da O.S. é sequencial por empresa. Sem conferir que a O.S. é do
 * telefone que pergunta, a rota vira um consultor de O.S. alheia: "e a 13?".
 * Por isso o telefone é OBRIGATÓRIO e é o CRITÉRIO — a busca é feita dentro
 * do conjunto de O.S. daquele telefone, e uma O.S. de outra pessoa
 * simplesmente não está no conjunto. `nao_encontrada` cobre "não existe" e "é
 * de outro" com a mesma frase, de propósito: distinguir os dois transformaria
 * a rota num confirmador de números.
 *
 * "Do telefone" tem DUAS portas, porque a O.S. tem dois vínculos:
 * `contactId` (o amarrado na criação/envio, tolerante ao 9º dígito) e o
 * `customerPhone` digitado no balcão — 55 das 138 O.S. da base seguem sem
 * contato, e é o telefone digitado que as alcança.
 */
const ConsultarOsDoCrmService = async ({
  companyId,
  telefone,
  numero
}: Request): Promise<ResultadoDaConsultaNoCrm> => {
  const digitos = soDigitos(telefone);
  if (!digitos) return { ok: false, motivo: "sem_os_no_telefone" };

  const grafias = [...new Set(brazilianNumberVariants(comDdiDoBrasil(digitos)))];

  const contatos = await Contact.findAll({
    where: { companyId, number: { [Op.in]: grafias } },
    attributes: ["id"]
  });
  const idsDeContato = contatos.map(c => c.id);

  // `'\\D'` com DUAS barras: dentro do template literal uma barra só viraria
  // `'D'` e a expressão apagaria a LETRA D — a armadilha já anotada no
  // `SqlDosMarcadores`. Os valores vêm de `brazilianNumberVariants` (só
  // dígitos), nunca do chamador.
  const listaSql = grafias.map(g => `'${g.replace(/\D/g, "")}'`).join(", ");
  const peloTelefoneDigitado = literal(
    `regexp_replace(COALESCE("customerPhone", ''), '\\D', '', 'g') IN (${listaSql})`
  );

  const doDono = await ServiceOrder.findAll({
    where: {
      companyId,
      [Op.or]: [
        ...(idsDeContato.length
          ? [{ contactId: { [Op.in]: idsDeContato } }]
          : []),
        peloTelefoneDigitado
      ]
    },
    include: [{ model: ServiceOrderSituation, as: "situation", attributes: ["id", "name", "color"] }],
    order: [["number", "DESC"]]
  });

  if (numero !== undefined && numero !== null && String(numero).trim() !== "") {
    const alvo = numeroDaOs(numero);
    if (alvo === null) return { ok: false, motivo: "nao_encontrada" };
    const os = doDono.find(o => Number(o.number) === alvo);
    if (!os) return { ok: false, motivo: "nao_encontrada" };
    return { ok: true, os: paraOAgente(os) };
  }

  if (!doDono.length) return { ok: false, motivo: "sem_os_no_telefone" };

  return {
    ok: true,
    lista: doDono.slice(0, MAXIMO_NA_LISTA).map(paraOAgente),
    total: doDono.length
  };
};

export default ConsultarOsDoCrmService;
