import { i18n } from "../translate/i18n";

/**
 * Extrai o motivo que o backend mandou, já traduzido quando for uma chave
 * conhecida (`backendErrors.*`).
 *
 * Existe uma implementação só, usada pelo `toastError` e por quem precisa
 * mostrar o erro fixo na tela (o aviso de falha de envio, no rodapé da
 * conversa). Duas implementações divergiriam, e a divergência apareceria como
 * "o toast disse uma coisa e o aviso disse outra".
 *
 * Devolve `null` quando não há motivo nenhum vindo do backend — quem chama
 * decide o que dizer, em vez de receber um texto inventado aqui.
 */
const mensagemDoErro = (err) => {
  // Servidor fora do ar: o interceptador do `api.js` já pôs a mensagem em
  // português no `err.message`. Sem isto o toast não mostrava nada (não há
  // motivo do backend) e quem lia `err.message` mostrava o texto em inglês.
  if (err?.servidorIndisponivel) return err.message;

  const motivo = err?.response?.data?.error;

  if (!motivo) return null;

  return i18n.exists(`backendErrors.${motivo}`)
    ? i18n.t(`backendErrors.${motivo}`)
    : motivo;
};

export default mensagemDoErro;
