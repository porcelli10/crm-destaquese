import Contact from "../../models/Contact";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { anexarNaOs, chamarGestaoClick } from "./gestaoClickClient";
import { clientesDoTelefone, integracaoAtiva } from "./GestaoClickClienteService";
import { cidadeIdNoGestaoClick, imagensDoTelefone, origemDoTelefone } from "./ConversaParaAOsService";
import {
  camposParaCompletar,
  celularParaCadastro,
  cepFormatado,
  dataDeNascimento,
  ehTipoDaOs,
  linkDaOs,
  RegrasDaOs,
  TipoDaOs
} from "../../helpers/gestaoClick";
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
 *
 * ## A O.S. completa (2026-10-23)
 *
 * Com `osRegras` na integração: a situação depende do caso (`tipo`: loja,
 * motoboy, garantia), o canal de venda é fixo ("Internet"), o centro de custo
 * sai da ORIGEM do lead (1ª mensagem: "vim pelo site" = ADS, Instagram), entra
 * o produto de entrega quando há motoboy, os itens que o agente cotou (tela,
 * bateria) com o valor, e as fotos que o cliente mandou viram anexo. O
 * cadastro leva CPF, nascimento e endereço; o que já existe só é COMPLETADO
 * nos campos vazios. A resposta traz o link do PDF da O.S.
 */

export type ResultadoDoCadastro =
  | { ok: true; clienteId: string; criado: boolean }
  | { ok: false; motivo: string; mensagem: string };

export type ResultadoDaOs =
  | {
      ok: true;
      numero: string;
      situacao: string | null;
      clienteId: string;
      jaExistia: boolean;
      link?: string | null;
      anexos?: number;
      valorTotal?: number | null;
    }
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

export type EnderecoDoCliente = {
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
};

/** O endereço no formato do GestãoClick. Sem CEP ou sem rua, não vai. */
const enderecoParaOGestaoClick = async (
  integracao: GestaoClickIntegration,
  e?: EnderecoDoCliente
): Promise<Record<string, string> | null> => {
  if (!e) return null;
  const cep = cepFormatado(e.cep);
  if (!cep || !texto(e.logradouro)) return null;
  const estado = texto(e.estado, 2).toUpperCase() || "SP";
  const cidadeId = await cidadeIdNoGestaoClick(integracao, estado, texto(e.cidade, 80)).catch(() => null);
  return {
    cep,
    logradouro: texto(e.logradouro, 120),
    numero: texto(e.numero, 20),
    complemento: texto(e.complemento, 80),
    bairro: texto(e.bairro, 80),
    ...(cidadeId ? { cidade_id: cidadeId } : {}),
    nome_cidade: texto(e.cidade, 80),
    estado
  };
};

/**
 * Cadastro que já existe: só PREENCHE o que está vazio (decisão do Fabio,
 * 23/10). Lê antes, para não sobrescrever o que a loja cadastrou. Falha aqui
 * não impede a O.S.
 */
const completarCadastro = async (
  integracao: GestaoClickIntegration,
  companyId: number,
  clienteId: string,
  novos: { cpf?: string | null; data_nascimento?: string | null; endereco?: any }
): Promise<void> => {
  if (!novos.cpf && !novos.data_nascimento && !novos.endereco) return;
  try {
    const r = await chamarGestaoClick(integracao, "get", `clientes/${clienteId}`);
    const atual = r?.data;
    if (!atual?.id) return;
    const campos = camposParaCompletar(atual, novos);
    if (!Object.keys(campos).length) return;
    await chamarGestaoClick(integracao, "put", `clientes/${clienteId}`, {
      body: { tipo_pessoa: atual.tipo_pessoa || "PF", nome: atual.nome, ...campos }
    });
    logger.info(`[gestaoclick] empresa ${companyId}: cadastro ${clienteId} completado (${Object.keys(campos).join(", ")})`);
  } catch (err: any) {
    logger.warn(`[gestaoclick] empresa ${companyId}: completar cadastro ${clienteId} falhou: ${err?.message}`);
  }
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
  nascimento,
  endereco,
  integracao: dada
}: {
  companyId: number;
  telefone: string;
  nome?: string;
  email?: string;
  cpf?: string;
  nascimento?: string;
  endereco?: EnderecoDoCliente;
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

    const doc = documento(cpf);
    const nascimentoFinal = dataDeNascimento(nascimento);
    const enderecoFinal = await enderecoParaOGestaoClick(integracao, endereco);

    const existentes = await clientesDoTelefone(integracao, companyId, telefone);
    if (existentes.length) {
      await completarCadastro(integracao, companyId, existentes[0], {
        cpf: doc?.tipo === "PF" ? doc.numero : null,
        data_nascimento: nascimentoFinal,
        endereco: enderecoFinal
      });
      return { ok: true, clienteId: existentes[0], criado: false };
    }

    const contato = await FindContactByNumber(telefone, companyId).catch(() => null);
    const nomeFinal = ehNomeDeVerdade(nome) ? texto(nome, 120) : ehNomeDeVerdade(contato?.name) ? texto(contato?.name, 120) : "";
    if (!nomeFinal) {
      return recusa("sem_nome", "Preciso do nome do cliente para fazer o cadastro.");
    }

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
        ...(nascimentoFinal ? { data_nascimento: nascimentoFinal } : {}),
        ...(enderecoFinal ? { enderecos: [{ endereco: enderecoFinal }] } : {}),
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
const chaveDaOs = (companyId: number, telefone: string, tipo: TipoDaOs) =>
  `gestaoclick:os-aberta:${companyId}:${soDigitos(telefone)}${tipo === "garantia" ? ":garantia" : ""}`;

/** Um item que o agente cotou na conversa (tela, bateria), com o valor dito ao cliente. */
export type ItemDaOs = { produtoId: string; valor?: number | string };

/**
 * Busca o texto dos "Termos de Garantia" de uma OS criada manualmente (via
 * painel do GestãoClick), onde o campo é preenchido automaticamente pelos
 * "Textos padrão" da empresa. Quando o agente cria via API, o GestãoClick
 * não aplica esses padrões sozinho — precisamos passar o texto explicitamente.
 *
 * Estratégia: lê as OSes mais recentes e usa o texto da primeira que tiver
 * `termos_garantia` preenchido. Falha silenciosa — a OS é criada mesmo sem o termo.
 */
const buscarTermosGarantia = async (
  integracao: GestaoClickIntegration,
  companyId: number
): Promise<string | null> => {
  try {
    const r = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
      params: { limite: 10, ordenacao: "id", direcao: "desc" }
    });
    const lista = Array.isArray(r?.data) ? r.data : [];
    for (const os of lista) {
      const equipamentos = Array.isArray(os?.equipamentos) ? os.equipamentos : [];
      const termo = equipamentos
        .map((e: any) => String(e?.equipamento?.termos_garantia ?? "").trim())
        .find((t: string) => t);
      if (termo) return termo;
    }
  } catch (err: any) {
    logger.warn(`[gestaoclick] empresa ${companyId}: busca de termos de garantia falhou: ${err?.message}`);
  }
  return null;
};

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
  observacoes,
  tipo: tipoPedido,
  cpf,
  nascimento,
  email,
  endereco,
  itens,
  delivery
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
  tipo?: string;
  cpf?: string;
  nascimento?: string;
  email?: string;
  endereco?: EnderecoDoCliente;
  itens?: ItemDaOs[];
  /** motoboy busca e/ou entrega; `valor` é a taxa combinada (0 = grátis) */
  delivery?: { valor?: number | string } | boolean;
}): Promise<ResultadoDaOs> => {
  try {
    const r0 = await integracaoParaEscrever(companyId);
    if ("erro" in r0) return recusa(r0.erro.motivo, r0.erro.mensagem);
    const integracao = r0;

    const regras: RegrasDaOs = integracao.osRegras || {};
    const tipo: TipoDaOs = ehTipoDaOs(tipoPedido) ? tipoPedido : "loja";
    const situacaoId = regras.situacoes?.[tipo] || integracao.osSituacaoInicialId;
    if (!situacaoId) {
      return recusa("sem_situacao", "A loja não escolheu a situação inicial da O.S. no CRM.");
    }

    const defeitoFinal = texto(defeito, 1000);
    if (!defeitoFinal) return recusa("sem_defeito", "Preciso saber qual é o defeito do aparelho.");
    if (!texto(modelo) && !texto(equipamento)) {
      return recusa("sem_aparelho", "Preciso saber qual é o aparelho (equipamento, marca e modelo).");
    }

    try {
      const guardada = await lerCache(chaveDaOs(companyId, telefone, tipo));
      if (guardada) {
        const g = JSON.parse(guardada);
        return { ...g, ok: true, jaExistia: true };
      }
    } catch {
      /* sem Redis, segue: o pior caso é uma O.S. a mais */
    }

    const cliente = await garantirClienteNoGestaoClick({
      companyId,
      telefone,
      nome,
      cpf,
      email,
      nascimento,
      endereco,
      integracao
    });
    if (cliente.ok === false) return recusa(cliente.motivo, cliente.mensagem);

    const origem = await origemDoTelefone(companyId, telefone);
    const centroCustoId = regras.centrosCusto?.[origem];
    const produtos = produtosDaOs(itens, delivery, regras.produtoDeliveryId);

    // Termo de garantia: usa o cache em osRegras; se não tiver, busca de uma OS manual recente.
    // Só busca se osRegras estiver configurado — integrações antigas (osRegras null) ficam como antes.
    let termoGarantia = regras.termoGarantia ?? null;
    if (!termoGarantia && integracao.osRegras != null) {
      termoGarantia = await buscarTermosGarantia(integracao, companyId);
      if (termoGarantia) {
        try {
          await GestaoClickIntegration.update(
            { osRegras: { ...regras, termoGarantia } } as any,
            { where: { companyId } }
          );
        } catch {
          /* cache de termos falhou: não impede a O.S. */
        }
      }
    }

    const r = await chamarGestaoClick(integracao, "post", "ordens_servicos", {
      body: {
        cliente_id: cliente.clienteId,
        situacao_id: situacaoId,
        data_entrada: diaCivil(Date.now()),
        ...(integracao.osVendedorId ? { vendedor_id: integracao.osVendedorId } : {}),
        ...(regras.canalVendaId ? { canal_venda_id: regras.canalVendaId } : {}),
        ...(centroCustoId ? { centro_custo_id: centroCustoId } : {}),
        ...(produtos.length ? { produtos } : {}),
        observacoes: observacoesDaOs(observacoes, tipo, endereco),
        equipamentos: [
          {
            equipamento: {
              equipamento: texto(equipamento, 100) || "Celular",
              marca: texto(marca, 100),
              modelo: texto(modelo, 100),
              serie: "",
              condicoes: texto(condicoes, 1000),
              defeitos: defeitoFinal,
              acessorios: texto(acessorios, 500),
              ...(termoGarantia ? { termos_garantia: termoGarantia } : {})
            }
          }
        ]
      }
    });

    const os = r?.data || {};
    const numero = os.codigo ? String(os.codigo) : os.id ? String(os.id) : null;
    if (!numero) return recusa("falhou", "O GestãoClick não devolveu o número da O.S.");

    // POST não retorna hash — busca o registro completo para gerar o link do PDF.
    if (!os.hash && os.id) {
      try {
        const rGet = await chamarGestaoClick(integracao, "get", `ordens_servicos/${os.id}`);
        if (rGet?.data?.hash) os.hash = rGet.data.hash;
      } catch {
        /* falha no GET não impede a O.S. já criada */
      }
    }

    // As fotos da conversa: falha num anexo não desfaz a O.S.
    let anexos = 0;
    if (regras.anexarImagens && os.id) {
      const fotos = await imagensDoTelefone(companyId, telefone).catch(() => []);
      for (const f of fotos) {
        // eslint-disable-next-line no-await-in-loop
        if (await anexarNaOs(integracao, String(os.id), f.arquivo, f.nome).catch(() => false)) anexos += 1;
      }
    }

    const valor = Number(os.valor_total);
    const resultado = {
      ok: true as const,
      numero,
      situacao: os.nome_situacao ? String(os.nome_situacao) : null,
      clienteId: cliente.clienteId,
      jaExistia: false,
      link: linkDaOs(os.hash),
      anexos,
      valorTotal: Number.isFinite(valor) ? valor : null
    };
    await gravarCache(
      chaveDaOs(companyId, telefone, tipo),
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

/**
 * Os produtos da O.S.: os itens cotados (com o valor que o cliente ouviu) e,
 * com motoboy, o produto de entrega da loja com a taxa combinada.
 */
export const produtosDaOs = (
  itens: ItemDaOs[] | undefined,
  delivery: { valor?: number | string } | boolean | undefined,
  produtoDeliveryId: string | undefined
): { produto: Record<string, string> }[] => {
  const dinheiro = (v: unknown): string | null => {
    const n = Number(String(v ?? "").replace(",", "."));
    return String(v ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? n.toFixed(2) : null;
  };
  const lista = (Array.isArray(itens) ? itens : [])
    .filter(i => /^\d+$/.test(String(i?.produtoId ?? "")))
    .slice(0, 5)
    .map(i => {
      const v = dinheiro(i.valor);
      return { produto: { produto_id: String(i.produtoId), quantidade: "1", ...(v ? { valor_venda: v } : {}) } };
    });
  if (delivery && produtoDeliveryId) {
    const v = typeof delivery === "object" ? dinheiro(delivery.valor) : null;
    lista.push({ produto: { produto_id: produtoDeliveryId, quantidade: "1", ...(v ? { valor_venda: v } : {}) } });
  }
  return lista;
};

/** Observações: o que o agente mandou e, no motoboy, o endereço da busca. */
const observacoesDaOs = (observacoes: unknown, tipo: TipoDaOs, e?: EnderecoDoCliente): string => {
  const partes = [texto(observacoes, 1000) || "O.S. aberta pelo atendimento do WhatsApp."];
  if (tipo === "motoboy" && e) {
    const end = [e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, cepFormatado(e.cep)]
      .map(x => texto(x, 120))
      .filter(Boolean)
      .join(", ");
    if (end) partes.push(`Motoboy: ${end}`);
  }
  return partes.join("\n");
};
