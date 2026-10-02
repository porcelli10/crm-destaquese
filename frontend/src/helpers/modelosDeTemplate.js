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

/** " na loja X" — neutro em gênero, como `apresentacao`. Sem nome, nada. */
const nomeDaLoja = (empresa) => {
  const nome = String(empresa || "").trim();
  return nome ? ` na loja ${nome}` : "";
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
  {
    id: "cobranca_em_aberto",
    rotulo: "Cobrança em aberto",
    descricao:
      "Aviso de valor em aberto com vencimento — serve à cobrança manual e à régua automática.",
    montar: (empresa) => ({
      name: "cobranca_em_aberto",
      category: "UTILITY",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Identificamos um valor de {{2}} em aberto, com vencimento em {{3}}.\n\n` +
        "Se o pagamento já foi feito, desconsidere esta mensagem. Caso precise de ajuda ou queira combinar outra data, é só responder por aqui.",
      examples: { 1: "Ana", 2: "R$ 120,00", 3: "05/10/2026" },
    }),
  },
  {
    id: "orcamento_para_aprovacao",
    rotulo: "Orçamento pronto para aprovação",
    descricao:
      "Avisa que o orçamento da O.S. está pronto, com o valor, e pede a aprovação por resposta.",
    montar: (empresa) => ({
      name: "orcamento_para_aprovacao",
      category: "UTILITY",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} O orçamento do seu {{2}} está pronto, no valor de {{3}}.\n\n` +
        "Para aprovar o serviço ou tirar dúvidas, é só responder esta mensagem.",
      examples: { 1: "Ana", 2: "iPhone 13", 3: "R$ 350,00" },
    }),
  },
  {
    id: "pronto_para_retirada",
    rotulo: "Aparelho pronto para retirada",
    descricao:
      "Avisa que o serviço da O.S. foi concluído e o equipamento pode ser retirado.",
    montar: (empresa) => ({
      name: "pronto_para_retirada",
      category: "UTILITY",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} O seu {{2}} já está pronto para retirada.\n\n` +
        "A retirada é feita no nosso horário de funcionamento. Se tiver alguma dúvida, é só responder esta mensagem.",
      examples: { 1: "Ana", 2: "iPhone 13" },
    }),
  },
  {
    id: "nao_compareceu",
    rotulo: "Não compareceu — remarcar",
    descricao:
      "Follow-up de quem faltou ao horário marcado, oferecendo um novo horário.",
    montar: (empresa) => ({
      name: "nao_compareceu",
      category: "UTILITY",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Vimos que você não conseguiu comparecer ao atendimento marcado para {{2}}.\n\n` +
        "Se quiser escolher um novo horário, é só responder esta mensagem que a gente remarca.",
      examples: { 1: "Ana", 2: "sábado, 04/10 às 10:00" },
    }),
  },
  {
    id: "avaliacao_atendimento",
    rotulo: "Pedido de avaliação",
    descricao:
      "Pede a opinião do cliente depois do atendimento. A Meta costuma tratar como Marketing.",
    montar: (empresa) => ({
      name: "avaliacao_atendimento",
      category: "MARKETING",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Obrigado por escolher a nossa equipe. A sua opinião ajuda muito a melhorarmos o atendimento.\n\n` +
        "Se puder, responda esta mensagem contando como foi a sua experiência.",
      examples: { 1: "Ana" },
    }),
  },
  {
    id: "retomar_atendimento",
    rotulo: "Retomar contato (sem resposta)",
    descricao:
      "Follow-up de quem pediu um orçamento ou informação e parou de responder. Marketing.",
    montar: (empresa) => ({
      name: "retomar_atendimento",
      category: "MARKETING",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Estamos entrando em contato para saber se você ainda tem interesse em {{2}}.\n\n` +
        "Se quiser seguir em frente ou tirar alguma dúvida, é só responder esta mensagem.",
      examples: { 1: "Ana", 2: "a troca de tela do iPhone 13" },
    }),
  },
  {
    id: "pronto_retirada",
    rotulo: "Pronto para retirada (com botão)",
    descricao:
      "Aviso de O.S. concluída, sem variáveis, para a automação do Kanban. Troque [ENDEREÇO DA LOJA] pelo endereço real.",
    montar: (empresa) => ({
      name: "pronto_retirada",
      category: "UTILITY",
      language: "pt_BR",
      body:
        "Olá, ✅\n\n" +
        `Seu aparelho já está pronto para retirada${nomeDaLoja(empresa)} - [ENDEREÇO DA LOJA] 📱\n\n` +
        "Pode vir no horário de atendimento da loja.\n" +
        "Qualquer dúvida, estamos à disposição!",
      examples: {},
      buttons: ["Confirmado!"],
    }),
  },
  {
    id: "avaliacao_google",
    rotulo: "Avaliação do Google (com botão)",
    descricao:
      "Pedido de avaliação ao fechar o atendimento, sem variáveis. Troque [LINK DA AVALIAÇÃO DO GOOGLE] pelo link da loja.",
    montar: () => ({
      name: "avaliacao_google",
      category: "UTILITY",
      language: "pt_BR",
      body:
        "Olá, 😊\n" +
        "Seu atendimento referente ao seu aparelho foi finalizado!\n\n" +
        "Para concluirmos o registro interno de qualidade do serviço, você pode confirmar sua experiência pelo link abaixo:\n\n" +
        "[LINK DA AVALIAÇÃO DO GOOGLE]\n\n" +
        "Obrigado.",
      examples: {},
      buttons: ["Conta comigo!"],
    }),
  },
  {
    id: "follow_nao_compareceu_1",
    rotulo: "Não compareceu — reagendar (com botão)",
    descricao:
      "Follow-up de quem faltou ao diagnóstico agendado, sem variáveis, com botão para reagendar.",
    montar: () => ({
      name: "follow_nao_compareceu_1",
      category: "UTILITY",
      language: "pt_BR",
      body:
        "Olá, 😊\n" +
        "Percebemos que você não conseguiu comparecer ao seu diagnóstico agendado.\n\n" +
        "Podemos consultar um horário que fique melhor pra você?\n\n" +
        "Ficamos à disposição!",
      examples: {},
      buttons: ["Reagendar"],
    }),
  },
  /*
   * Os três de CAMPANHA levam mídia no CABEÇALHO e abrem o formulário já nesse
   * modo (`cabecalho: "media"`): a pessoa só escolhe o arquivo, e o formato
   * (imagem, vídeo ou PDF) sai dele. Campanha de WhatsApp só sai por template e
   * a mídia só pode ir no cabeçalho — é o que o seletor de mídia da campanha
   * pede depois, quando o template estiver aprovado.
   *
   * O texto é genérico de propósito: a oferta está na mídia, e o corpo só
   * chama para a conversa. Um botão de resposta rápida abre a janela de 24h,
   * e a partir dali o atendimento segue normalmente.
   */
  {
    id: "campanha_imagem",
    rotulo: "Campanha com imagem",
    descricao:
      "Para disparo em massa com uma imagem (promoção, lançamento, aviso). Ao criar, escolha o arquivo JPG ou PNG no cabeçalho. Marketing.",
    cabecalho: "media",
    montar: (empresa) => ({
      name: "campanha_com_imagem",
      category: "MARKETING",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Preparamos uma novidade para você, confira a imagem acima.\n\n` +
        "Se quiser saber mais, é só tocar no botão abaixo e conversar com a gente.",
      examples: { 1: "Ana" },
      buttons: ["Quero saber mais"],
    }),
  },
  {
    id: "campanha_video",
    rotulo: "Campanha com vídeo",
    descricao:
      "Para disparo em massa com um vídeo (demonstração, lançamento). Ao criar, escolha o arquivo MP4 no cabeçalho — até 16 MB. Marketing.",
    cabecalho: "media",
    montar: (empresa) => ({
      name: "campanha_com_video",
      category: "MARKETING",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Gravamos um vídeo para você, é só dar o play acima.\n\n` +
        "Se quiser saber mais, é só tocar no botão abaixo e conversar com a gente.",
      examples: { 1: "Ana" },
      buttons: ["Quero saber mais"],
    }),
  },
  {
    id: "campanha_pdf",
    rotulo: "Campanha com PDF (catálogo ou tabela)",
    descricao:
      "Para disparo em massa com um PDF (catálogo, tabela de preços, cardápio). Ao criar, escolha o arquivo PDF no cabeçalho. Marketing.",
    cabecalho: "media",
    montar: (empresa) => ({
      name: "campanha_com_pdf",
      category: "MARKETING",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Separamos um material para você, que está no arquivo acima.\n\n` +
        "Se quiser saber mais ou pedir um orçamento, é só tocar no botão abaixo e conversar com a gente.",
      examples: { 1: "Ana" },
      buttons: ["Quero saber mais"],
    }),
  },
  {
    id: "feliz_aniversario",
    rotulo: "Feliz aniversário",
    descricao:
      "Felicitação de aniversário, para o envio automático que a empresa configurar. Marketing.",
    montar: (empresa) => ({
      name: "feliz_aniversario",
      category: "MARKETING",
      language: "pt_BR",
      body:
        `Olá, {{1}}!${apresentacao(empresa)} Hoje é um dia especial, e a nossa equipe quer te desejar um feliz aniversário, com muita saúde e alegria.\n\n` +
        "Se precisar de alguma coisa, é só responder esta mensagem.",
      examples: { 1: "Ana" },
    }),
  },
];

/** Os campos do formulário para o modelo `id`, ou null se não existir. */
export const aplicarModelo = (id, empresa) => {
  const modelo = MODELOS_DE_TEMPLATE.find((m) => m.id === id);
  return modelo ? modelo.montar(empresa) : null;
};
