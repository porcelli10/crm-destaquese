import Mustache from "mustache";
import Contact from "../models/Contact";

export const greeting = (): string => {
  const greetings = ["Boa madrugada", "Bom dia", "Boa tarde", "Boa noite"];
  const h = new Date().getHours();
  // eslint-disable-next-line no-bitwise
  return greetings[(h / 6) >> 0];
};

export const firstName = (contact?: Contact): string => {
  if (contact && contact?.name) {
    const nameArr = contact?.name.split(' ');
    return nameArr[0];
  }
  return '';
};

/**
 * O que a mensagem sabe ALÉM do contato.
 *
 * Nasceu com a saudação ao aceitar (2026-09-25), que precisa do nome de QUEM
 * aceitou — e o nome do atendente não é propriedade do contato. Entra como
 * terceiro parâmetro opcional para não mexer na assinatura dos quinze
 * chamadores que só passam o contato.
 */
export interface VariaveisExtras {
  /** nome de quem está mandando; vira `{{atendente}}` */
  atendente?: string | null;
}

export default (
  body: string,
  contact: Contact,
  extras?: VariaveisExtras
): string => {
  let ms = "";

  const Hr = new Date();

  const dd: string = `0${Hr.getDate()}`.slice(-2);
  const mm: string = `0${Hr.getMonth() + 1}`.slice(-2);
  const yy: string = Hr.getFullYear().toString();
  const hh: number = Hr.getHours();
  const min: string = `0${Hr.getMinutes()}`.slice(-2);
  const ss: string = `0${Hr.getSeconds()}`.slice(-2);

  if (hh >= 6) {
    ms = "Bom dia";
  }
  if (hh > 11) {
    ms = "Boa tarde";
  }
  if (hh > 17) {
    ms = "Boa noite";
  }
  if (hh > 23 || hh < 6) {
    ms = "Boa madrugada";
  }

  const protocol = yy + mm + dd + String(hh) + min + ss;

  const hora = `${hh}:${min}:${ss}`;

  const atendente = (extras?.atendente ?? "").trim();

  const view = {
    firstName: firstName(contact),
    name: contact ? contact.name : "",
    gretting: greeting(),
    ms,
    protocol,
    hora,
    /*
     * Os dois existem porque as duas formas aparecem no que as lojas já
     * escreviam à mão: a RC Tech assina "Gabriel Santos" e a DicaCell assina
     * "Hellen". Ter só um obrigaria metade delas a digitar o nome dentro do
     * texto — que é exatamente o que faz a mesma saudação precisar de uma
     * cópia por atendente.
     *
     * Sem atendente informado os dois ficam VAZIOS, nunca com um rótulo
     * inventado: a frase perde o nome e continua fazendo sentido, enquanto um
     * "(atendente)" no meio dela lê como defeito.
     */
    atendente,
    primeiroNomeAtendente: atendente.split(" ")[0] || ""
  };
  return Mustache.render(body, view);
};