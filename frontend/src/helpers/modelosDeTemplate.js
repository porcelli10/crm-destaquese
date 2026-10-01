/**
 * Modelos PRONTOS para o "Criar template" — o lojista escolhe e o formulário
 * já vem preenchido (nome, categoria, corpo e os exemplos que a Meta exige).
 *
 * Existe porque escrever um template que a Meta aprove é o passo em que o
 * lojista desiste: variável no começo ou no fim do corpo, duas variáveis
 * coladas, exemplo faltando ou tom de propaganda numa categoria Utilidade
 * reprovam, e o motivo só volta depois da revisão.
 *
 * Cada modelo é uma FUNÇÃO do nome da empresa: o nome entra fixo no texto
 * (cada empresa tem a própria WABA, então o template é dela). Sem nome, o
 * texto fica neutro em vez de deixar "a equipe ." no corpo.
 *
 * O lembrete de agendamento casa com o agente de IA (aba Agenda → "Template do
 * lembrete"): {{1}} = [nome] do lead e {{2}} = [horario] ("sábado, 04/10 às
 * 10:00" ou "quinta, 18/09 de manhã"). Por isso o corpo diz "marcado para
 * {{2}}", que lê bem nos dois formatos, e não pede botão: a resposta em texto
 * livre reabre a janela de 24h e o agente segue a conversa.
 */

/** "Aqui é a equipe X." — neutro em gênero ("na Leo Cell" × "no Empório"). */
const apresentacao = (empresa) => {
  const nome = String(empresa || "").trim();
  return nome ? ` Aqui é a equipe ${nome}.` : "";
};

export const MODELOS_DE_TEMPLATE = [
  {
    id: "lembrete_agendamento",
    rotulo: "Lembrete de agendamento",
    descricao:
      "Usado pelo agente de IA para lembrar o horário quando a janela de 24h já fechou.",
    montar: (empresa) => ({
      name: "lembrete_agendamento",
      category: "UTILITY",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Passando para lembrar que o seu atendimento está marcado para {{2}}.\n\n` +
        "Podemos confirmar sua presença? Se precisar remarcar, é só responder esta mensagem.",
      examples: { 1: "Ana", 2: "sábado, 04/10 às 10:00" },
    }),
  },
];

/** Os campos do formulário para o modelo `id`, ou null se não existir. */
export const aplicarModelo = (id, empresa) => {
  const modelo = MODELOS_DE_TEMPLATE.find((m) => m.id === id);
  return modelo ? modelo.montar(empresa) : null;
};
