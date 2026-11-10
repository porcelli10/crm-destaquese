/**
 * A regra do 9º dígito, sozinha e sem depender de banco.
 *
 * Ela morava dentro de `FindContactByNumber`, que importa os models `Contact` e
 * `Ticket`. Quem só precisa da REGRA — o importador de histórico, e o teste
 * dela — carregava o Sequelize inteiro junto. Aqui a função fica isolada;
 * `FindContactByNumber` a reexporta, então nada de quem já a importava mudou.
 */

/**
 * Celulares do Brasil (55 + DDD) chegam ora COM o 9º dígito (13 dígitos), ora
 * SEM (12) — o WhatsApp omite o 9 no jid de vários DDDs (ex.: 92, 97). Geramos
 * as duas variantes para casar o contato existente independente do formato. Só
 * afeta números 55 do tamanho certo; números com os últimos 8 dígitos diferentes
 * geram variantes diferentes, então nunca funde pessoas distintas.
 */
export const brazilianNumberVariants = (n: string): string[] => {
  const ddd = n.slice(2, 4);
  const rest = n.slice(4);
  if (/^55\d{11}$/.test(n) && rest.startsWith("9")) {
    return [n, `55${ddd}${rest.slice(1)}`]; // com 9 → também sem 9
  }
  if (/^55\d{10}$/.test(n)) {
    return [n, `55${ddd}9${rest}`]; // sem 9 → também com 9
  }
  return [n];
};

/**
 * Tem cara de telefone brasileiro?
 *
 * Existe por causa do SMS disparado por automação. `Contact.number` nem sempre
 * é telefone: no Instagram Direct ele guarda o IGSID, um identificador de 17
 * dígitos — e a validação do `SendSmsService` só exige 10 dígitos, então um
 * IGSID PASSARIA e o provedor cobraria a tentativa de mandar SMS para um
 * número que não existe.
 *
 * Aceita com DDI (55 + DDD + 8 ou 9 dígitos) e sem. Não decide sobre o 9º
 * dígito — quem trata as duas grafias é `brazilianNumberVariants`, logo acima,
 * e uma segunda régua divergiria dela.
 */
export const ehTelefoneBrasileiro = (numero: string): boolean => {
  const limpo = String(numero || "").replace(/[^0-9]/g, "");
  // Com DDI: 55 + DDD + 8 ou 9 dígitos. Sem DDI: DDD + 8 ou 9.
  if (/^55[0-9]{10,11}$/.test(limpo)) return true;
  return /^[0-9]{10,11}$/.test(limpo);
};

/**
 * Carimba o DDI 55 num número com cara de brasileiro.
 *
 * Existe no BACKEND porque o número passou a chegar de uma página PÚBLICA (a
 * roleta premiada), e regra que mora só no navegador não é regra: basta a aba
 * estar com bundle antigo, ou alguém chamar a rota direto. O gêmeo em
 * `ContactModal.comDdiDoBrasil` continua valendo para quem digita no painel —
 * ali ele conserta o campo ANTES de enviar, que é o que faz o "55" aparecer
 * para quem cola um número por cima.
 *
 * Só acrescenta em número com CARA de brasileiro: 10 dígitos (fixo ou celular
 * antigo) ou 11 (celular com o 9). Mais curto é digitação pela metade; mais
 * longo já tem DDI de algum país. Carimbar 55 nos dois inventaria um telefone
 * que não existe.
 *
 * O 9º dígito NÃO é tocado aqui — quem trata as duas grafias é o
 * `brazilianNumberVariants` logo acima, e uma segunda régua divergiria dele.
 */
export const comDdiDoBrasil = (valor: string): string => {
  const digitos = String(valor || "").replace(/[^0-9]/g, "");
  if (!digitos) return "";
  if (digitos.startsWith("55")) return digitos;
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
};

/**
 * É um CELULAR brasileiro completo — DDD válido (11 a 99, sem zero) + 9 + 8
 * dígitos — com ou sem o 55 na frente?
 *
 * Mais rígido que `ehTelefoneBrasileiro`, de propósito: aquele aceita fixo e
 * celular sem o 9 porque cobre número que já EXISTE no banco. Este cobre o que
 * a PESSOA digita num formulário público (a roleta), e aí "11 9999 999" ou um
 * número inventado com cara de telefone passava e virava lead sem WhatsApp.
 * Celular de verdade hoje sempre tem o 9.
 */
export const ehCelularBrasileiroCompleto = (numero: string): boolean => {
  const limpo = String(numero || "").replace(/[^0-9]/g, "");
  const semDdi = limpo.startsWith("55") && limpo.length === 13
    ? limpo.slice(2)
    : limpo;
  return /^[1-9][1-9]9[0-9]{8}$/.test(semDdi);
};

/**
 * Tem cara de e-mail? Algo antes do @, um domínio e um TLD de 2+ letras.
 * Não confirma que a caixa existe — só barra "a@b", "teste" e espaço.
 */
export const ehEmailValido = (valor: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(valor || "").trim());

export default brazilianNumberVariants;

/**
 * Celular brasileiro gravado SEM o 9º dígito ganha o 9 (55 + DDD + 8 dígitos
 * começando por 6-9 → 55 + DDD + 9 + 8). Fixo (2-5) e o resto voltam como
 * vieram.
 *
 * Existe por causa do SMS: o WhatsApp entrega a muitos DDDs (92, 67, 91…) o
 * número sem o 9, e é assim que ele fica no contato — mas a operadora de SMS
 * exige o número de hoje. O Dizparos recusava esses envios com "The to must
 * be a valid phone number" (Empresa 1, 09/11/2026: 3 de 3 rejeitados, todos
 * com 12 dígitos; os entregues tinham 13).
 */
export const celularComNonoDigito = (numero: string): string => {
  const limpo = String(numero || "").replace(/[^0-9]/g, "");
  const m = /^55([1-9][1-9])([6-9][0-9]{7})$/.exec(limpo);
  return m ? `55${m[1]}9${m[2]}` : limpo;
};
