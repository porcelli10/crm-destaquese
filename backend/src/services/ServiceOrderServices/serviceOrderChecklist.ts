import Setting from "../../models/Setting";

/**
 * Checklist de entrada do aparelho.
 *
 * Texto livre descreve o que o atendente lembrou de escrever; checklist obriga
 * a passar por cada ponto. É o que responde "meu celular não estava riscado"
 * na entrega — e por isso vai impresso no PDF, junto da assinatura.
 *
 * A lista é fixa de propósito nesta fatia: deixar cada loja montar a própria
 * exigiria uma tela de configuração, e o valor está em ter o registro, não em
 * personalizá-lo. Os itens saem do que uma assistência confere na bancada.
 */
export const CHECKLIST_PADRAO = [
  { key: "liga", label: "Liga" },
  { key: "tela", label: "Tela sem trincos" },
  { key: "touch", label: "Touch funcionando" },
  { key: "carrega", label: "Carrega" },
  { key: "botoes", label: "Botões funcionando" },
  { key: "camera", label: "Câmeras funcionando" },
  { key: "audio", label: "Alto-falante e microfone" },
  { key: "chip", label: "Reconhece chip" },
  { key: "molhado", label: "Sinais de umidade" },
  { key: "reparo", label: "Sinais de reparo anterior" }
];

export type EstadoDoItem = "ok" | "nao" | "na";

/**
 * O checklist é gravado como JSON em `ServiceOrders.checklist`:
 *
 *     { "liga": "ok", "tela": "nao", "camera": "na" }
 *
 * Três estados, e o terceiro importa: "não testado" é diferente de "não
 * funciona". Um aparelho que chega sem carga não tem como ter a câmera
 * testada, e registrar isso como defeito criaria a discussão que o checklist
 * existe para evitar.
 */
export const parseChecklist = (bruto: any): Record<string, EstadoDoItem> => {
  if (!bruto) return {};

  try {
    const dados = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    if (!dados || typeof dados !== "object") return {};
    return dados;
  } catch {
    return {};
  }
};

export const rotuloDoEstado = (estado?: EstadoDoItem): string => {
  if (estado === "ok") return "Sim";
  if (estado === "nao") return "Não";
  return "Não testado";
};

export const CHAVE_TERMO_GARANTIA = "serviceOrderWarrantyTerms";

/**
 * Termo de garantia impresso no rodapé da O.S.
 *
 * O padrão cobre o que o Código de Defesa do Consumidor já garante (90 dias
 * para serviço) e as exclusões que toda assistência precisa deixar escrita —
 * mau uso, queda e umidade — porque sem registro prévio a discussão vira
 * palavra contra palavra.
 *
 * **Não é assessoria jurídica.** É um texto de partida, editável por empresa;
 * cada loja deve revisar com quem cuida do jurídico dela.
 */
export const TERMO_PADRAO =
  "A garantia cobre exclusivamente o serviço executado e as peças substituídas, " +
  "descritas nesta ordem de serviço. Não estão cobertos: danos por queda, " +
  "impacto, contato com líquidos, oxidação, uso de carregadores não originais, " +
  "violação do lacre ou reparo feito por terceiros. O prazo conta a partir da " +
  "data de entrega do aparelho. Aparelhos não retirados em até 90 dias após o " +
  "aviso de conclusão poderão ser cobrados por armazenagem, nos termos da lei.";

export const termoDeGarantia = async (companyId: number): Promise<string> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_TERMO_GARANTIA }
  });

  const valor = setting?.value;

  if (valor === "off") return "";

  return valor || TERMO_PADRAO;
};
