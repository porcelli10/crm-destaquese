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
  /**
   * So os provedores que EXIGEM escolher uma rota de envio implementam. A
   * Comtele nova e um: `route` e obrigatorio no corpo e os valores sao da
   * CONTA, com precos diferentes — cravar um escolheria pelo cliente.
   */
  listarRotas?(): Promise<{ ok: boolean; rotas?: RotaDeEnvio[]; erro?: string }>;
  /**
   * O que o PROVEDOR diz ter enviado, com status de entrega.
   *
   * Existe porque no BYOA o CRM nao debita nada e portanto nao guarda linha de
   * envio — e foi exatamente isso que travou o diagnostico de 2026-08-25, com
   * o cliente jurando que a mensagem nao chegou. O relatorio do provedor
   * respondeu em um comando o que nenhum log nosso responderia: `Delivered`,
   * com confirmacao no aparelho.
   */
  listarEnviadas?(params: {
    desde: string;
    limite: number;
  }): Promise<{ ok: boolean; mensagens?: MensagemEnviada[]; erro?: string }>;
}

const TIMEOUT = 30000;

/*
 * A Comtele tem DUAS APIs, e a chave de uma não vale na outra.
 *
 * Descoberto em 2026-08-25, provando contra a conta real — a versão anterior
 * deste arquivo falava só com a antiga, e uma chave do painel novo levava
 * 401 em tudo:
 *
 * | | Antiga | Nova |
 * |---|---|---|
 * | painel | `sms.comtele.com.br` | `portal.comtele.com.br` |
 * | base | `sms.comtele.com.br/api/v2` | `api.comtele.com.br` |
 * | header | `auth-key` | `x-api-key` |
 * | envio | `POST /send` | `POST /messages/sms/send` |
 * | saldo | não achado | `GET /balance` |
 *
 * As duas chaves são GUID de 36 caracteres, então **não dá para distinguir
 * olhando**. Por isso `montarProvedor` tenta a NOVA e cai na antiga quando a
 * credencial é recusada — em vez de pedir ao cliente que saiba em qual painel
 * a conta dele foi criada.
 */

/** A API nova (painel `portal.comtele.com.br`). */
const BASE_NOVA = "https://api.comtele.com.br";

/** A API antiga, que ainda atende as contas do painel legado. */
const BASE_LEGADA = "https://sms.comtele.com.br/api/v2";

export interface MensagemEnviada {
  id: string;
  para: string;
  texto: string;
  /** `Delivered`, `Sent`, `Rejected`… — a palavra crua do provedor. */
  status: string;
  statusDetalhe: string;
  criadaEm: string | null;
  enviadaEm: string | null;
  rota: string | null;
  produto: string | null;
}

export interface RotaDeEnvio {
  id: number;
  nome: string;
  precoPorCredito: number | null;
  produto: string | null;
}

/**
 * A Comtele responde **200 com `hasError: true`**.
 *
 * Tratar o código HTTP como sucesso daria campanha "enviada" que nunca saiu —
 * o mesmo defeito que o `Success: false` da API antiga já obrigava a tratar, e
 * o mesmo que a Comtele ensinou no SMS e a Meta no canal oficial.
 */
const envelopeComErro = (data: any): string | null => {
  if (!data) return "resposta vazia do provedor";
  if (data.hasError) {
    const detalhe = Array.isArray(data.errors) ? data.errors.join("; ") : "";
    return data.message || detalhe || "recusado pelo provedor";
  }
  return null;
};

const detalheDoErro = (err: any): string =>
  err?.response?.data?.message ||
  (Array.isArray(err?.response?.data?.errors)
    ? err.response.data.errors.join("; ")
    : "") ||
  (typeof err?.response?.data === "string" ? err.response.data : "") ||
  err?.message ||
  String(err);

/**
 * Comtele — a API NOVA.
 *
 * ## A rota é escolha do cliente, e tem preço
 *
 * `route` é obrigatório no envio e os valores são **da conta**: na conta de
 * teste de 2026-08-25 eram `16 Marketing (R$ 0,10)` e `17 Premium (R$ 0,12)`.
 * O exemplo da documentação usa `17` — cravá-lo escolheria o **mais caro** pelo
 * cliente, e nem existiria numa conta com outro cadastro. Por isso ela é
 * listada por `GET /routes` e guardada em `SmsIntegrations.routeId`.
 *
 * ## Não há remetente alfanumérico
 *
 * O corpo do envio não tem campo de `Sender` — a API antiga tinha. O
 * `senderName` da integração continua existindo para o caminho legado e é
 * **ignorado** aqui; a tela avisa.
 */
class ComteleProvider implements ProvedorSms {
  nome = "comtele";

  private chave: string;

  private rota: number | null;

  constructor(chave: string, rota?: number | null) {
    this.chave = chave;
    this.rota = rota ?? null;
  }

  private get cabecalhos() {
    return {
      "x-api-key": this.chave,
      "Content-Type": "application/json"
    };
  }

  async enviar({ numero, texto }: EnvioSms): Promise<RespostaSms> {
    if (!this.rota) {
      return {
        ok: false,
        erro:
          "Escolha a rota de envio na configuração do SMS — a Comtele exige uma."
      };
    }

    try {
      const { data } = await axios.post(
        `${BASE_NOVA}/messages/sms/send`,
        {
          receivers: [String(numero)],
          contactGroups: [],
          message: texto,
          route: this.rota,
          /*
           * `tag` e `custom` são **obrigatórios** no contrato, e mandar string
           * VAZIA num campo obrigatório é o tipo de coisa que um provedor
           * aceita, cobra e não entrega — sem devolver erro. Não é diagnóstico
           * confirmado, é eliminação de suspeita: preencher os dois custa
           * nada e tira uma variável da mesa.
           */
          tag: "crm",
          custom: "crm",
          // `null` = enviar agora. O campo é obrigatório no contrato, mas
          // aceita nulo; uma data no passado faria a Comtele recusar.
          scheduleDate: null
        },
        { headers: this.cabecalhos, timeout: TIMEOUT }
      );

      const erro = envelopeComErro(data);
      if (erro) return { ok: false, erro };

      /*
       * A resposta INTEIRA vai para o log quando a Comtele aceita.
       *
       * "Aceitou" não é "entregou": em 2026-08-25 uma mensagem foi aceita,
       * COBRADA (o saldo caiu de 1,0 para 0,8) e não chegou ao aparelho — nas
       * duas rotas, Marketing e Premium. A API não tem endpoint de relatório
       * (16 caminhos sondados, todos 404), então o corpo desta resposta é a
       * única coisa que sobra para conciliar com o painel deles.
       */
      logger.info(
        `[sms:comtele] aceito para ${numero} na rota ${this.rota}: ${JSON.stringify(
          data
        ).slice(0, 400)}`
      );

      // O envio não devolve id de mensagem (`object` vem nulo), então não há
      // o que conciliar depois — diferente da API antiga.
      return { ok: true, idExterno: "" };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }

  /**
   * `GET /balance` → `{ hasError, object: { balance } }`.
   *
   * Provado contra a conta real em 2026-08-25. A unidade é **crédito**, não
   * real: a tela não escreve "R$" sobre um número que o provedor não deu.
   */
  async consultarSaldo(): Promise<SaldoDoProvedor> {
    try {
      const { data } = await axios.get(`${BASE_NOVA}/balance`, {
        headers: this.cabecalhos,
        timeout: TIMEOUT
      });

      const erro = envelopeComErro(data);
      if (erro) return { ok: false, erro };

      const saldo = Number(data?.object?.balance);

      if (!Number.isFinite(saldo)) {
        return { ok: false, erro: "a resposta do provedor não trouxe o saldo" };
      }

      return { ok: true, saldo, unidade: "creditos" };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }

  async listarRotas(): Promise<{
    ok: boolean;
    rotas?: RotaDeEnvio[];
    erro?: string;
  }> {
    try {
      const { data } = await axios.get(`${BASE_NOVA}/routes`, {
        headers: this.cabecalhos,
        timeout: TIMEOUT
      });

      const erro = envelopeComErro(data);
      if (erro) return { ok: false, erro };

      const rotas: RotaDeEnvio[] = (data?.object || []).map((r: any) => ({
        id: Number(r.id),
        nome: String(r.displayName ?? r.id),
        precoPorCredito: Number.isFinite(Number(r.farePrice))
          ? Number(r.farePrice)
          : null,
        produto: r.productName ?? null
      }));

      return { ok: true, rotas };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }

  /**
   * `GET /reports/messages/sent` — o que o provedor diz ter enviado, com o
   * status de entrega.
   *
   * Provado contra a conta real em 2026-08-25, e foi ele que encerrou o
   * diagnostico: as tres mensagens que "nao chegaram" estavam `Delivered`,
   * com confirmacao no aparelho. Nenhum log nosso responderia isso — a
   * confirmacao vem da operadora, e so o provedor a tem.
   *
   * `startDate` e `limit` sao **obrigatorios** no contrato.
   */
  async listarEnviadas({
    desde,
    limite
  }: {
    desde: string;
    limite: number;
  }): Promise<{ ok: boolean; mensagens?: MensagemEnviada[]; erro?: string }> {
    try {
      const { data } = await axios.get(`${BASE_NOVA}/reports/messages/sent`, {
        params: { startDate: desde, limit: String(limite) },
        headers: this.cabecalhos,
        timeout: TIMEOUT
      });

      const erro = envelopeComErro(data);
      if (erro) return { ok: false, erro };

      const mensagens: MensagemEnviada[] = (data?.object || []).map((m: any) => ({
        id: String(m.id ?? ""),
        para: String(m.receiver ?? ""),
        texto: String(m.content ?? ""),
        status: String(m.status ?? ""),
        statusDetalhe: String(m.statusDetails ?? ""),
        criadaEm: m.createdAt ?? null,
        enviadaEm: m.sentAt ?? null,
        rota: m.route ?? null,
        produto: m.product ?? null
      }));

      return { ok: true, mensagens };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }
}

/**
 * Comtele — a API ANTIGA (painel `sms.comtele.com.br`).
 *
 * Continua aqui porque conta criada no painel legado só funciona nela. Não é
 * escolhida na tela: `montarProvedor` cai nela quando a API nova recusa a
 * credencial.
 */
class ComteleLegadoProvider implements ProvedorSms {
  nome = "comtele";

  private chave: string;

  constructor(chave: string) {
    this.chave = chave;
  }

  async enviar({ numero, texto, remetente }: EnvioSms): Promise<RespostaSms> {
    try {
      const { data } = await axios.post(
        `${BASE_LEGADA}/send`,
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

      // A API antiga responde 200 mesmo recusando, com `Success: false`.
      if (data?.Success === false) {
        return { ok: false, erro: data?.Message || "recusado pelo provedor" };
      }

      return { ok: true, idExterno: String(data?.Object || data?.Id || "") };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }

  /**
   * A API antiga não tem endpoint de saldo conhecido: `/api/v2/credit` não
   * existe (404) e `/api/v2/credits` responde 401 mesmo com credencial válida
   * do painel novo. Sondado em 2026-08-25.
   *
   * Devolver uma falha explícita é melhor do que um zero inventado, que a tela
   * mostraria como "sem créditos".
   */
  async consultarSaldo(): Promise<SaldoDoProvedor> {
    return {
      ok: false,
      erro:
        "A conta é do painel antigo da Comtele, que não expõe consulta de saldo."
    };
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
const BASE_DIZPAROS = "https://api.dizparos.com/v1";

/**
 * Dizparos — API unificada (SMS, WhatsApp, e-mail, voz).
 *
 * ## A documentação PÚBLICA está errada; esta classe segue a do painel
 *
 * O site anuncia `https://api.dizparos.dev/v1` e `POST /v1/sms/send`. Medido
 * da VPS em 2026-08-31: **`api.dizparos.dev` não tem DNS**, e em
 * `api.dizparos.com` todo caminho `/v1/sms/*` responde 404. O que existe é
 * `POST /v1/messaging/send`, com o canal DENTRO do corpo (`channel: "sms"`) —
 * é a mesma API para SMS, WhatsApp e e-mail.
 *
 * É a armadilha que a Comtele já cobrou aqui uma vez: escrever contra
 * documentação em vez da API real errou host, cabeçalho e caminho ao mesmo
 * tempo. Os caminhos abaixo vieram da documentação do PAINEL, e o formato foi
 * conferido contra o bundle do app.
 *
 * ## O preço da doc não é o do site
 *
 * O site anuncia R$ 0,058/SMS; o exemplo de resposta da doc devolve
 * `total_cost: "0,07"` para uma mensagem (e "0,21" para três). Os dois números
 * são deles. Contra a Comtele (R$ 0,10 na rota 16, R$ 0,12 na 17) ganha nos
 * dois casos — mas quem for citar economia use 0,07, que é o que a API diz que
 * cobrou.
 *
 * ## 200 NÃO quer dizer enviado
 *
 * A resposta traz um array `errors`. É a mesma mentira de formato que a
 * Comtele (`hasError`), a Meta (`error` no corpo) e o Google Ads
 * (`partialFailureError`) já obrigaram a tratar: HTTP 200 com recusa dentro.
 * Tratar o código HTTP como sucesso daria mensagem "enviada" que nunca saiu.
 */
class DizparosProvider implements ProvedorSms {
  nome = "dizparos";

  private chave: string;

  constructor(chave: string) {
    this.chave = chave;
  }

  private get cabecalhos() {
    return {
      Authorization: `Bearer ${this.chave}`,
      "Content-Type": "application/json"
    };
  }

  /**
   * `POST /v1/messaging/send` com **exatamente um** item em `details`.
   *
   * A doc é explícita: o envio unitário aceita 1, e o massivo
   * (`/messaging/bulk-send`) exige no MÍNIMO 10. Entre 2 e 9 destinatários não
   * há endpoint — quem precisar disso chama este aqui em laço. Não é limitação
   * nossa, e é bom saber antes de desenhar campanha em cima disso.
   */
  async enviar({ numero, texto }: EnvioSms): Promise<RespostaSms> {
    try {
      const { data } = await axios.post(
        `${BASE_DIZPAROS}/messaging/send`,
        {
          channel: "sms",
          details: [{ to: String(numero), message: texto }]
        },
        { headers: this.cabecalhos, timeout: TIMEOUT }
      );

      /*
       * O `errors` vem no corpo de um 200. Recusa por lista negra, ANATEL,
       * "não perturbe" ou telefone duplicado chega por aqui — e são
       * exatamente os casos em que a mensagem NÃO sai.
       */
      const erros = Array.isArray(data?.errors) ? data.errors : [];
      if (erros.length) {
        return {
          ok: false,
          erro: erros
            .map((e: any) =>
              typeof e === "string" ? e : e?.message || JSON.stringify(e)
            )
            .join("; ")
        };
      }

      /*
       * O `reference` da mensagem é o que amarra o envio ao webhook de status
       * (`data.reference` no callback). Sem guardá-lo não há como saber depois
       * se aquela mensagem foi entregue — e foi exatamente esse buraco que
       * travou o diagnóstico de 2026-08-25 na Comtele.
       */
      const referencia = data?.messages?.[0]?.reference;

      logger.info(
        `[sms:dizparos] aceito para ${numero} — custo ${data?.total_cost ??
          "?"}, ref ${referencia ?? "?"}`
      );

      return { ok: true, idExterno: referencia ? String(referencia) : "" };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }

  /**
   * `GET /v1/access/me` → `{ company: { balance: "0,00" } }`.
   *
   * A doc da API não tem endpoint de saldo; este veio do painel, e foi
   * conferido contra a conta real em 2026-08-31 (devolveu a empresa
   * "Destaque-se" e `balance: "0,00"`).
   *
   * **A unidade é REAL, não crédito** — ao contrário da Comtele. O campo
   * `unidade` existe justamente para a tela não escrever "R$" sobre um número
   * que o provedor não deu, e aqui ela pode.
   *
   * O valor vem como STRING com vírgula ("0,00"). `Number("0,00")` é `NaN`, e
   * um NaN aqui viraria "sem saldo" numa conta cheia.
   */
  async consultarSaldo(): Promise<SaldoDoProvedor> {
    try {
      const { data } = await axios.get(`${BASE_DIZPAROS}/access/me`, {
        headers: this.cabecalhos,
        timeout: TIMEOUT
      });

      const bruto = data?.company?.balance;

      /*
       * A ausência é conferida ANTES de converter, e não pelo `Number.isFinite`
       * depois: **`Number("")` é 0, não NaN**. Sem esta guarda, uma resposta
       * sem o campo viraria "R$ 0,00" — uma AFIRMAÇÃO de que a conta está
       * vazia, quando o que houve foi não termos lido o saldo. E saldo zero
       * bloqueia envio. Um teste pegou isto antes de subir.
       */
      if (bruto === undefined || bruto === null || String(bruto).trim() === "") {
        return { ok: false, erro: "a resposta do provedor não trouxe o saldo" };
      }

      const saldo = Number(
        String(bruto)
          .replace(/\./g, "")
          .replace(",", ".")
      );

      if (!Number.isFinite(saldo)) {
        return { ok: false, erro: "a resposta do provedor não trouxe o saldo" };
      }

      return { ok: true, saldo, unidade: "brl" };
    } catch (err: any) {
      return { ok: false, erro: detalheDoErro(err) };
    }
  }

  /*
   * `listarEnviadas` NÃO é implementado, e não é esquecimento.
   *
   * O Dizparos entrega status por WEBHOOK (`type` 2000 tentando, 2001
   * enviado, 2002 entregue, 2003 não entregue, 2004 rejeitado no broker),
   * não por consulta. Não há endpoint para perguntar "o que saiu ontem?".
   *
   * Confirmado por outro caminho em 2026-08-31: `GET /v1/messaging/logs`
   * responde "No token provided" mesmo com uma chave BOA — ela é rota
   * interna do painel, não da API pública.
   *
   * **O método ausente é a decisão, não a lacuna.** Desde 2026-09-02 os
   * eventos são recebidos e guardados (`SmsMessages`), e é a AUSÊNCIA deste
   * método que faz o `enviadasRecentes` ler da nossa tabela em vez de
   * perguntar ao provedor. Implementá-lo aqui faria a aba Entregas voltar a
   * consultar um endpoint que não existe.
   */
}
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
/**
 * A Comtele com queda automática para a API antiga.
 *
 * As chaves das duas APIs são GUID de 36 caracteres — **não dá para
 * distinguir olhando**, e perguntar ao cliente em qual painel a conta dele foi
 * criada é perguntar algo que ele não sabe. Então tenta-se a NOVA e, só se a
 * credencial for recusada, a antiga; a decisão fica guardada na instância para
 * não pagar duas viagens em toda mensagem de uma campanha.
 *
 * Só a recusa de CREDENCIAL cai para trás. Erro de saldo, de número ou de
 * rota é resposta legítima da API nova e não deve ser reinterpretada por
 * outra.
 */
class ComteleAuto implements ProvedorSms {
  nome = "comtele";

  private novo: ComteleProvider;

  private legado: ComteleLegadoProvider;

  private usarLegado: boolean | null = null;

  constructor(chave: string, rota?: number | null) {
    this.novo = new ComteleProvider(chave, rota);
    this.legado = new ComteleLegadoProvider(chave);
  }

  private static credencialRecusada(erro?: string): boolean {
    return /chave de acesso informada|não pode efetuar uma requisição|unauthorized/i.test(
      erro || ""
    );
  }

  async enviar(envio: EnvioSms): Promise<RespostaSms> {
    if (this.usarLegado === true) return this.legado.enviar(envio);

    const r = await this.novo.enviar(envio);

    if (r.ok || !ComteleAuto.credencialRecusada(r.erro)) {
      if (r.ok) this.usarLegado = false;
      return r;
    }

    const alternativa = await this.legado.enviar(envio);
    if (alternativa.ok) this.usarLegado = true;
    return alternativa;
  }

  async consultarSaldo(): Promise<SaldoDoProvedor> {
    if (this.usarLegado === true) return this.legado.consultarSaldo();

    const r = await this.novo.consultarSaldo();

    if (r.ok) {
      this.usarLegado = false;
      return r;
    }

    if (!ComteleAuto.credencialRecusada(r.erro)) return r;

    this.usarLegado = true;
    return this.legado.consultarSaldo();
  }

  async listarRotas() {
    // Rota só existe na API nova; na antiga o conceito não está no envio.
    return this.novo.listarRotas();
  }

  async listarEnviadas(params: { desde: string; limite: number }) {
    // O relatorio so existe na API nova.
    return this.novo.listarEnviadas(params);
  }
}

export const montarProvedor = (
  nome: string,
  chave: string,
  rota?: number | null
): ProvedorSms => {
  const alvo = (nome || "").toLowerCase();

  if (alvo === "comtele") return new ComteleAuto(chave, rota);

  if (alvo === "dizparos") return new DizparosProvider(chave);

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
/**
 * Esta empresa consegue mandar SMS de verdade?
 *
 * A pergunta parece boba e não é: a resposta tem TRÊS partes e elas moravam
 * espalhadas — a conta própria (BYOA), o interruptor da revenda e o provedor
 * configurado no servidor. A tela de campanha combinava as duas últimas e
 * ignorava a primeira, então **uma empresa com conta própria e funcionando
 * via o canal SMS como "não contratado"**, desabilitado, sem explicação.
 * Medido em 2026-09-01: era o caso da empresa 10, com Comtele ativa.
 *
 * ## O simulado NÃO conta como poder enviar
 *
 * `smsConfigurado()` responde `true` para `SMS_PROVIDER=simulado` de
 * propósito — é assim que o resto do motor (saldo, débito, extrato) pode ser
 * exercitado sem provedor. Só que ele **não manda nada**: registra no log e
 * devolve sucesso. Uma campanha montada em cima dele marcaria os contatos
 * como entregues e nenhum telefone tocaria — a falha mais cara possível aqui,
 * porque parece que deu certo.
 *
 * E `simulado` é o valor que está no ar em produção hoje.
 *
 * O nome do provedor é a régua, e não a variável de ambiente: uma conta de
 * cliente com `provider` desconhecido também cai no simulado (ver
 * `montarProvedor`), e essa empresa tem de aparecer como incapaz de enviar
 * pelo mesmo motivo.
 */
export type PodeEnviarSms = {
  podeEnviar: boolean;
  contaDoCliente: boolean;
  /** o provedor que de fato atenderia esta empresa */
  provedor: string;
  /** por que não dá, para a tela dizer o que fazer em vez de "não contratado" */
  motivo?: "sem_conta" | "provedor_de_teste";
};

export const podeEnviarSms = async (
  companyId: number
): Promise<PodeEnviarSms> => {
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  const SmsBalance = require("../../models/SmsBalance").default;

  const { provedor, contaDoCliente } = await obterProvedorDaEmpresa(companyId);
  const enviaDeVerdade = provedor.nome !== "simulado";

  if (contaDoCliente) {
    return {
      podeEnviar: enviaDeVerdade,
      contaDoCliente: true,
      provedor: provedor.nome,
      motivo: enviaDeVerdade ? undefined : "provedor_de_teste"
    };
  }

  /*
   * Sem conta própria sobra a revenda — que continua existindo no código e
   * **não tem mais como ser abastecida** desde 2026-08-25. O interruptor
   * ainda manda: com ele desligado, esta empresa não envia por caminho nenhum.
   */
  const saldo = await SmsBalance.findOne({ where: { companyId } });

  if (!saldo?.enabled) {
    return {
      podeEnviar: false,
      contaDoCliente: false,
      provedor: provedor.nome,
      motivo: "sem_conta"
    };
  }

  return {
    podeEnviar: enviaDeVerdade,
    contaDoCliente: false,
    provedor: provedor.nome,
    motivo: enviaDeVerdade ? undefined : "provedor_de_teste"
  };
};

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
      provedor: montarProvedor(
        integracao.provider,
        integracao.apiKey,
        integracao.routeId
      ),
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
