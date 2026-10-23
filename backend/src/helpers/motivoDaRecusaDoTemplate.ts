/**
 * Por que a Meta recusou CRIAR um template, dito em português.
 *
 * Na criação a Graph API responde quase sempre `(#100) Invalid parameter` em
 * `error.message`, e o motivo de verdade vem ao lado, em `error_user_title` /
 * `error_user_msg`. O CRM mostrava só o primeiro: a pessoa lia "Invalid
 * parameter" e não tinha o que consertar. Medido em 2026-10-23, criando um
 * carrossel com "Produto {{1}}" no card: o título era "Params Words Ratio
 * Exceeds Limit".
 *
 * Os subcódigos conhecidos viram frase; o resto mostra o texto da Meta (em
 * inglês, mas específico), e só sem ele cai na mensagem genérica.
 */
const POR_SUBCODIGO: Record<number, string> = {
  2388293:
    "A Meta recusou: há variáveis demais para o tamanho do texto. Escreva mais palavras em volta de cada {{n}} (no texto principal e no texto dos cards) ou use menos variáveis.",
  2388299:
    "A Meta recusou: uma variável não pode ficar no começo nem no fim do texto. Coloque alguma palavra antes e depois de cada {{n}}.",
  2388312:
    "A Meta recusou: todo card do carrossel precisa de pelo menos um botão.",
  2388024:
    "Já existe um template com este nome neste idioma. Escolha outro nome."
};

export const motivoDaRecusaDoTemplate = (err: any): string => {
  const erro = err?.response?.data?.error;
  const traduzido = POR_SUBCODIGO[Number(erro?.error_subcode)];
  if (traduzido) return traduzido;

  const titulo = String(erro?.error_user_title || "").trim();
  const detalhe = String(erro?.error_user_msg || "").trim();
  if (titulo || detalhe) {
    return `A Meta recusou o template: ${[titulo, detalhe].filter(Boolean).join(" — ")}`;
  }

  return (
    erro?.message ||
    err?.response?.data?.message ||
    "Não foi possível criar o template"
  );
};
