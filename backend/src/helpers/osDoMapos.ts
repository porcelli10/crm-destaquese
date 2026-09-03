import { brazilianNumberVariants, comDdiDoBrasil } from "./numeroBrasileiro";

/**
 * As regras puras da consulta de O.S. no InforOS.
 *
 * Ficam aqui, e nao dentro do servico, porque as duas que importam — de quem e
 * a O.S., e o que pode ser dito ao cliente — precisam ser exercitadas sem
 * banco e sem rede.
 */

/**
 * So os digitos de um telefone, venha ele como vier.
 *
 * Exportado porque a busca POR TELEFONE precisa saber, ANTES de gastar uma
 * chamada de ~3 s no servidor da loja, se ha telefone legivel para procurar.
 * Reusar a mesma limpeza que o `ehDoTelefone` usa e o que impede as duas de
 * discordarem justamente no numero mal formatado.
 *
 * Ele nasceu de um deslize: aqui estava `replace(/D/g, "")`, sem a barra, que
 * apaga a LETRA D e nao os nao-digitos. Nao dava sintoma porque o
 * `comDdiDoBrasil` logo em seguida limpa o resto de qualquer forma — mas lia
 * como intencao, e passaria a mentir no dia em que aquele helper mudasse.
 */
export const soDigitos = (valor: unknown): string =>
  String(valor ?? "").replace(/[^0-9]/g, "");

/** O numero da O.S. como o cliente digita: "OS 386", "#386", "386". */
export const numeroDaOs = (valor: unknown): number | null => {
  const digitos = String(valor ?? "").replace(/\D/g, "");

  if (!digitos) return null;

  const n = Number(digitos);

  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/**
 * Esta O.S. é de quem está perguntando?
 *
 * ## Por que isto existe, e por que é a regra mais importante do módulo
 *
 * O cliente informa o NÚMERO, e os números são sequenciais. Sem esta
 * conferência, qualquer pessoa digita "382" no WhatsApp da loja e o agente
 * devolve o aparelho, o defeito e o valor de um cliente que não é ela — e com
 * 386 O.S. em ordem, chutar é trivial.
 *
 * A comparação usa `brazilianNumberVariants` (a mesma régua do 9º dígito que o
 * `CreateOrUpdateContactService` usa) porque os dois lados gravam como
 * quiseram: o MapOS guarda `5532998231576`, e o contato no CRM pode estar sem
 * o nono dígito. Uma régua própria aqui divergiria daquela justamente nos
 * números em que as duas discordam.
 */
export const ehDoTelefone = (
  wppCliente: unknown,
  telefone: unknown
): boolean => {
  /*
   * O DDI entra ANTES de comparar, e isto apareceu em teste.
   *
   * O MapOS guarda o telefone como quem cadastrou digitou: veio
   * `5532998231576` numa O.S. e `(31) 99856-6102` no cadastro de usuário. Sem
   * normalizar, o mesmo cliente com e sem o `55` seria duas pessoas — e o dono
   * não reconheceria a própria O.S.
   */
  const doDono = comDdiDoBrasil(soDigitos(wppCliente));
  const dePergunta = comDdiDoBrasil(soDigitos(telefone));

  if (!doDono || !dePergunta) return false;

  const grafias = new Set([
    ...brazilianNumberVariants(doDono),
    doDono
  ]);

  return (
    brazilianNumberVariants(dePergunta).some(v => grafias.has(v)) ||
    grafias.has(dePergunta)
  );
};

/** O que o agente pode dizer ao cliente. */
export interface OsParaOAgente {
  numero: number;
  status: string;
  equipamento: string | null;
  aberturaEm: string | null;
  prazoEm: string | null;
  conclusaoEm: string | null;
  valorTotal: number | null;
}

/**
 * A resposta é montada por INCLUSÃO, campo a campo.
 *
 * Devolver o registro e apagar o que não deve sair é como o vazamento
 * acontece: alguém acrescenta uma coluna do lado deles meses depois e ela sai
 * pela rota do agente sem ninguém notar. Mesma decisão da O.S. pública e da
 * roleta.
 *
 * Ficam de fora, com motivo:
 *
 * - `anotacoes_reservadas` e `observacoes` — recado entre técnicos;
 * - `custo_terceirizado` e `custo_venda` — a margem da loja;
 * - `laudoTecnico` — decisão do Fabio em 2026-09-01: o cliente não precisa;
 * - `nomeCliente`, `wppCliente` e `documento` — quem pergunta já é o dono,
 *   confirmado antes; devolvê-los só criaria uma forma de confirmar dados de
 *   alguém a partir de um número de O.S.
 */
export const osParaOAgente = (registro: any): OsParaOAgente => ({
  numero: Number(registro.idOs),
  status: String(registro.status || "").trim(),
  equipamento: registro.descricaoProduto || null,
  aberturaEm: registro.dataInicial || null,
  prazoEm: registro.prazo || null,
  conclusaoEm: registro.conclusao || registro.dataFinal || null,
  valorTotal:
    registro.valorTotal === null || registro.valorTotal === undefined
      ? null
      : Number(registro.valorTotal)
});
