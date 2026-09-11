import { semAcento, expressaoSemAcento } from "./buscaSemAcento";
import { removerCodigo, PADRAO_DO_CODIGO_SQL } from "./codigoDeOrigem";

/**
 * A regra de "esta frase identifica de onde o lead veio".
 *
 * ## O marcador não é nosso — já está chegando
 *
 * Quando a landing page do cliente monta o link como
 * `wa.me/55...?text=Olá, vim do Google...`, o WhatsApp abre a conversa com
 * esse texto pronto e a pessoa só aperta enviar. Ele chega como mensagem
 * comum, e até 2026-08-19 o CRM o ignorava.
 *
 * Medido na produção nesse dia, agrupando a 1ª mensagem recebida de cada
 * atendimento: **7 empresas** têm frase de marcação chegando ao vivo — e a
 * maior delas (248 contatos em 30 dias, empresa 15) é
 * "Olá! Vi o anúncio e quero mais informações, por favor.", que nenhuma busca
 * por "vim do" encontraria. É por isso que as frases são DERIVADAS da base e
 * confirmadas por uma pessoa, em vez de escritas à mão: a lista escrita à mão
 * já teria nascido incompleta.
 *
 * ## Por que comparar normalizado
 *
 * O corpo chega com acento inconsistente e espaço sobrando, e a mesma campanha
 * às vezes tem duas grafias. Comparar cru faria "Olá!" e "Ola !" virarem
 * campanhas diferentes. A normalização é a MESMA da busca de estoque
 * (`semAcento`) — uma segunda régua divergiria só nos caracteres em que as
 * duas discordassem, sem erro em lugar nenhum.
 *
 * ## O que NÃO é normalizado, de propósito
 *
 * Pontuação e palavras finais ficam. "...atendimento especializado!" e
 * "...atendimento especializado ibtech" são anúncios diferentes do mesmo
 * cliente, e juntá-los aqui destruiria a única distinção de campanha que este
 * caminho oferece. Quem decide que duas frases são a mesma campanha é a
 * pessoa, dando a elas o mesmo nome de campanha na tela.
 */

/**
 * Frase curta demais não é marcador.
 *
 * O número saiu da base, não do gosto. Agrupando por corpo exato na empresa 9
 * (1ª mensagem de cada atendimento, ≥ 5 contatos distintos): **abaixo de 20
 * caracteres são dezenas de grupos por tamanho** — "oi", "bom dia", "ola",
 * "boa tarde", gente cumprimentando. **A partir de 33 é sempre um grupo só por
 * tamanho**, que é a assinatura de texto de máquina. 25 fica dentro do vão,
 * com folga dos dois lados.
 */
export const MINIMO_DE_CARACTERES = 25;

/**
 * Quantos contatos distintos precisam ter mandado a mesma frase para ela virar
 * sugestão.
 *
 * Contatos DISTINTOS, e não mensagens: uma pessoa insistindo dez vezes na
 * mesma frase não é campanha, é uma pessoa. Cinco é baixo de propósito — a
 * sugestão não faz nada sozinha, ela espera confirmação; o custo de uma
 * sugestão errada é uma linha a mais na tela, e o de uma que falta é uma
 * campanha invisível para sempre.
 */
export const MINIMO_DE_CONTATOS = 5;

/**
 * Os caracteres que NÃO aparecem na tela e por isso não fazem parte da frase:
 * espaço de largura zero (U+200B), o não-juntador e o juntador (U+200C/D), as
 * marcas de direção (U+200E/F), o word joiner e os invisíveis matemáticos
 * (U+2060–2064), o BOM (U+FEFF) e o hífen condicional (U+00AD).
 *
 * ## Por que isto existe — a CB CONECT (empresa 25), 2026-09-11
 *
 * A landing page dela manda `Olá, vim do Google! Preciso de reparo em meu
 * celular. Pode me ajudar?` com uma **marca d'água escondida** no meio da
 * palavra "reparo": ~260 caracteres de largura zero codificando um id em
 * bits (U+200C = 1, U+200B = 0, U+2060 separa). O id muda a cada clique.
 *
 * Duas consequências, e as duas vinham do mesmo lugar:
 *
 * 1. **611 mensagens de 604 contatos viravam 611 marcadores diferentes.** A
 *    campanha do Google dessa loja nunca pôde ser confirmada — a sugestão
 *    exige 5 contatos com a MESMA frase, e nenhuma frase se repetia.
 * 2. **A tela de sugestões dava erro.** Ordenar essas 641 linhas na collation
 *    do banco (`en_US.utf8`) leva **104 s** — o `strcoll` do glibc degenera
 *    com strings feitas de caracteres que ele considera ignoráveis — e a
 *    consulta estourava o timeout de 30 s do Sequelize. As outras 26 mil
 *    mensagens da empresa ordenam em 50 ms.
 *
 * Tirá-los da normalização resolve os dois de uma vez: a frase volta a ser
 * uma só, e some da ordenação o que fazia a collation sofrer.
 *
 * O U+200D entra na lista embora faça parte de alguns emoji compostos
 * (👨‍👩‍👧). O marcador é chave de comparação, não texto de exibição — o que a
 * tela mostra é o corpo cru, no `exemplo` — e uma landing page pode usá-lo
 * como enchimento tanto quanto os outros.
 *
 * As DUAS formas saem daqui, JS e SQL, pelo mesmo motivo de tudo o mais neste
 * arquivo: se divergirem num caractere, a frase confirmada na tela deixa de
 * encontrar as mensagens que a originaram, sem erro nenhum.
 */
const INVISIVEIS = "\u00AD\u200B-\u200F\u2060-\u2064\uFEFF";
export const PADRAO_DE_INVISIVEIS = new RegExp(`[${INVISIVEIS}]`, "g");
/**
 * `\\u` com duas barras: o JavaScript descarta a barra de um escape que não
 * conhece dentro de template literal, e é o Postgres (ARE) que tem de ler o
 * `\uXXXX` — a mesma armadilha do `'\\s+'` logo abaixo.
 */
export const PADRAO_DE_INVISIVEIS_SQL =
  "[\\u00AD\\u200B-\\u200F\\u2060-\\u2064\\uFEFF]";

export const removerInvisiveis = (corpo?: string | null): string =>
  String(corpo || "").replace(PADRAO_DE_INVISIVEIS, "");

/**
 * A forma em que as frases são comparadas e guardadas: sem caractere
 * invisível, minúsculas, sem acento, sem espaço sobrando, com quebra de linha
 * virando espaço.
 *
 * Quebra de linha vira espaço porque o mesmo texto pré-preenchido chega ora
 * numa linha, ora em duas, conforme o cliente de WhatsApp.
 *
 * Os invisíveis saem PRIMEIRO: eles podem estar dentro do `[g...]` do código
 * de clique, e o código só é reconhecido inteiro.
 */
export const normalizarMarcador = (corpo?: string | null): string =>
  semAcento(removerCodigo(removerInvisiveis(corpo)))
    .replace(/\s+/g, " ")
    .trim();

/**
 * Se vale a pena sequer comparar esta mensagem com as regras.
 *
 * É o primeiro filtro do caminho ao vivo, e ele é de graça: uma conta de
 * comprimento em memória, antes de qualquer consulta. Sem ele, cada uma das
 * centenas de milhares de mensagens recebidas custaria uma ida ao banco para
 * quase sempre não achar nada.
 */
export const podeSerMarcador = (corpo?: string | null): boolean =>
  normalizarMarcador(corpo).length >= MINIMO_DE_CARACTERES;

/**
 * A MESMA normalização, do lado do banco.
 *
 * Mora aqui, e não em cada consulta, porque a sugestão e o backfill precisam
 * concordar caractere a caractere: se divergirem, uma frase confirmada na tela
 * não encontra os atendimentos que a originaram, e nada acusa isso. É o mesmo
 * argumento (e o mesmo desenho) de `helpers/buscaSemAcento`, que também tem um
 * lado JS e um lado SQL saindo do mesmo lugar.
 *
 * A ordem importa, e é a mesma do `normalizarMarcador`: **tira os invisíveis,
 * tira o código, depois colapsa o espaço**. Invertendo as duas últimas,
 * sobraria o buraco que o código deixou e a frase não casaria com a mesma
 * frase sem código; com os invisíveis depois do código, um `[g...]` recheado
 * deles não seria reconhecido.
 *
 * `'\\s+'` com DUAS barras, e nada de `[[:space:]]` — as duas armadilhas estão
 * explicadas em `SugerirMarcadoresService` e no `CLAUDE.md`.
 */
export const expressaoDoMarcador = (colunaSql: string): string =>
  `btrim(regexp_replace(regexp_replace(${expressaoSemAcento(
    `regexp_replace(${colunaSql}, '${PADRAO_DE_INVISIVEIS_SQL}', '', 'g')`
  )}, '${PADRAO_DO_CODIGO_SQL}', ' ', 'g'), '\\s+', ' ', 'g'))`;

export default normalizarMarcador;
