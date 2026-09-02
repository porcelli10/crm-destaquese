/**
 * Copiar para a área de transferência sem depender do `navigator.clipboard`.
 *
 * Aquela API **não existe em contexto inseguro**, e a segunda VPS já serviu o
 * painel por http. Falhar calado faria a pessoa colar o valor anterior sem
 * perceber — por isso a função devolve se deu certo, e quem chama avisa.
 *
 * Extraída de `components/SharedContactCard` em 2026-09-02, quando o cartão do
 * SMS passou a precisar dela para o endereço do webhook. Duas cópias
 * divergiriam justamente no caminho antigo, que é o que quase ninguém testa.
 */
const copiarTexto = async texto => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch (e) {
    // cai no caminho antigo abaixo
  }

  try {
    const campo = document.createElement("textarea");
    campo.value = texto;
    campo.setAttribute("readonly", "");
    campo.style.position = "absolute";
    campo.style.left = "-9999px";
    document.body.appendChild(campo);
    campo.select();
    const deuCerto = document.execCommand("copy");
    document.body.removeChild(campo);
    return deuCerto;
  } catch (e) {
    return false;
  }
};

export default copiarTexto;
