import Contact from "../../models/Contact";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { chamarGestaoClick } from "./gestaoClickClient";
import { clientesDoTelefone, integracaoAtiva } from "./GestaoClickClienteService";
import { celularParaCadastro } from "../../helpers/gestaoClick";
import { ehNomeDeVerdade } from "../../helpers/variaveisDaCampanha";
import { ehEmailValido } from "../../helpers/numeroBrasileiro";
import { diaCivil } from "../../helpers/periodoDoRelatorio";
import { get as lerCache, set as gravarCache } from "../../libs/cache";
import { logger } from "../../utils/logger";

/**
 * O agente cadastra o cliente e abre a O.S. no GestãoClick (2026-10-20, Rei do
 * Celular).
 *
 * Quem fala com o GestãoClick é o CRM: o agente chama `POST /api/os/cliente` e
 * `POST /api/os` com o telefone DA CONVERSA (nunca um argumento do modelo) e os
 * dados que o cliente disse.
 *
 * - **Só com `abrirOs` ligado e situação inicial escolhida** na integração.
 * - **O cliente é procurado antes de criar**, pelas grafias do telefone; o
 *   cadastro existente nunca é alterado (é da loja).
 * - **Uma O.S. por telefone a cada 2 h**: o agente reenvia a ferramenta quando
 *   a conversa se repete, e cada chamada criaria uma ordem no sistema da loja.
 *   A segunda devolve a mesma O.S.
 * - **NUNCA lança**: devolve `ok: false` com a frase que o agente repassa.
 */

export type ResultadoDoCadastro =
  | { ok: true; clienteId: string; criado: boolean }
  | { ok: false; motivo: string; mensagem: string };

export type ResultadoDaOs =
  | { ok: true; numero: string; situacao: string | null; clienteId: string; jaExistia: boolean }
  | { ok: false; motivo: string; mensagem: string };

const recusa = (motivo: string, mensagem: string) => ({ ok: false as const, motivo, mensagem });

/** Corta, apara e tira o que não for texto. */
const texto = (v: any, max = 500): string => String(v ?? "").trim().slice(0, max);

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");

/** CPF de 11 ou CNPJ de 14 dígitos; o resto é ignorado (não vira erro). */
const documento = (v: any): { tipo: "PF" | "PJ"; numero: string } | null => {
  const d = soDigitos(v);
  if (d.length === 11) return { tipo: "PF", numero: d };
  if (d.length === 14) return { tipo: "PJ", numero: d };
  return null;
};

const integracaoParaEscrever = async (
  companyId: number
): Promise<GestaoClickIntegration | { erro: { motivo: string; mensagem: string } }> => {
  const integracao = await integracaoAtiva(companyId);
  if (!integracao) {
    return { erro: { motivo: "sem_integracao", mensagem: "A loja não conectou o GestãoClick." } };
  }
  if (!integracao.abrirOs) {
    return {
      erro: {
        motivo: "desligado",
        mensagem: "Abrir O.S. pelo atendimento está desligado nesta loja."
      }
    };
  }
  return integracao;
};

/**
 * Acha o cliente do telefone ou cadastra. Grava o vínculo no contato do CRM.
 */
export const garantirClienteNoGestaoClick = async ({
  companyId,
  telefone,
  nome,
  email,
  cpf,
  integracao: dada
}: {
  companyId: number;
  telefone: string;
  nome?: string;
  email?: string;
  cpf?: string;
  integracao?: GestaoClickIntegration;
}): Promise<ResultadoDoCadastro> => {
  try {
    let integracao = dada;
    if (!integracao) {
      const r = await integracaoParaEscrever(companyId);
      if ("erro" in r) return recusa(r.erro.motivo, r.erro.mensagem);
      integracao = r;
    }

    const celular = celularParaCadastro(telefone);
    if (!celular) return recusa("telefone_invalido", "Telefone da conversa não é um celular brasileiro.");

    const existentes = await clientesDoTelefone(integracao, companyId, telefone);
    if (existentes.length) return { ok: true, clienteId: existentes[0], criado: false };

    const contato = await FindContactByNumber(telefone, companyId).catch(() => null);
    const nomeFinal = ehNomeDeVerdade(nome) ? texto(nome, 120) : ehNomeDeVerdade(contato?.name) ? texto(contato?.name, 120) : "";
    if (!nomeFinal) {
      return recusa("sem_nome", "Preciso do nome do cliente para fazer o cadastro.");
    }

    const doc = documento(cpf);
    const emailFinal = ehEmailValido(texto(email, 120))
      ? texto(email, 120)
      : ehEmailValido(contato?.email || "")
        ? contato?.email
        : "";

    const r = await chamarGestaoClick(integracao, "post", "clientes", {
      body: {
        tipo_pessoa: doc?.tipo || "PF",
        nome: nomeFinal,
        celular,
        email: emailFinal || "",
        ...(doc?.tipo === "PJ" ? { cnpj: doc.numero } : doc ? { cpf: doc.numero } : {}),
        ativo: "1"
      }
    });

    const id = r?.data?.id ? String(r.data.id) : null;
    if (!id) return recusa("falhou", "O GestãoClick não devolveu o cadastro do cliente.");

    if (contato) await (contato as Contact).update({ gestaoClickClienteId: id }).catch(() => undefined);
    logger.info(`[gestaoclick] empresa ${companyId}: cliente ${id} cadastrado pelo agente`);
    return { ok: true, clienteId: id, criado: true };
  } catch (err: any) {
    logger.warn(`[gestaoclick] empresa ${companyId}: cadastro pelo agente falhou: ${err?.message}`);
    return recusa("falhou", `Não consegui cadastrar no GestãoClick: ${err?.message || "erro"}`);
  }
};

/** Duas horas: o tempo de uma conversa de agendamento, com folga. */
const JANELA_DA_MESMA_OS_S = 2 * 60 * 60;
const chaveDaOs = (companyId: number, telefone: string) =>
  `gestaoclick:os-aberta:${companyId}:${soDigitos(telefone)}`;

export const abrirOsNoGestaoClick = async ({
  companyId,
  telefone,
  nome,
  equipamento,
  marca,
  modelo,
  defeito,
  condicoes,
  acessorios,
  observacoes
}: {
  companyId: number;
  telefone: string;
  nome?: string;
  equipamento?: string;
  marca?: string;
  modelo?: string;
  defeito?: string;
  condicoes?: string;
  acessorios?: string;
  observacoes?: string;
}): Promise<ResultadoDaOs> => {
  try {
    const r0 = await integracaoParaEscrever(companyId);
    if ("erro" in r0) return recusa(r0.erro.motivo, r0.erro.mensagem);
    const integracao = r0;

    if (!integracao.osSituacaoInicialId) {
      return recusa("sem_situacao", "A loja não escolheu a situação inicial da O.S. no CRM.");
    }

    const defeitoFinal = texto(defeito, 1000);
    if (!defeitoFinal) return recusa("sem_defeito", "Preciso saber qual é o defeito do aparelho.");
    if (!texto(modelo) && !texto(equipamento)) {
      return recusa("sem_aparelho", "Preciso saber qual é o aparelho (equipamento, marca e modelo).");
    }

    try {
      const guardada = await lerCache(chaveDaOs(companyId, telefone));
      if (guardada) {
        const g = JSON.parse(guardada);
        return { ok: true, numero: g.numero, situacao: g.situacao, clienteId: g.clienteId, jaExistia: true };
      }
    } catch {
      /* sem Redis, segue: o pior caso é uma O.S. a mais */
    }

    const cliente = await garantirClienteNoGestaoClick({ companyId, telefone, nome, integracao });
    if (cliente.ok === false) return recusa(cliente.motivo, cliente.mensagem);

    const r = await chamarGestaoClick(integracao, "post", "ordens_servicos", {
      body: {
        cliente_id: cliente.clienteId,
        situacao_id: integracao.osSituacaoInicialId,
        data_entrada: diaCivil(Date.now()),
        ...(integracao.osVendedorId ? { vendedor_id: integracao.osVendedorId } : {}),
        observacoes: texto(observacoes, 1000) || "O.S. aberta pelo atendimento do WhatsApp.",
        equipamentos: [
          {
            equipamento: {
              equipamento: texto(equipamento, 100) || "Celular",
              marca: texto(marca, 100),
              modelo: texto(modelo, 100),
              serie: "",
              condicoes: texto(condicoes, 1000),
              defeitos: defeitoFinal,
              acessorios: texto(acessorios, 500)
            }
          }
        ]
      }
    });

    const os = r?.data || {};
    const numero = os.codigo ? String(os.codigo) : os.id ? String(os.id) : null;
    if (!numero) return recusa("falhou", "O GestãoClick não devolveu o número da O.S.");

    const resultado = {
      ok: true as const,
      numero,
      situacao: os.nome_situacao ? String(os.nome_situacao) : null,
      clienteId: cliente.clienteId,
      jaExistia: false
    };
    await gravarCache(
      chaveDaOs(companyId, telefone),
      JSON.stringify(resultado),
      "EX",
      JANELA_DA_MESMA_OS_S
    ).catch(() => undefined);

    logger.info(`[gestaoclick] empresa ${companyId}: O.S. ${numero} aberta pelo agente (cliente ${cliente.clienteId})`);
    return resultado;
  } catch (err: any) {
    logger.warn(`[gestaoclick] empresa ${companyId}: abrir O.S. pelo agente falhou: ${err?.message}`);
    return recusa("falhou", `Não consegui abrir a O.S. no GestãoClick: ${err?.message || "erro"}`);
  }
};
