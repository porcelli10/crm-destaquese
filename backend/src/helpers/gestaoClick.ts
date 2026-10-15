import { comDdiDoBrasil } from "./numeroBrasileiro";
import { ehDoTelefone, soDigitos } from "./osDoMapos";

/**
 * Regras puras da integração com o GestãoClick — o que não fala com rede.
 */

/**
 * O que mandar no filtro `telefone` da API, do mais provável ao menos.
 *
 * Medido na conta real da Rei do Celular (2026-10-15): o filtro compara os
 * DÍGITOS, então "(11)99521-9399", "(11) 99521-9399" e "11995219399" acham o
 * mesmo cliente — mas COM o 55 na frente não acha nada. Por isso vai DDD +
 * número, com e sem o 9º dígito (o cadastro pode estar de qualquer jeito).
 * Quem confirma que o achado é o lead é `ehDoCliente`.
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

  return [...new Set([com9 ? `${ddd}${com9}` : null, `${ddd}${sem9}`])].filter(
    Boolean
  ) as string[];
};

/**
 * O celular para gravar no cadastro novo, no formato que a própria loja usa
 * nos cadastros dela ("(11)99521-9399").
 */
export const celularParaCadastro = (telefone: unknown): string | null => {
  const g = grafiasDoTelefone(telefone)[0];
  if (!g) return null;
  const ddd = g.slice(0, 2);
  const local = g.slice(2);
  return `(${ddd})${local.slice(0, local.length - 4)}-${local.slice(-4)}`;
};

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
    // A conta real devolve `data_entrada`/`data_saida`; a documentação, `data`.
    aberturaEm: texto(os?.data_entrada) || texto(os?.data),
    prazoEm: texto(os?.previsao_entrega),
    conclusaoEm: texto(os?.data_saida),
    valorTotal: Number.isFinite(valor) ? valor : null
  };
};
