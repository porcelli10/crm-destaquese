/**
 * Recarrega a página UMA vez, com trava contra laço.
 *
 * Nasceu dentro do `SocketContext` (token vencido na reconexão) e virou helper
 * quando o error boundary passou a precisar da mesma coisa por outro motivo —
 * um arquivo de tela que não existe mais depois de um deploy. Duas travas
 * separadas não serviriam: elas se ignorariam, e dois motivos de recarga na
 * mesma janela produziriam justamente o laço que cada uma sozinha evita.
 *
 * **São duas travas, e a segunda é a que importa.** `jaRecarregou` é uma
 * variável de módulo: ela morre justamente no reload, então sozinha não impede
 * nada entre um carregamento e o seguinte — que é a forma que o laço tomou em
 * 2026-08-20. O `sessionStorage` sobrevive ao reload e é o que corta o ciclo.
 *
 * Trinta segundos é folgado para o app subir e o axios renovar o token, e
 * curto o bastante para não atrapalhar uma recuperação legítima mais tarde.
 * `sessionStorage` e não `localStorage`: é estado desta aba, e duas abas
 * abertas não devem travar uma à outra.
 *
 * O nome da chave é histórico (nasceu no socket) e foi mantido de propósito:
 * trocá-lo abriria uma janela em que a aba velha e a nova não se enxergam.
 */
const CHAVE = "socketRecarregouEm";
const JANELA_MS = 30 * 1000;
const ESPERA_ANTES_DO_RELOAD_MS = 1000;

let jaRecarregou = false;

/** Devolve `true` se a recarga foi mesmo agendada. */
const recarregarUmaVez = (motivo) => {
  if (jaRecarregou) return false;

  try {
    const ultimo = Number(sessionStorage.getItem(CHAVE)) || 0;
    if (Date.now() - ultimo < JANELA_MS) {
      console.warn("recarga suprimida (acabou de recarregar): " + motivo);
      jaRecarregou = true;
      return false;
    }
    sessionStorage.setItem(CHAVE, String(Date.now()));
  } catch (e) {
    // sessionStorage bloqueado (aba anônima com restrição): sobra a trava de
    // memória, que já era o comportamento anterior.
  }

  jaRecarregou = true;
  console.warn("recarregando: " + motivo);
  setTimeout(() => window.location.reload(), ESPERA_ANTES_DO_RELOAD_MS);
  return true;
};

export default recarregarUmaVez;
