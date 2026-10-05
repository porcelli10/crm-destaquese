/**
 * Traduz a recusa da Bot API numa frase para o atendente. Nunca lança: é
 * chamada de dentro de um `catch`. Sem reconhecer o erro, devolve a chave
 * antiga, que a tela já traduz.
 */
export const motivoDoTelegram = (err: any): string => {
  const codigo = Number(err?.errorCode ?? err?.response?.data?.error_code);
  const original = String(
    err?.description ?? err?.response?.data?.description ?? ""
  );
  const texto = original.toLowerCase();

  if (texto.includes("bot was blocked")) {
    return "A mensagem não foi enviada: o cliente bloqueou o bot no Telegram.";
  }
  if (texto.includes("user is deactivated")) {
    return "A mensagem não foi enviada: a conta do cliente no Telegram foi desativada.";
  }
  if (texto.includes("chat not found") || texto.includes("can't initiate")) {
    return (
      "A mensagem não foi enviada: o Telegram não deixa o bot começar a conversa. " +
      "O cliente precisa mandar uma mensagem (ou /start) para o bot primeiro."
    );
  }
  if (
    texto.includes("business") &&
    (texto.includes("invalid") ||
      texto.includes("not found") ||
      texto.includes("rights"))
  ) {
    return (
      "A mensagem não foi enviada: o bot não tem mais permissão nesta conversa. " +
      "Confira em Telegram Business → Chatbots se o bot ainda está ligado à conta " +
      "e pode responder."
    );
  }
  if (texto.includes("message is too long")) {
    return "A mensagem não foi enviada: o texto passa de 4096 caracteres, o limite do Telegram.";
  }
  if (codigo === 401) {
    return "A mensagem não foi enviada: o token do bot foi revogado. Gere outro no @BotFather e reconecte na página de Conexões.";
  }
  if (codigo === 429) {
    return "A mensagem não foi enviada: o Telegram limitou os envios do bot. Tente de novo em alguns segundos.";
  }
  if (original) {
    return `A mensagem não foi enviada. O Telegram recusou: ${original}`;
  }
  if (!err?.response && (err?.code || err?.message)) {
    return "A mensagem não foi enviada: falha de comunicação com o Telegram. Tente novamente.";
  }
  return "ERR_SENDING_WAPP_MSG";
};

export default motivoDoTelegram;
