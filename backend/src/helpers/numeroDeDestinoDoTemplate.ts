/*
 * A régua do número de destino de um template.
 *
 * Ela nasceu DENTRO do `OfficialTemplateController` e saiu no mesmo dia, pelo
 * motivo que já derrubou a suíte da cobrança: aquele arquivo importa a cadeia
 * de envio, que puxa `libs/socket`, que puxa `config/auth` — e `config/auth`
 * LANÇA quando falta `JWT_SECRET`. Certo no boot, e errado como efeito de
 * import: testar a régua exigiria mockar meio sistema. Mesma extração que o
 * `numeroBrasileiro` e o `etiquetaDeSuporte` já sofreram.
 */
import AppError from "../errors/AppError";
import { comDdiDoBrasil } from "./numeroBrasileiro";
/*
 * O número de destino de um template vem DIGITADO — por um atendente no painel
 * (`sendTo`) ou por quem integra pela API externa (`sendExternal`). Até
 * 2026-08-31 os dois o usavam CRU, só sem os não-dígitos, e quem informasse o
 * número local sem DDD ("994013297") criava um CONTATO com esse número e um
 * atendimento novo junto.
 *
 * O defeito era invisível porque **a Meta entrega assim mesmo**: medido no caso
 * real, o template saiu para "994013297" e o wamid voltou com 559294013297,
 * ack 3 — o cliente recebeu. A resposta dele, essa, chega pelo webhook com o
 * número COMPLETO, que não é variante do 9º dígito do número curto, e cai no
 * contato de verdade, em OUTRO atendimento. A conversa rachava em duas: o
 * template de um lado, a resposta do cliente do outro.
 *
 * Medido na IBTECH em 2026-08-31: 142 contatos assim, 124 duplicando um contato
 * real e **120 com a conversa partida** — todos entre 18/08 e 31/08, desde que
 * o botão Template subiu para a lista de atendimentos. Num deles a loja mandou
 * o mesmo template TRÊS vezes achando que o cliente não respondia, enquanto ele
 * escrevia 27 mensagens no outro atendimento.
 *
 * Uma implementação para os DOIS caminhos, de propósito: com uma régua em cada,
 * elas divergiriam justamente nos números em que discordam, e o sintoma seria
 * "pelo painel funciona e pela API duplica".
 *
 * `comDdiDoBrasil` é o mesmo helper da roleta e do ContactModal. Ele carimba o
 * 55 em 10 ou 11 dígitos; quem faz o resto é o `CreateOrUpdateContactService`,
 * que procura por todas as grafias do 9º dígito antes de criar contato novo.
 */
export const numeroDeDestino = (valor: unknown): string => {
  const numero = comDdiDoBrasil(String(valor ?? ""));

  /*
   * Menos de 12 dígitos é digitação pela metade: falta o DDD, e não há como
   * inferi-lo. Recusar aqui, com o motivo na tela, é melhor do que criar o
   * contato-fantasma — o atendente corrige em cinco segundos, enquanto o
   * template disparado para o número incompleto CHEGA ao cliente e não tem
   * desfazer. Adivinhar o DDD da loja seria pior: acerta na maioria e manda o
   * orçamento de um cliente para um estranho no dia em que erra.
   */
  if (numero.length < 12) {
    throw new AppError(
      "Informe o número completo, com DDD (ex.: 92 99401-3297).",
      400
    );
  }

  return numero;
};
export default numeroDeDestino;
