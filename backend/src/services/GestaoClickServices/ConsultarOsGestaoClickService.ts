import { chamarGestaoClick } from "./gestaoClickClient";
import { clientesDoTelefone, integracaoAtiva } from "./GestaoClickClienteService";
import {
  osParaOAgente,
  OsDoGestaoClickParaOAgente
} from "../../helpers/gestaoClick";
import { numeroDaOs, soDigitos } from "../../helpers/osDoMapos";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import { logger } from "../../utils/logger";

export type MotivoGestaoClick =
  | "sem_integracao"
  | "nao_encontrada"
  | "sem_os_no_telefone"
  | "erro_no_gestaoclick";

export interface ResultadoGestaoClick {
  ok: boolean;
  os?: OsDoGestaoClickParaOAgente;
  lista?: OsDoGestaoClickParaOAgente[];
  total?: number;
  motivo?: MotivoGestaoClick;
}

/**
 * Os clientes deste CPF. O filtro `cpf_cnpj` vai nas duas grafias (a loja
 * grava "334.590.478-01"), e quem confirma é a comparação dos dígitos.
 */
const clientesDoCpf = async (integracao: GestaoClickIntegration, cpf: string): Promise<string[]> => {
  const d = soDigitos(cpf);
  const formatado = `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  for (const grafia of [formatado, d]) {
    // eslint-disable-next-line no-await-in-loop
    const r = await chamarGestaoClick(integracao, "get", "clientes", { params: { cpf_cnpj: grafia, limite: 10 } });
    const ids = (r?.data || []).filter((x: any) => soDigitos(x.cpf) === d).map((x: any) => String(x.id));
    if (ids.length) return ids;
  }
  return [];
};

/** O.S. achada só pelo número: o que pode ir a quem não provou ser o dono. */
const soASituacao = (os: OsDoGestaoClickParaOAgente): OsDoGestaoClickParaOAgente => ({
  ...os,
  problema: null,
  valorTotal: null,
  link: null
});

/** Mesmo teto do InforOS e do CRM: cabe numa resposta de WhatsApp. */
const MAXIMO_NA_LISTA = 5;

/**
 * As O.S. do GestãoClick para o agente, no contrato da `/api/os`.
 *
 * A regra de dono é a mesma dos outros dois caminhos: o telefone de quem
 * pergunta acha o(s) cliente(s) lá, e a busca acontece DENTRO das O.S. deles.
 * Com número, a O.S. de outro cliente responde `nao_encontrada` — igual à que
 * não existe, para a rota não virar um confirmador de números (os códigos são
 * sequenciais).
 */
const ConsultarOsGestaoClickService = async ({
  companyId,
  numero,
  telefone,
  cpf
}: {
  companyId: number;
  numero?: string;
  telefone: string;
  /** garantia (2026-10-23): o cliente que trocou de número acha as O.S. dele pelo CPF */
  cpf?: string;
}): Promise<ResultadoGestaoClick> => {
  const integracao = await integracaoAtiva(companyId);
  if (!integracao) return { ok: false, motivo: "sem_integracao" };

  try {
    const clientes = soDigitos(cpf).length === 11
      ? await clientesDoCpf(integracao, String(cpf))
      : await clientesDoTelefone(integracao, companyId, telefone);
    const alvo = numero !== undefined && numero !== "" ? numeroDaOs(numero) : null;

    if (alvo) {
      const r = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
        params: { codigo: alvo, limite: 20 }
      });
      const doCodigo = (r?.data || []).filter((o: any) => Number(o.codigo) === alvo);
      const doDono = doCodigo.find((o: any) => clientes.includes(String(o.cliente_id)));
      if (doDono) return { ok: true, os: osParaOAgente(doDono) };
      // Dono não confere (cliente cadastrado sem celular ou com outro número —
      // RC Tech 10/11): decisão do Fabio, acha PELO NÚMERO da O.S. Como não dá
      // pra saber se quem pergunta é o dono, vai SÓ a situação e o aparelho:
      // sem valor, problema nem o link do PDF (que traz os dados do cliente).
      if (doCodigo.length === 1) return { ok: true, os: soASituacao(osParaOAgente(doCodigo[0])) };
      return { ok: false, motivo: "nao_encontrada" };
    }

    if (!clientes.length) return { ok: false, motivo: "sem_os_no_telefone" };

    // Sem número: as mais recentes de cada cliente do telefone (quase sempre um).
    const todas: any[] = [];
    let total = 0;
    for (const clienteId of clientes.slice(0, 3)) {
      // eslint-disable-next-line no-await-in-loop
      const r = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
        params: {
          cliente_id: clienteId,
          limite: MAXIMO_NA_LISTA,
          ordenacao: "id",
          direcao: "desc"
        }
      });
      const lista = (r?.data || []).filter(
        (o: any) => String(o.cliente_id) === String(clienteId)
      );
      todas.push(...lista);
      total += Number(r?.meta?.total_registros) || lista.length;
    }

    if (!todas.length) return { ok: false, motivo: "sem_os_no_telefone" };

    const lista = todas
      .sort((a, b) => Number(b.id) - Number(a.id))
      .slice(0, MAXIMO_NA_LISTA)
      .map(osParaOAgente);

    return { ok: true, lista, total: Math.max(total, lista.length) };
  } catch (err: any) {
    logger.warn(
      `[gestaoclick] empresa ${companyId}: falha na consulta de O.S.: ${err?.message}`
    );
    await GestaoClickIntegration.update(
      { lastError: err?.message, lastCheckedAt: new Date() } as any,
      { where: { companyId } }
    ).catch(() => undefined);
    return { ok: false, motivo: "erro_no_gestaoclick" };
  }
};

export default ConsultarOsGestaoClickService;
