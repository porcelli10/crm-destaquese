/**
 * A regra do DDI, sozinha e sem depender de componente nenhum.
 *
 * Ela morava dentro do `ContactModal`, que importa Formik, Yup, uma dúzia de
 * componentes do MUI e o `api`. Quem só precisa da REGRA — a página PÚBLICA da
 * roleta premiada, que é aberta no celular do cliente da loja — carregaria o
 * modal inteiro junto. Aqui a função fica isolada; o `ContactModal` a
 * reexporta, então nada de quem já a importava de lá mudou.
 *
 * É a mesma extração que o `numeroBrasileiro` do backend sofreu ao sair do
 * `FindContactByNumber`, e pelo mesmo motivo.
 */

export const DDI_BRASIL = "55";

/**
 * Carimba o DDI 55 num número com cara de brasileiro.
 *
 * O campo nasce com o "55" preenchido, mas isso sozinho não basta — quem COLA
 * um número por cima apaga o prefixo sem perceber, e é justamente o caso mais
 * comum (o número vem de outro lugar pela área de transferência). Contato
 * gravado sem o DDI não recebe mensagem, e o defeito só aparece no primeiro
 * envio, longe de quem cadastrou.
 *
 * **Só acrescenta o 55 em número com CARA de brasileiro** — 10 dígitos (fixo
 * ou celular antigo) ou 11 (celular com o 9). Número mais curto é digitação
 * pela metade e mais longo já tem DDI de algum país; carimbar 55 nos dois
 * inventaria um telefone que não existe.
 *
 * O 9º dígito NÃO é mexido aqui: quem trata as duas grafias é o
 * `helpers/numeroBrasileiro` do backend, e uma segunda régua divergiria dele.
 *
 * **Isto é conveniência de digitação, não a garantia.** Quem manda na
 * normalização é o servidor, que tem o gêmeo desta função: regra que mora só
 * no navegador não é regra — basta a aba estar com bundle antigo, ou a rota
 * ser chamada direto.
 */
export const comDdiDoBrasil = (valor) => {
  const digitos = String(valor || "").replace(/[^0-9]/g, "");
  if (!digitos) return "";
  if (digitos.startsWith(DDI_BRASIL)) return digitos;
  if (digitos.length === 10 || digitos.length === 11) return DDI_BRASIL + digitos;
  return digitos;
};

/**
 * Celular brasileiro completo: DDD (sem zero) + 9 + 8 dígitos, com ou sem 55.
 * Espelho de `ehCelularBrasileiroCompleto` do backend — quem manda é o
 * servidor; aqui só serve para o botão "Girar" não acender com número pela
 * metade.
 */
export const ehCelularBrasileiroCompleto = (numero) => {
  const limpo = String(numero || "").replace(/[^0-9]/g, "");
  const semDdi =
    limpo.startsWith(DDI_BRASIL) && limpo.length === 13 ? limpo.slice(2) : limpo;
  return /^[1-9][1-9]9[0-9]{8}$/.test(semDdi);
};

/** Tem cara de e-mail (algo@dominio.tld)? Espelho do backend. */
export const ehEmailValido = (valor) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(valor || "").trim());
