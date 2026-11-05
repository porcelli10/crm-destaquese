import { QueryTypes } from "sequelize";

import sequelize from "../../database";
import {
  condicaoDeAniversarioSql,
  idadeQueFaz,
  jaFelicitouEsteAno
} from "../../helpers/aniversario";
import { diaCivil } from "../../helpers/periodoDoRelatorio";

/*
 * Quem faz aniversário HOJE, para o aviso no painel (2026-11-06).
 *
 * Duas fontes, porque a data de nascimento mora em dois lugares:
 *
 * | fonte | quando |
 * |---|---|
 * | `Contacts.birthDate` | cadastro do contato, ou a O.S. que guardou a data nele |
 * | `ServiceOrders.customerBirthDate` | O.S. de balcão SEM contato vinculado |
 *
 * A O.S. com contato não entra pela segunda fonte: a data dela já foi para o
 * contato (`guardarTomadorNoContato`), e se o contato tem outra data, quem vale
 * é o cadastro — a mesma régua de nunca sobrescrever.
 *
 * "Hoje" é o dia civil do Brasil e a condição é a MESMA da felicitação
 * automática (`condicaoDeAniversarioSql`), inclusive o 29/02 em ano comum.
 *
 * Só leitura, e não depende do interruptor da felicitação: avisar a equipe não
 * manda nada a ninguém.
 */

export const LIMITE = 100;

export interface Aniversariante {
  tipo: "contato" | "os";
  contactId: number | null;
  nome: string;
  telefone: string | null;
  nascimento: string;
  idade: string;
  ticketUuid: string | null;
  serviceOrderId: number | null;
  serviceOrderNumber: number | null;
  felicitadoEsteAno: boolean;
}

const digitos = (v: any) => String(v ?? "").replace(/\D/g, "");
const dataTexto = (v: any) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10);

export const AniversariantesDoDiaService = async (
  companyId: number,
  hoje = new Date()
): Promise<{ dia: string; total: number; aniversariantes: Aniversariante[] }> => {
  const contatos = condicaoDeAniversarioSql('c."birthDate"', hoje);
  const ordens = condicaoDeAniversarioSql('so."customerBirthDate"', hoje);

  const [linhasContato, linhasOs]: any[][] = await Promise.all([
    sequelize.query(
      `
        SELECT c.id, c.name, c.number, c."birthDate", c."lastBirthdayGreetingAt",
          (SELECT t.uuid FROM "Tickets" t
            WHERE t."contactId" = c.id AND t."companyId" = :companyId
            ORDER BY t."updatedAt" DESC LIMIT 1) AS "ticketUuid",
          (SELECT so.id FROM "ServiceOrders" so
            WHERE so."contactId" = c.id AND so."companyId" = :companyId
            ORDER BY so."createdAt" DESC LIMIT 1) AS "serviceOrderId",
          (SELECT so.number FROM "ServiceOrders" so
            WHERE so."contactId" = c.id AND so."companyId" = :companyId
            ORDER BY so."createdAt" DESC LIMIT 1) AS "serviceOrderNumber"
        FROM "Contacts" c
        WHERE c."companyId" = :companyId
          AND c."birthDate" IS NOT NULL
          AND c."isGroup" = false
          AND ${contatos.sql}
        ORDER BY c.name
        LIMIT ${LIMITE}
      `,
      {
        replacements: { companyId, mes: contatos.mes, dia: contatos.dia },
        type: QueryTypes.SELECT
      }
    ),
    sequelize.query(
      `
        SELECT so.id, so.number, so."customerName", so."customerPhone",
               so."customerBirthDate"
        FROM "ServiceOrders" so
        WHERE so."companyId" = :companyId
          AND so."contactId" IS NULL
          AND so."customerBirthDate" IS NOT NULL
          AND ${ordens.sql}
        ORDER BY so."createdAt" DESC
        LIMIT ${LIMITE}
      `,
      {
        replacements: { companyId, mes: ordens.mes, dia: ordens.dia },
        type: QueryTypes.SELECT
      }
    )
  ]);

  const lista: Aniversariante[] = (linhasContato || []).map((c: any) => ({
    tipo: "contato",
    contactId: Number(c.id),
    nome: c.name || c.number,
    telefone: c.number || null,
    nascimento: dataTexto(c.birthDate),
    idade: idadeQueFaz(dataTexto(c.birthDate), hoje),
    ticketUuid: c.ticketUuid || null,
    serviceOrderId: c.serviceOrderId ? Number(c.serviceOrderId) : null,
    serviceOrderNumber: c.serviceOrderNumber ? Number(c.serviceOrderNumber) : null,
    felicitadoEsteAno: jaFelicitouEsteAno(c.lastBirthdayGreetingAt, hoje)
  }));

  // O mesmo cliente de balcão em várias O.S.: uma linha só, a da O.S. mais
  // recente (a consulta já vem nessa ordem). Sem telefone, separa pelo nome.
  const vistos = new Set<string>();
  (linhasOs || []).forEach((o: any) => {
    const chave = digitos(o.customerPhone) || `nome:${String(o.customerName || "").trim().toLowerCase()}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    lista.push({
      tipo: "os",
      contactId: null,
      nome: o.customerName || o.customerPhone || `O.S. ${o.number}`,
      telefone: o.customerPhone || null,
      nascimento: dataTexto(o.customerBirthDate),
      idade: idadeQueFaz(dataTexto(o.customerBirthDate), hoje),
      ticketUuid: null,
      serviceOrderId: Number(o.id),
      serviceOrderNumber: o.number ? Number(o.number) : null,
      felicitadoEsteAno: false
    });
  });

  const aniversariantes = lista.slice(0, LIMITE);
  return { dia: diaCivil(hoje.getTime()), total: aniversariantes.length, aniversariantes };
};

export default AniversariantesDoDiaService;
