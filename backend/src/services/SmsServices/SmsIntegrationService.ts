import AppError from "../../errors/AppError";
import SmsIntegration from "../../models/SmsIntegration";
import crypto from "crypto";

import { Op } from "sequelize";

import SmsMessage from "../../models/SmsMessage";
import { montarProvedor, SaldoDoProvedor } from "./smsProvider";
import {
  resultadoDoStatus,
  resultadoDoStatusCru,
  rotuloDoStatus
} from "../../helpers/statusDeSms";
import { logger } from "../../utils/logger";

/**
 * A conta de SMS do próprio cliente, conectada ao CRM.
 *
 * A **`apiKey` nunca sai daqui**: quem monta a resposta usa `paraTela`, que
 * expõe só `hasKey`. É a mesma regra do token do Minha Loja Conectada e do
 * refresh token do Google — segredo que dispara custo em nome do cliente não
 * volta por API, nem para admin.
 */

/** Provedores que o CRM sabe falar. A tela desenha o seletor a partir daqui. */
export const PROVEDORES = [
  {
    key: "comtele",
    label: "Comtele",
    /** Onde o cliente CRIA a conta. Página comercial, de propósito. */
    site: "https://comtele.com.br/",
    /**
     * Onde o cliente acha a chave. Sem isto, ele abre um chamado.
     *
     * O caminho é o do painel NOVO (`portal.comtele.com.br`), que é o que
     * emite a chave `x-api-key` — a única que a API nova aceita.
     */
    ondeAchar:
      "No painel da Comtele, em Configurações › Chaves de API, copie a chave.",
    /**
     * Para onde o botão "Adicionar créditos" leva.
     *
     * **É o PAINEL, não o site comercial.** Apontava para
     * `comtele.com.br` até 2026-08-25: quem clicasse em "Adicionar créditos"
     * caía numa página de vendas em vez da própria conta, e teria de achar o
     * login sozinho.
     *
     * Não há como recarregar por API: sondados 18 caminhos de pagamento em
     * `api.comtele.com.br`, todos 404, e a documentação não tem módulo
     * financeiro. A recarga acontece no ambiente deles — e é por isso que o
     * botão LEVA em vez de cobrar.
     */
    recarga: "https://portal.comtele.com.br/",
    /*
     * A Comtele não devolve status por webhook: ela tem RELATÓRIO
     * (`GET /reports/messages/sent`), e é de lá que a aba Entregas dela sai.
     * A bandeira existe para a tela não oferecer um endereço de callback que
     * o provedor nunca vai chamar.
     */
    statusPorWebhook: false
  },
  {
    key: "dizparos",
    label: "Dizparos",
    site: "https://dizparos.com/",
    /**
     * A chave sai da pagina CHAVES do painel.
     *
     * Uma ressalva para quem for depurar credencial aqui, porque ela ja me
     * enganou: `GET /v1/messaging/channels` e `/v1/messaging/logs` respondem
     * "No token provided" MESMO com uma chave boa. Elas nao sao da API
     * publica — sao rotas internas do painel (o bundle dele as chama com
     * `useInternalApi: true`) e usam outra autenticacao.
     *
     * Nao conclua dai que a chave e invalida. O teste honesto e o proprio
     * envio: `POST /v1/messaging/send` com `details` vazio devolve **422
     * "The details field is required."** quando a chave presta, porque o 422
     * e validacao e a autenticacao ja passou — e nao envia nada.
     */
    ondeAchar:
      "No painel do Dizparos, em Chaves (app.dizparos.com/app/keys), gere uma chave e copie.",
    recarga: "https://app.dizparos.com/app/finance",
    /*
     * O Dizparos **só** entrega status por webhook — não há endpoint para
     * perguntar o que saiu (a `/v1/messaging/logs` é rota interna do painel
     * e recusa a chave pública). Enquanto o cliente não colar o endereço no
     * painel dele, a aba Entregas mostra os envios sem status nenhum.
     */
    statusPorWebhook: true,
    ondeConfigurarWebhook:
      "No painel do Dizparos, em Webhooks, cole este endereço nos callbacks de status."
  }
];

export const acharProvedor = (key: string) =>
  PROVEDORES.find(p => p.key === key);

/**
 * O endereço que o cliente cola no painel do provedor.
 *
 * O nome do provedor entra no CAMINHO (`/public/sms/dizparos/<token>`), e não
 * só no token: o formato do corpo é dele, e um endereço genérico obrigaria a
 * adivinhar de quem é o payload pelo formato. Provedor novo com
 * `statusPorWebhook` precisa, junto, de uma rota com o nome dele.
 *
 * Sem `BACKEND_URL` devolve NULO, nunca `"undefined/public/..."`. É a mesma
 * régua do `{{link}}` da O.S.: endereço quebrado colado no painel do provedor
 * falha em silêncio, e o sintoma seria "o status nunca atualiza".
 */
export const urlDoWebhook = (integracao: SmsIntegration): string | null => {
  if (!acharProvedor(integracao.provider)?.statusPorWebhook) return null;
  if (!integracao.webhookToken) return null;

  const base = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  if (!base) return null;

  return `${base}/public/sms/${integracao.provider}/${integracao.webhookToken}`;
};

/**
 * O token nasce com a integração e é preenchido nas antigas na primeira
 * leitura da tela — a migration já fez o backfill, isto cobre a linha criada
 * por um caminho que não passe por aqui.
 *
 * 128 bits, o mesmo formato do token da O.S. pública e do da roleta.
 */
const garantirTokenDeWebhook = async (
  integracao: SmsIntegration
): Promise<SmsIntegration> => {
  if (integracao.webhookToken) return integracao;

  await integracao.update({
    webhookToken: crypto.randomBytes(16).toString("hex")
  } as any);

  return integracao;
};

export interface IntegracaoParaTela {
  routeId: number | null;
  routeName: string | null;
  provider: string;
  hasKey: boolean;
  senderName: string | null;
  active: boolean;
  lastError: string | null;
  lastCheckedAt: Date | null;
  /** Nulo quando o provedor não usa webhook, ou falta `BACKEND_URL`. */
  webhookUrl: string | null;
}

/**
 * `comWebhook` é a permissão, e ela não é zelo.
 *
 * O token está DENTRO do endereço, e quem o tem consegue forjar status de
 * entrega nas mensagens daquela empresa — corrompendo justamente a tela que
 * alguém abre para descobrir por que um SMS não chegou. `GET /sms/integration`
 * só pede `isAuth`, então sem esta trava o token sairia para qualquer
 * atendente logado.
 *
 * É o mesmo defeito que os webhooks de automação já tiveram: a URL morava em
 * `Settings`, e `GET /settings` devolve tudo para qualquer usuário logado.
 */
export const paraTela = (
  integracao: SmsIntegration | null,
  comWebhook = false
): IntegracaoParaTela | null => {
  if (!integracao) return null;

  return {
    provider: integracao.provider,
    hasKey: Boolean(integracao.apiKey),
    senderName: integracao.senderName,
    routeId: integracao.routeId,
    routeName: integracao.routeName,
    active: integracao.active,
    lastError: integracao.lastError,
    lastCheckedAt: integracao.lastCheckedAt,
    webhookUrl: comWebhook ? urlDoWebhook(integracao) : null
  };
};

export const mostrar = async (
  companyId: number,
  comWebhook = false
): Promise<IntegracaoParaTela | null> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });
  if (!existente) return null;

  // O token só é gerado para quem vai vê-lo: escrever no banco por causa da
  // visita de um atendente seria trabalho sem leitor.
  if (!comWebhook) return paraTela(existente);

  return paraTela(await garantirTokenDeWebhook(existente), true);
};

/**
 * Grava a integração.
 *
 * **Chave em branco mantém a guardada.** Sem isso, quem só quisesse mudar o
 * remetente ou pausar o envio teria de pedir a credencial ao cliente de novo —
 * e o sintoma seria "parou de funcionar depois que mexi no nome", o mesmo
 * defeito que a edição do Instagram já teve.
 */
export const salvar = async ({
  companyId,
  provider,
  apiKey,
  senderName,
  active,
  routeId,
  routeName
}: {
  companyId: number;
  provider?: string;
  apiKey?: string;
  senderName?: string | null;
  active?: boolean;
  routeId?: number | null;
  routeName?: string | null;
}): Promise<IntegracaoParaTela> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });

  const alvo = provider || existente?.provider || "comtele";

  if (!acharProvedor(alvo)) {
    throw new AppError("Provedor de SMS não suportado.", 400);
  }

  const chave = (apiKey || "").trim();

  if (!existente && !chave) {
    throw new AppError("Informe a chave de API do provedor.", 400);
  }

  if (existente) {
    await existente.update({
      provider: alvo,
      // `undefined` não é gravado pelo Sequelize — é assim que a chave em
      // branco preserva a que está lá.
      apiKey: chave || undefined,
      senderName: senderName === undefined ? existente.senderName : senderName,
      active: active === undefined ? existente.active : active,
      routeId: routeId === undefined ? existente.routeId : routeId,
      routeName: routeName === undefined ? existente.routeName : routeName,
      // Trocar a chave invalida o diagnóstico anterior: manter o erro velho
      // faria a tela acusar um problema que talvez já não exista.
      lastError: chave ? null : existente.lastError,
      lastCheckedAt: chave ? null : existente.lastCheckedAt
    } as any);

    /*
     * Trocar de provedor pode ser a hora em que o endereço de webhook passa
     * a existir (a Comtele não usa, o Dizparos usa). Garantir o token aqui é
     * o que faz o endereço aparecer no mesmo Salvar, em vez de só depois de
     * recarregar a tela.
     */
    return paraTela(
      await garantirTokenDeWebhook(existente),
      true
    ) as IntegracaoParaTela;
  }

  const criada = await SmsIntegration.create({
    companyId,
    provider: alvo,
    apiKey: chave,
    senderName: senderName || null,
    active: active === undefined ? true : active,
    routeId: routeId ?? null,
    routeName: routeName ?? null,
    webhookToken: crypto.randomBytes(16).toString("hex")
  } as any);

  logger.info(
    `[sms] empresa ${companyId} conectou a própria conta no provedor ${alvo}`
  );

  // `salvar` só é alcançado por admin (o controller confere), então o
  // endereço volta junto e aparece no mesmo Salvar.
  return paraTela(criada, true) as IntegracaoParaTela;
};

export const remover = async (companyId: number): Promise<void> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });
  if (existente) await existente.destroy();
};

/**
 * Valida a credencial **consultando o saldo**.
 *
 * Consulta de saldo não gasta SMS nem manda nada para ninguém — é o teste mais
 * barato que prova que a chave funciona. É a mesma ideia do botão "Testar" das
 * conversões da Meta, que valida a credencial sem gravar evento.
 *
 * O resultado é gravado em `lastError`/`lastCheckedAt` para a tela responder
 * "está funcionando?" sem ninguém abrir log de container.
 */
export const testar = async (
  companyId: number,
  chaveNova?: string
): Promise<SaldoDoProvedor> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });

  const chave = (chaveNova || "").trim() || existente?.apiKey;

  if (!chave) {
    return { ok: false, erro: "Nenhuma chave de API configurada." };
  }

  const provedor = montarProvedor(
    existente?.provider || "comtele",
    chave as string,
    existente?.routeId
  );

  const resultado = await provedor.consultarSaldo();

  /*
   * Só grava o diagnóstico quando o teste foi sobre a chave JÁ SALVA. Testar
   * uma chave digitada e ainda não gravada não pode carimbar erro na
   * integração que está funcionando — a pessoa está justamente conferindo
   * antes de trocar.
   */
  if (existente && !chaveNova) {
    await existente.update({
      lastError: resultado.ok ? null : resultado.erro || "falha desconhecida",
      lastCheckedAt: new Date()
    } as any);
  }

  return resultado;
};

/** O saldo do cliente, direto do provedor. */
export const saldoDoCliente = async (
  companyId: number
): Promise<SaldoDoProvedor> => {
  const existente = await SmsIntegration.findOne({
    where: { companyId, active: true }
  });

  if (!existente?.apiKey) {
    return { ok: false, erro: "Nenhuma conta de SMS conectada." };
  }

  return montarProvedor(
    existente.provider,
    existente.apiKey,
    existente.routeId
  ).consultarSaldo();
};

/**
 * As rotas de envio disponíveis NA CONTA do cliente.
 *
 * A Comtele exige `route` no envio e os valores são da conta — com preços
 * diferentes (na conta de teste de 2026-08-25: Marketing R$ 0,10 e Premium
 * R$ 0,12). Escolher por ele seria escolher quanto ele paga.
 *
 * Provedor que não trabalha com rota simplesmente não implementa
 * `listarRotas`, e a tela não desenha o seletor.
 */
export const rotasDisponiveis = async (
  companyId: number
): Promise<{ ok: boolean; rotas?: any[]; erro?: string; suportado: boolean }> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });

  if (!existente?.apiKey) {
    return { ok: false, suportado: false, erro: "Nenhuma conta conectada." };
  }

  const provedor = montarProvedor(
    existente.provider,
    existente.apiKey,
    existente.routeId
  );

  if (!provedor.listarRotas) {
    return { ok: true, suportado: false, rotas: [] };
  }

  const r = await provedor.listarRotas();
  return { ...r, suportado: true };
};

/**
 * O que saiu, com o status de entrega. **São DUAS fontes, e a diferença
 * importa.**
 *
 * | fonte | quem tem | de onde vem o status |
 * |---|---|---|
 * | `provedor` | Comtele | relatório dele — a confirmação é da OPERADORA |
 * | `crm` | Dizparos, e qualquer um sem relatório | os webhooks que recebemos |
 *
 * O relatório do provedor é estritamente melhor quando existe: ele enxerga
 * também o que foi enviado FORA do CRM (pelo painel dele, por outra
 * ferramenta), e foi ele que encerrou o diagnóstico de 2026-08-25 dizendo
 * `Delivered` sobre três mensagens que o cliente jurava não terem chegado.
 * Por isso ele vence quando o provedor o tem.
 *
 * O Dizparos não tem nenhum — ele só devolve evento. A tabela `SmsMessages`
 * é o relatório que o CRM constrói recebendo esses eventos, e por isso ela
 * só enxerga o que saiu DAQUI.
 *
 * A tela recebe `fonte` para poder dizer isso em vez de deixar o usuário
 * concluir que "o provedor não registrou" um envio que ele fez pelo painel.
 */
export const enviadasRecentes = async ({
  companyId,
  dias = 7,
  limite = 50
}: {
  companyId: number;
  dias?: number;
  limite?: number;
}): Promise<{
  ok: boolean;
  mensagens?: any[];
  erro?: string;
  suportado: boolean;
  fonte?: "provedor" | "crm";
}> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });

  if (!existente?.apiKey) {
    return { ok: false, suportado: false, erro: "Nenhuma conta conectada." };
  }

  // Teto no servidor: os dois números vêm da query string.
  const diasValidos = Math.max(1, Math.min(Number(dias) || 7, 90));
  const limiteValido = Math.max(1, Math.min(Number(limite) || 50, 200));

  const desde = new Date();
  desde.setDate(desde.getDate() - diasValidos);

  const provedor = montarProvedor(
    existente.provider,
    existente.apiKey,
    existente.routeId
  );

  if (provedor.listarEnviadas) {
    // `startDate` é obrigatório no contrato da Comtele, e o formato é a data
    // simples (yyyy-MM-dd) — não um instante ISO.
    const r = await provedor.listarEnviadas({
      desde: desde.toISOString().split("T")[0],
      limite: limiteValido
    });

    return {
      ...r,
      suportado: true,
      fonte: "provedor",
      /*
       * O veredito sai do SERVIDOR, também aqui.
       *
       * A tela pintava a cor com `/deliver/i` sobre a palavra crua — e
       * "entregue", da escala do CRM, não casa com aquilo. Com duas fontes,
       * duas réguas divergiriam exatamente na fonte nova.
       */
      mensagens: (r.mensagens || []).map(m => ({
        ...m,
        resultado: resultadoDoStatusCru(m.status)
      }))
    };
  }

  const linhas = await SmsMessage.findAll({
    where: { companyId, createdAt: { [Op.gte]: desde } },
    order: [["createdAt", "DESC"]],
    limit: limiteValido
  });

  return {
    ok: true,
    suportado: true,
    fonte: "crm",
    mensagens: linhas.map(m => ({
      id: String(m.id),
      para: m.number,
      texto: m.body || "",
      /*
       * A palavra curta da nossa escala na coluna, e o detalhe do provedor
       * na dica. `statusDetail` guarda tanto o rótulo do evento ("Lista
       * negra") quanto o motivo da recusa no envio, que pode ser um erro
       * comprido — ele não cabe numa célula de tabela.
       */
      status: rotuloDoStatus(m.status),
      statusDetalhe: m.statusDetail || "",
      resultado: resultadoDoStatus(m.status),
      criadaEm: m.createdAt,
      /*
       * NULO de propósito: `statusAt` é quando o EVENTO chegou, não quando a
       * mensagem saiu. A tela usa `enviadaEm || criadaEm` na coluna "Quando",
       * e pôr o evento ali diria que a mensagem foi mandada na hora em que a
       * operadora respondeu.
       */
      enviadaEm: null,
      rota: null,
      /** O que no CRM causou o envio — a coluna que substitui "Rota". */
      origem: m.campaignId ? `Campanha ${m.campaignId}` : m.origin || "",
      segmentos: m.segments,
      /** A resposta do destinatário, quando houve (webhook tipo 3000). */
      resposta: m.reply || "",
      /** Sem ela, uma mensagem sem status é indistinguível de uma sem envio. */
      temStatus: Boolean(m.statusAt)
    }))
  };
};
