import AppError from "../../errors/AppError";
import SmsIntegration from "../../models/SmsIntegration";
import { montarProvedor, SaldoDoProvedor } from "./smsProvider";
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
    recarga: "https://portal.comtele.com.br/"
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
    recarga: "https://app.dizparos.com/app/finance"
  }
];

export const acharProvedor = (key: string) =>
  PROVEDORES.find(p => p.key === key);

export interface IntegracaoParaTela {
  routeId: number | null;
  routeName: string | null;
  provider: string;
  hasKey: boolean;
  senderName: string | null;
  active: boolean;
  lastError: string | null;
  lastCheckedAt: Date | null;
}

export const paraTela = (
  integracao: SmsIntegration | null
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
    lastCheckedAt: integracao.lastCheckedAt
  };
};

export const mostrar = async (
  companyId: number
): Promise<IntegracaoParaTela | null> =>
  paraTela(await SmsIntegration.findOne({ where: { companyId } }));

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

    return paraTela(existente) as IntegracaoParaTela;
  }

  const criada = await SmsIntegration.create({
    companyId,
    provider: alvo,
    apiKey: chave,
    senderName: senderName || null,
    active: active === undefined ? true : active,
    routeId: routeId ?? null,
    routeName: routeName ?? null
  } as any);

  logger.info(
    `[sms] empresa ${companyId} conectou a própria conta no provedor ${alvo}`
  );

  return paraTela(criada) as IntegracaoParaTela;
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
 * As mensagens que o PROVEDOR diz ter enviado, com status de entrega.
 *
 * No BYOA o CRM não debita nada e portanto não guarda linha de envio — e foi
 * isso que travou o diagnóstico de 2026-08-25. O relatório do provedor
 * responde melhor do que qualquer log nosso: a confirmação de entrega vem da
 * operadora, e só ele a tem.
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
}> => {
  const existente = await SmsIntegration.findOne({ where: { companyId } });

  if (!existente?.apiKey) {
    return { ok: false, suportado: false, erro: "Nenhuma conta conectada." };
  }

  const provedor = montarProvedor(
    existente.provider,
    existente.apiKey,
    existente.routeId
  );

  if (!provedor.listarEnviadas) {
    return { ok: true, suportado: false, mensagens: [] };
  }

  // `startDate` é obrigatório no contrato da Comtele, e o formato é a data
  // simples (yyyy-MM-dd) — não um instante ISO.
  const desde = new Date();
  desde.setDate(desde.getDate() - Math.max(1, Math.min(Number(dias) || 7, 90)));

  const r = await provedor.listarEnviadas({
    desde: desde.toISOString().split("T")[0],
    // Teto no servidor: o número vem da query string.
    limite: Math.max(1, Math.min(Number(limite) || 50, 200))
  });

  return { ...r, suportado: true };
};
