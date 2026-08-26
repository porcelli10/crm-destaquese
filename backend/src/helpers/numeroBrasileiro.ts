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

export default brazilianNumberVariants;
