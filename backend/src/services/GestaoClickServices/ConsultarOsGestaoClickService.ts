import { chamarGestaoClick } from "./gestaoClickClient";
import { clientesDoTelefone, integracaoAtiva } from "./GestaoClickClienteService";
import {
  osParaOAgente,
  OsDoGestaoClickParaOAgente
} from "../../helpers/gestaoClick";
import { numeroDaOs } from "../../helpers/osDoMapos";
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
  telefone
}: {
  companyId: number;
  numero?: string;
  telefone: string;
}): Promise<ResultadoGestaoClick> => {
  const integracao = await integracaoAtiva(companyId);
  if (!integracao) return { ok: false, motivo: "sem_integracao" };

  try {
    const clientes = await clientesDoTelefone(integracao, companyId, telefone);
    const alvo = numero !== undefined && numero !== "" ? numeroDaOs(numero) : null;

    if (!clientes.length) {
      return {
        ok: false,
        motivo: alvo ? "nao_encontrada" : "sem_os_no_telefone"
      };
    }

    if (alvo) {
      const r = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
        params: { codigo: alvo, limite: 20 }
      });
      const achada = (r?.data || []).find(
        (o: any) =>
          Number(o.codigo) === alvo && clientes.includes(String(o.cliente_id))
      );
      return achada
        ? { ok: true, os: osParaOAgente(achada) }
        : { ok: false, motivo: "nao_encontrada" };
    }

    // Sem número: as mais recentes de cada cliente do telefone (quase sempre um).
    const todas: any[] = [];
    let total = 0;
    for (const clienteId of clientes.slice(0, 3)) {
      // eslint-disable-next-line no-await-in-loop
      const r = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
        params: {
          cliente_id: clienteId,
          limite: MAXIMO_NA_LISTA,
          ordenacao: "data",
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
      .sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")))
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
