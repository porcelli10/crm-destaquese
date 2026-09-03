/**
 * Normaliza para comparar busca: minusculas e sem acento.
 *
 * ## Por que ignorar acento nos DOIS sentidos
 *
 * Quem digita quase nunca acentua, e quem cadastrou acentuou as vezes. Medido
 * nas 38 empresas em 2026-09-03: **3 nomes tem acento** ("Referencia Cell",
 * "Otica Ipes"). Sao poucos, e sao exatamente os que alguem procuraria e nao
 * acharia — com a busca sensivel a acento, cada grafia esconde a outra e a
 * tela responde "nenhum resultado" para uma linha que esta ali.
 *
 * E a mesma regra que o backend ja aplica em `helpers/buscaSemAcento`, pelo
 * mesmo motivo medido no catalogo da Tupa: dos 95 produtos que falam de
 * "botao", 81 estao escritos sem o til.
 *
 * ## A faixa dos diacriticos e comparada por CODIGO
 *
 * Os combinantes U+0300..U+036F sao invisiveis no editor e nao sobrevivem a um
 * copiar-e-colar nem a uma normalizacao do arquivo — escritos dentro de uma
 * classe de caracteres, um deles faltando faria a busca falhar so nas letras
 * acentuadas, calada.
 *
 * ## Uma implementacao so
 *
 * Ela nasceu privada dentro de `pages/Painel`, e saiu para ca quando a busca
 * de empresas precisou da mesma coisa. Duas copias divergiriam justamente nos
 * caracteres em que discordassem — e ninguem desconfia disso olhando o
 * resultado.
 */
const PRIMEIRO_DIACRITICO = 0x0300;
const ULTIMO_DIACRITICO = 0x036f;

export const semAcento = texto =>
  Array.from(String(texto || "").toLowerCase().normalize("NFD"))
    .filter(caractere => {
      const codigo = caractere.codePointAt(0);
      return codigo < PRIMEIRO_DIACRITICO || codigo > ULTIMO_DIACRITICO;
    })
    .join("");

export default semAcento;
