import { comDdiDoBrasil } from "./numeroBrasileiro";
import { ehDoTelefone, soDigitos } from "./osDoMapos";

/**
 * Regras puras da integração com o GestãoClick — o que não fala com rede.
 */

/**
 * As grafias em que o telefone do lead pode estar gravado lá.
 *
 * O GestãoClick guarda o telefone FORMATADO ("(96) 9 9194-9455"), como quem
 * cadastrou digitou, e o filtro `telefone` da API compara texto. Por isso a
 * busca tenta as formas comuns, com e sem o 9º dígito, da mais provável para a
 * menos. Quem decide se o cliente achado é mesmo o lead é `ehDoCliente`, que
 * compara só os dígitos.
 */
export const grafiasDoTelefone = (telefone: unknown): string[] => {
  const digitos = comDdiDoBrasil(soDigitos(telefone));
  if (!digitos.startsWith("55") || digitos.length < 12 || digitos.length > 13) {
    return [];
  }

  const ddd = digitos.slice(2, 4);
  const local = digitos.slice(4);

  const com9 =
    local.length === 9 ? local : /^[6-9]/.test(local) ? `9${local}` : null;
  const sem9 = local.length === 9 ? local.slice(1) : local;

  const grafias: string[] = [];
  if (com9) {
    grafias.push(`(${ddd}) 9 ${com9.slice(1, 5)}-${com9.slice(5)}`);
    grafias.push(`(${ddd}) ${com9.slice(0, 5)}-${com9.slice(5)}`);
  }
  grafias.push(`(${ddd}) ${sem9.slice(0, 4)}-${sem9.slice(4)}`);
  if (com9) grafias.push(`${ddd}${com9}`);

  return [...new Set(grafias)];
};

/** O celular para gravar no cadastro novo, no formato que o GestãoClick usa. */
export const celularParaCadastro = (telefone: unknown): string | null =>
  grafiasDoTelefone(telefone)[0] || null;

/** Este cliente do GestãoClick é o dono deste telefone? Só dígitos contam. */
export const ehDoCliente = (cliente: any, telefone: unknown): boolean => {
  if (!cliente) return false;
  const numeros: unknown[] = [cliente.celular, cliente.telefone];
  (cliente.contatos || []).forEach((c: any) => {
    numeros.push(c?.contato?.contato);
  });
  return numeros.some(
    n => soDigitos(n).length >= 10 && ehDoTelefone(n, telefone)
  );
};

export interface OsDoGestaoClickParaOAgente {
  numero: number;
  status: string;
  equipamento: string | null;
  problema: string | null;
  aberturaEm: string | null;
  prazoEm: string | null;
  conclusaoEm: string | null;
  valorTotal: number | null;
}

const texto = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return s || null;
};

/**
 * A O.S. do GestãoClick no contrato da `/api/os`, montada por INCLUSÃO.
 *
 * Ficam de fora, de propósito: `observacoes_interna` (recado da equipe),
 * `valor_custo` e os custos dos itens (a margem da loja), `laudo` e `solucao`
 * (a mesma decisão do InforOS: o cliente não precisa), pagamentos, nomes de
 * vendedor e técnico, e o nome do cliente — quem pergunta já é o dono.
 */
export const osParaOAgente = (os: any): OsDoGestaoClickParaOAgente => {
  const eq = (os?.equipamentos || [])[0]?.equipamento || {};
  const equipamento =
    [eq.equipamento, eq.marca, eq.modelo]
      .map(texto)
      .filter(Boolean)
      .join(" ") || null;
  const valor = Number(os?.valor_total);

  return {
    numero: Number(os?.codigo) || Number(os?.id) || 0,
    status: texto(os?.nome_situacao) || "—",
    equipamento,
    problema: texto(eq.defeitos),
    aberturaEm: texto(os?.data),
    prazoEm: texto(os?.previsao_entrega),
    conclusaoEm: null,
    valorTotal: Number.isFinite(valor) ? valor : null
  };
};
