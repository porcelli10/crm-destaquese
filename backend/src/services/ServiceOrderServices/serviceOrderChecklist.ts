import AppError from "../../errors/AppError";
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
export const CHECKLIST_PADRAO: { key: string; label: string; simNao?: boolean }[] = [
  // O que o aparelho trouxe junto (2026-11-03, pedido do Fabio): só Sim ou
  // Não — não existe "não testado" para saber se o chip está na gaveta.
  { key: "comChip", label: "Entrou com chip", simNao: true },
  { key: "comCartaoMemoria", label: "Entrou com cartão de memória", simNao: true },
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

/**
 * Teto do termo. O PDF quebra página sozinho, mas um termo de várias páginas
 * deixa de ser lido; 5.000 caracteres cabem com folga em qualquer termo de
 * garantia de assistência técnica.
 */
export const LIMITE_DO_TERMO = 5000;

export interface TermoParaTela {
  /** O texto que vale hoje (o próprio ou o padrão). */
  texto: string;
  /** `true` quando a empresa nunca escreveu o dela: vale o padrão. */
  usandoPadrao: boolean;
  /** `true` quando a empresa tirou o termo do PDF ("off"). */
  desligado: boolean;
  padrao: string;
}

/**
 * O termo como a tela de configuração precisa vê-lo. Desligado continua
 * devolvendo o padrão no `texto`, para quem religar ter de onde partir.
 */
export const termoParaTela = async (
  companyId: number
): Promise<TermoParaTela> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_TERMO_GARANTIA }
  });
  const valor = (setting?.value || "").trim();

  if (valor === "off") {
    return { texto: TERMO_PADRAO, usandoPadrao: true, desligado: true, padrao: TERMO_PADRAO };
  }
  return {
    texto: valor || TERMO_PADRAO,
    usandoPadrao: !valor,
    desligado: false,
    padrao: TERMO_PADRAO
  };
};

/**
 * Grava o termo da empresa.
 *
 * - `imprimir: false` → "off": o PDF e a página pública saem sem termo.
 * - texto vazio, ou igual ao padrão → apaga a linha e volta a valer o padrão.
 *   Gravar uma cópia do padrão o congelaria: uma revisão futura do texto
 *   padrão não alcançaria quem nunca escreveu o próprio.
 * - texto acima do teto é recusado, não cortado: cortar um termo jurídico no
 *   meio de uma frase muda o que ele diz.
 */
export const salvarTermoDeGarantia = async (
  companyId: number,
  { texto, imprimir }: { texto?: unknown; imprimir?: unknown }
): Promise<TermoParaTela> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_TERMO_GARANTIA }
  });

  const gravar = async (value: string | null): Promise<void> => {
    if (value === null) {
      if (setting) await setting.destroy();
      return;
    }
    if (setting) await setting.update({ value });
    else await Setting.create({ companyId, key: CHAVE_TERMO_GARANTIA, value } as any);
  };

  if (imprimir === false) {
    await gravar("off");
    return termoParaTela(companyId);
  }

  const limpo = String(texto ?? "")
    .replace(/\r\n/g, "\n")
    .trim();

  if (limpo.length > LIMITE_DO_TERMO) {
    // Erro de validação com a frase pronta, como a cor inválida.
    throw new AppError(
      `O termo pode ter no máximo ${LIMITE_DO_TERMO} caracteres (tem ${limpo.length}).`,
      400
    );
  }

  // "off" digitado como texto desligaria o termo por acidente.
  if (!limpo || limpo === TERMO_PADRAO || limpo.toLowerCase() === "off") {
    await gravar(null);
  } else {
    await gravar(limpo);
  }

  return termoParaTela(companyId);
};
