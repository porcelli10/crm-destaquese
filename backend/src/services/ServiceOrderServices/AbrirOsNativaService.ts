// Abrir uma O.S. NATIVA do CRM (tabela ServiceOrders) pelo AGENTE, via a rota
// externa POST /api/os/crm. É a camada fina: valida a entrada que o agente
// manda, mapeia para os campos do CreateServiceOrderService e devolve um
// contrato igual ao do fluxo GestãoClick ({ ok, numero, status, link, ... } ou
// { ok:false, motivo, mensagem }), para o agente ter UM vocabulário só.
//
// Por que validar aqui em vez de deixar o CreateServiceOrderService lançar: o
// agente repete a `mensagem` ao gestor na conversa — uma recusa com motivo é
// resposta; uma exceção 500 não é. A criação de fato (número sequencial,
// vínculo de contato pelo telefone, total a partir dos itens) continua no
// CreateServiceOrderService, sem duplicação.

import CreateServiceOrderService from "./CreateServiceOrderService";
import { linkPublicoDaOs } from "./valoresDaOs";
import { statusLabel } from "./serviceOrderStatus";
import { ehTelefoneBrasileiro, comDdiDoBrasil } from "../../helpers/numeroBrasileiro";

export interface AbrirOsNativaParams {
  companyId: number;
  telefone: string;
  nome?: string;
  /** Rótulo livre do aparelho ("Celular", "iPhone 12"). Vai para equipmentType. */
  equipamento?: string;
  marca?: string;
  modelo?: string;
  defeito?: string;
  /** Valor estimado; vira UM item de serviço para o total bater. */
  valor?: number | string;
  /** Usuário que abriu, quando houver (o agente não tem). */
  userId?: number;
}

export interface ResultadoAbrirOsNativa {
  ok: boolean;
  numero?: number;
  status?: string;
  link?: string | null;
  valorTotal?: number | null;
  motivo?: string;
  mensagem?: string;
}

const recusa = (motivo: string, mensagem: string): ResultadoAbrirOsNativa => ({
  ok: false,
  motivo,
  mensagem
});

const AbrirOsNativaService = async (
  params: AbrirOsNativaParams
): Promise<ResultadoAbrirOsNativa> => {
  const nome = String(params.nome || "").trim();
  const defeito = String(params.defeito || "").trim();
  const equipamento = String(params.equipamento || "").trim();
  const marca = String(params.marca || "").trim();
  const modelo = String(params.modelo || "").trim();

  if (!nome) {
    return recusa("sem_nome", "Qual o nome do cliente? Preciso dele para abrir a O.S.");
  }
  if (!defeito) {
    return recusa("sem_defeito", "Qual o defeito/motivo? Sem isso não consigo abrir a O.S.");
  }
  if (!equipamento && !marca && !modelo) {
    return recusa("sem_aparelho", "Qual o aparelho (ex.: iPhone 12)? Preciso dele para abrir a O.S.");
  }
  if (!ehTelefoneBrasileiro(params.telefone)) {
    return recusa("telefone_invalido", "O telefone do cliente não parece válido. Confira o DDD e o número.");
  }

  // Valor → 1 item de serviço, para o total da O.S. bater com o informado.
  const montante = Number(params.valor);
  const items =
    Number.isFinite(montante) && montante > 0
      ? [{ description: defeito, type: "servico", quantity: 1, unitPrice: montante }]
      : [];

  try {
    const os = await CreateServiceOrderService({
      companyId: params.companyId,
      userId: params.userId,
      customerName: nome,
      customerPhone: comDdiDoBrasil(params.telefone),
      reportedIssue: defeito,
      equipmentType: equipamento || undefined,
      brand: marca || undefined,
      model: modelo || undefined,
      status: "aberto",
      items,
      openedByName: "Agente (WhatsApp)"
    });

    return {
      ok: true,
      numero: os.number,
      status: statusLabel(os.status),
      link: linkPublicoDaOs(os) || null,
      valorTotal:
        os.totalValue === null || os.totalValue === undefined ? null : Number(os.totalValue)
    };
  } catch (err: any) {
    return recusa(
      "falhou",
      "Não consegui abrir a O.S. agora. Tente de novo em alguns minutos."
    );
  }
};

export default AbrirOsNativaService;
