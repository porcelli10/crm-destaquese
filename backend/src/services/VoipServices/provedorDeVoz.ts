/**
 * O encaixe do provedor de telefonia — "ligar pelo CRM".
 *
 * ## Por que existe, e por que o catálogo está VAZIO
 *
 * A integração nasceu com a Directcall (2026-09-29) e, no mesmo dia, o Fabio
 * trocou para a **Digital Vox**. A Digital Vox não tem documentação pública
 * da API: o site anuncia API REST com webhooks, mas não há link para a
 * documentação nem área de desenvolvedor. Enquanto ela não chegar, não há o
 * que ligar — e escrever um cliente por palpite é pior do que não ter, porque
 * ele "funcionaria" contra um formato que ninguém confirmou.
 *
 * Tudo que não depende de provedor ficou: a conta da loja
 * (`VoipIntegrations`), a tabela de ligações (`Calls`), a régua de status
 * (`helpers/ligacaoPeloCrm`), o celular do atendente, o botão, os marcadores
 * da conversa e a contagem no relatório de vendedores. Plugar a Digital Vox é
 * escrever UM objeto que cumpra `ProvedorDeVoz` e registrá-lo em `PROVEDORES`.
 *
 * ## O que o provedor precisa saber fazer
 *
 * - **ligar**: tocar primeiro a ORIGEM (o celular do atendente) e, quando ela
 *   atender, o destino (o cliente) — o "clique para ligar". Devolve o id da
 *   ligação no provedor, que vira `Calls.externalId`.
 * - **testar**: provar a credencial SEM ligar para ninguém, e cadastrar no
 *   provedor o endereço que recebe o status (quando o cadastro for por API).
 * - **interpretarAviso**: traduzir o corpo do aviso de status para
 *   `AvisoDeLigacao`. É o único ponto que conhece o formato dele.
 * - **detalhe** (opcional): duração, custo e link da gravação, quando o aviso
 *   não os traz.
 */
import { FaseDoAviso } from "../../helpers/ligacaoPeloCrm";

export interface CredencialDeVoz {
  /** O identificador da conta/aplicação no provedor. */
  clientId: string;
  /** O segredo, já decifrado. */
  clientSecret: string;
}

export interface ResultadoDoTesteDeVoz {
  ok: boolean;
  erro?: string;
  aviso?: string;
  /** O código do callback cadastrado no provedor, quando houver. */
  callbackCode?: string | null;
}

export interface AvisoDeLigacao {
  /** O id da ligação no provedor — casa com `Calls.externalId`. */
  externalId?: string | null;
  /** Só dígitos; servem para achar a ligação quando o id não casa. */
  origem?: string | null;
  destino?: string | null;
  fase: FaseDoAviso;
  /** O status cru, para quem depura. */
  bruto?: string | null;
  durationSec?: number | null;
  recordingUrl?: string | null;
}

export interface DetalheDaLigacao {
  durationSec: number | null;
  cost: number | null;
  recordingUrl: string | null;
}

export interface ProvedorDeVoz {
  /** O nome gravado em `VoipIntegrations.provider` e usado na URL do aviso. */
  nome: string;
  /** Como a tela escreve. */
  rotulo: string;
  testar(
    cred: CredencialDeVoz,
    ctx: { urlDoAviso: string | null; callbackCode: string | null }
  ): Promise<ResultadoDoTesteDeVoz>;
  ligar(
    cred: CredencialDeVoz,
    params: { origem: string; destino: string; gravar: boolean }
  ): Promise<{ externalId: string }>;
  interpretarAviso(payload: any): AvisoDeLigacao | null;
  detalhe?(
    cred: CredencialDeVoz,
    ligacao: { externalId: string; createdAt: Date }
  ): Promise<DetalheDaLigacao | null>;
  /** Tirar o nosso endereço da conta ao desconectar (best-effort). */
  removerCallback?(cred: CredencialDeVoz, code: string): Promise<void>;
}

/**
 * O catálogo. **Vazio de propósito** — ver o topo do arquivo. A Digital Vox
 * entra aqui quando a documentação da API chegar.
 */
export const PROVEDORES: Record<string, ProvedorDeVoz> = {};

export const provedor = (nome?: string | null): ProvedorDeVoz | null =>
  (nome && PROVEDORES[nome]) || null;

/** Para a tela: quais provedores dá para conectar. */
export const provedoresDisponiveis = (): { nome: string; rotulo: string }[] =>
  Object.values(PROVEDORES).map(p => ({ nome: p.nome, rotulo: p.rotulo }));
