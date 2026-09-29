/**
 * O encaixe do provedor de telefonia — "ligar pelo CRM".
 *
 * A integração nasceu com a Directcall (2026-09-29) e, no mesmo dia, o Fabio
 * trocou para a **Digital Vox** (NextBilling por baixo). Tudo que não depende
 * de provedor — conta da loja, tabela de ligações, régua de status, aparelho
 * do atendente, botão, marcadores e relatório — fica fora daqui; o provedor
 * é UM objeto que cumpre `ProvedorDeVoz`, registrado em `PROVEDORES`.
 *
 * ## Dois jeitos de saber como a ligação terminou
 *
 * - **Aviso (webhook)**: o provedor chama `/public/voip/:provider/:token`, e
 *   `interpretarAviso` traduz o corpo. Era o modelo da Directcall.
 * - **Consulta (polling)**: o provedor não avisa nada; o job de minuto em
 *   minuto pergunta `resultado`. É o modelo da Digital Vox — o click2call
 *   responde só "OK", sem id, e não há webhook. A ligação é achada no
 *   relatório (CDR) pelo destino e pelo horário.
 *
 * Um provedor implementa um dos dois (ou os dois).
 */
import { Readable } from "stream";

import { FaseDoAviso } from "../../helpers/ligacaoPeloCrm";
// O provedor importa só os TIPOS daqui, que somem na compilação — não há ciclo
// em tempo de execução.
import digitalVox from "./digitalVox";

export interface CredencialDeVoz {
  /** O identificador/token da conta no provedor. */
  clientId: string;
  /** O segredo/chave, já decifrado. */
  clientSecret: string;
  /** A linha que paga (Digital Vox: `device_id`). */
  deviceId?: string | null;
  /** O servidor da API, quando o provedor tem mais de um. */
  serverUrl?: string | null;
}

export interface ResultadoDoTesteDeVoz {
  ok: boolean;
  erro?: string;
  aviso?: string;
  /** O código do callback cadastrado no provedor, quando houver. */
  callbackCode?: string | null;
}

export interface AvisoDeLigacao {
  externalId?: string | null;
  origem?: string | null;
  destino?: string | null;
  fase: FaseDoAviso;
  bruto?: string | null;
  durationSec?: number | null;
  recordingUrl?: string | null;
}

export interface LigacaoParaConsulta {
  origin: string;
  destination: string;
  createdAt: Date;
  externalId?: string | null;
  /**
   * Registros do provedor já ligados a OUTRAS ligações — um registro é de um
   * clique só. Sem isto, quatro cliques para o mesmo número em dois minutos
   * ficavam os quatro com a única ligação que saiu (2026-09-29).
   */
  ocupados?: Set<string>;
}

/** O que a consulta ao provedor diz sobre uma ligação que já terminou. */
export interface ResultadoNoProvedor {
  atendida: boolean;
  durationSec: number | null;
  cost: number | null;
  /** A chave do registro no provedor, guardada em `Calls.externalId`. */
  registro?: string | null;
}

export interface ProvedorDeVoz {
  nome: string;
  rotulo: string;
  /** Prova a credencial SEM ligar para ninguém. */
  testar(
    cred: CredencialDeVoz,
    ctx: { urlDoAviso: string | null; callbackCode: string | null }
  ): Promise<ResultadoDoTesteDeVoz>;
  /**
   * Toca primeiro a ORIGEM (ramal ou celular do atendente) e, quando ela
   * atender, o destino (o cliente). Lança com a mensagem do provedor.
   */
  ligar(
    cred: CredencialDeVoz,
    params: { origem: string; destino: string; gravar: boolean }
  ): Promise<{ externalId: string | null }>;
  /** Modelo aviso: traduz o corpo do webhook. */
  interpretarAviso?(payload: any): AvisoDeLigacao | null;
  /** Modelo consulta: `null` = ainda não está no relatório do provedor. */
  resultado?(
    cred: CredencialDeVoz,
    ligacao: LigacaoParaConsulta
  ): Promise<ResultadoNoProvedor | null>;
  /**
   * A referência da gravação da ligação, ou `null` se (ainda) não há. Com
   * `durationSec` quando o provedor só informa a duração COBRADA no relatório
   * e a real sai da gravação (Digital Vox).
   */
  acharGravacao?(
    cred: CredencialDeVoz,
    ligacao: LigacaoParaConsulta
  ): Promise<{ ref: string; durationSec?: number | null } | null>;
  /**
   * Baixa a gravação para repassar ao navegador, sem gravar no disco — o
   * áudio só abre com a chave da API, então não há link público.
   */
  baixarGravacao?(
    cred: CredencialDeVoz,
    ref: string
  ): Promise<{ stream: Readable; contentType: string }>;
  removerCallback?(cred: CredencialDeVoz, code: string): Promise<void>;
}

export const PROVEDORES: Record<string, ProvedorDeVoz> = {
  [digitalVox.nome]: digitalVox
};

export const provedor = (nome?: string | null): ProvedorDeVoz | null =>
  (nome && PROVEDORES[nome]) || null;

export const provedoresDisponiveis = (): { nome: string; rotulo: string }[] =>
  Object.values(PROVEDORES).map(p => ({ nome: p.nome, rotulo: p.rotulo }));
