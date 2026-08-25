import axios from "axios";
import { logger } from "../../utils/logger";

/**
 * Fala com o provedor de SMS. **Uma interface, provedor trocável.**
 *
 * Trocar de fornecedor de SMS é rotina — preço muda, entrega piora, contrato
 * acaba. Amarrar o CRM a um seria repetir o que a NotificaMe já representa no
 * canal Hub, onde o intermediário virou parte da arquitetura.
 *
 * As credenciais são da DESTAQUE-SE, não do cliente: no modelo de revenda a
 * conta do provedor é uma só, e as empresas compram crédito dentro do painel.
 * Por isso vêm de variável de ambiente, como as do Google e do Instagram, e
 * não de tabela por empresa.
 */

export interface EnvioSms {
  /** só dígitos, com DDI (55...) */
  numero: string;
  texto: string;
  /** remetente alfanumérico, quando o provedor aceitar */
  remetente?: string | null;
}

export interface RespostaSms {
  ok: boolean;
  /** id da mensagem no provedor, para conciliar depois */
  idExterno?: string;
  erro?: string;
}

export interface SaldoDoProvedor {
  ok: boolean;
  /**
   * O que o provedor devolve. **Nem sempre é dinheiro** — a Comtele responde
   * em CRÉDITOS —, então quem escreve na tela decide o rótulo a partir de
   * `unidade`. Inventar "R$" aqui faria a tela afirmar um valor em reais que
   * o provedor nunca disse.
   */
  saldo?: number;
  unidade?: "creditos" | "brl";
  erro?: string;
}

export interface ProvedorSms {
  nome: string;
  enviar(envio: EnvioSms): Promise<RespostaSms>;
  /**
   * Quanto o CLIENTE tem na conta dele.
   *
   * Existe porque no modelo BYOA o saldo não é mais nosso para contabilizar:
   * quem sabe é o provedor, e a tela mostra o número dele em vez de um que
   * mantivéssemos aqui — dois números para a mesma coisa divergiriam, e o
   * nosso envelheceria a cada envio feito fora do CRM.
   *
   * É também o que o botão "Testar" usa para validar a credencial: uma
   * consulta de saldo não gasta SMS nem manda nada para ninguém.
   */
  consultarSaldo(): Promise<SaldoDoProvedor>;
}

const TIMEOUT = 30000;

/**
 * Comtele — provedor brasileiro, API REST simples, autenticação por
 * `auth-key` no header.
 *
 * Escolhido para começar porque o caso é disparo em massa, só saída: a
 * integração cabe num arquivo e o preço por volume é competitivo no Brasil.
 * Precisando receber SMS um dia, um provedor com número de entrada
 * (Zenvia/Infobip) entra aqui como outra implementação desta mesma interface,
 * sem tocar em mais nada.
 */
class ComteleProvider implements ProvedorSms {
  nome = "comtele";

  private chave: string;

  constructor(chave: string) {
    this.chave = chave;
  }

  async enviar({ numero, texto, remetente }: EnvioSms): Promise<RespostaSms> {
    const url = "https://sms.comtele.com.br/api/v2/send";

    try {
      const { data } = await axios.post(
        url,
        {
          Sender: remetente || undefined,
          Receivers: [numero],
          Content: texto
        },
        {
          headers: {
            "auth-key": this.chave,
            "Content-Type": "application/json"
          },
          timeout: TIMEOUT
        }
      );

      // A Comtele responde 200 mesmo recusando o envio, com `Success: false`.
      // Tratar HTTP 200 como sucesso daria campanha "enviada" que nunca saiu,
      // e o cliente pagaria pelo segmento debitado.
      if (data?.Success === false) {
        return { ok: false, erro: data?.Message || "recusado pelo provedor" };
      }

      return { ok: true, idExterno: String(data?.Object || data?.Id || "") };
    } catch (err: any) {
      const detalhe =
        err?.response?.data?.Message ||
        err?.response?.data?.message ||
        err?.message ||
        String(err);

      return { ok: false, erro: detalhe };
    }
  }

  /**
   * A Comtele responde em CRÉDITOS, não em reais — daí `unidade`.
   *
   * O corpo varia entre versões da API (`Object` cru, ou um objeto com
   * `Credits`/`Balance`), então os três formatos são tentados. Devolver
   * `ok: true` com saldo indefinido seria pior do que uma falha explícita: a
   * tela mostraria "—" como se fosse zero.
   */
  async consultarSaldo(): Promise<SaldoDoProvedor> {
    const url = "https://sms.comtele.com.br/api/v2/credit";

    try {
      const { data } = await axios.get(url, {
        headers: { "auth-key": this.chave },
        timeout: TIMEOUT
      });

      if (data?.Success === false) {
        return { ok: false, erro: data?.Message || "credencial recusada" };
      }

      const bruto =
        typeof data?.Object === "number"
          ? data.Object
          : data?.Object?.Credits ??
            data?.Object?.Balance ??
            data?.Credits ??
            data?.Balance;

      const saldo = Number(bruto);

      if (!Number.isFinite(saldo)) {
        return {
          ok: false,
          erro: "a resposta do provedor não trouxe o saldo"
        };
      }

      return { ok: true, saldo, unidade: "creditos" };
    } catch (err: any) {
      const detalhe =
        err?.response?.data?.Message ||
        err?.response?.data?.message ||
        err?.message ||
        String(err);

      return { ok: false, erro: detalhe };
    }
  }
}

/**
 * Provedor de mentira, para desenvolvimento. Registra o que sairia e devolve
 * sucesso.
 *
 * Existe para o resto do motor (saldo, débito, opt-out, extrato) poder ser
 * testado de ponta a ponta antes de a conta no provedor existir — e sem
 * gastar SMS de verdade a cada teste.
 */
class ProvedorDeTeste implements ProvedorSms {
  nome = "simulado";

  async enviar({ numero, texto }: EnvioSms): Promise<RespostaSms> {
    logger.info(
      `[sms:simulado] enviaria para ${numero}: "${texto.slice(0, 60)}${
        texto.length > 60 ? "..." : ""
      }"`
    );
    return { ok: true, idExterno: `simulado-${Date.now()}` };
  }

  async consultarSaldo(): Promise<SaldoDoProvedor> {
    return { ok: true, saldo: 999, unidade: "creditos" };
  }
}

export const smsConfigurado = (): boolean =>
  Boolean(process.env.SMS_PROVIDER && process.env.SMS_API_KEY) ||
  process.env.SMS_PROVIDER === "simulado";

/**
 * Resolve o provedor a cada chamada, e não numa constante de módulo: assim
 * trocar a variável e reiniciar basta, sem depender da ordem de carga dos
 * módulos.
 */
/** Monta o provedor a partir de um nome e de uma chave, venha de onde vier. */
export const montarProvedor = (nome: string, chave: string): ProvedorSms => {
  const alvo = (nome || "").toLowerCase();

  if (alvo === "comtele") return new ComteleProvider(chave);

  if (alvo && alvo !== "simulado") {
    logger.warn(
      `[sms] provedor "${alvo}" não é conhecido — usando o simulado, nada será enviado de verdade.`
    );
  }

  return new ProvedorDeTeste();
};

export interface ProvedorDaEmpresa {
  provedor: ProvedorSms;
  /**
   * `true` quando a conta é do CLIENTE (BYOA).
   *
   * É esta bandeira que decide se o CRM mede consumo: com conta própria, quem
   * controla saldo é o provedor, e debitar segmentos aqui bloquearia envio que
   * o cliente já pagou.
   */
  contaDoCliente: boolean;
  senderName?: string | null;
}

/**
 * O provedor de uma empresa.
 *
 * **A conta do cliente vence.** Havendo integração ativa, é a credencial dele
 * que envia — e a partir daí o dinheiro não passa pela Destaque-se em momento
 * nenhum. Sem integração, cai nas credenciais da plataforma, preservando o
 * caminho de revenda que já existia.
 */
export const obterProvedorDaEmpresa = async (
  companyId: number
): Promise<ProvedorDaEmpresa> => {
  // Import tardio: `smsProvider` é carregado por helpers que não devem puxar
  // o Sequelize inteiro junto.
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  const SmsIntegration = require("../../models/SmsIntegration").default;

  const integracao = await SmsIntegration.findOne({
    where: { companyId, active: true }
  });

  if (integracao?.apiKey) {
    return {
      provedor: montarProvedor(integracao.provider, integracao.apiKey),
      contaDoCliente: true,
      senderName: integracao.senderName
    };
  }

  return { provedor: obterProvedor(), contaDoCliente: false };
};

export const obterProvedor = (): ProvedorSms => {
  const nome = (process.env.SMS_PROVIDER || "simulado").toLowerCase();

  if (nome === "comtele") {
    return new ComteleProvider(process.env.SMS_API_KEY || "");
  }

  if (nome !== "simulado") {
    logger.warn(
      `[sms] SMS_PROVIDER="${nome}" não é um provedor conhecido — usando o simulado, nada será enviado de verdade.`
    );
  }

  return new ProvedorDeTeste();
};
