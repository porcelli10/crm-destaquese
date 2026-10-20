/**
 * O Enter do campo de mensagem envia ou pula linha?
 *
 * No computador o Enter envia e o Shift+Enter pula linha, como no WhatsApp
 * Web. No celular não existe Shift: até 2026-10-20 o Enter do teclado virtual
 * sempre enviava e não havia como escrever uma mensagem em mais de uma linha.
 * Lá vale o que o app do WhatsApp faz — o Enter pula linha e só o botão de
 * enviar manda.
 *
 * `toque` é aparelho cujo ponteiro principal é o dedo (ver `ehAparelhoDeToque`).
 * Notebook com tela de toque continua "computador": o ponteiro principal é o
 * mouse/touchpad, e quem tem teclado físico espera o Enter enviando.
 */
export const enterEnvia = ({ key, shiftKey, toque }) =>
  key === "Enter" && !shiftKey && !toque;

export const ehAparelhoDeToque = () => {
  try {
    return window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  } catch (e) {
    return false;
  }
};
