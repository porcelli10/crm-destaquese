import axios from "axios";
import { logger } from "../../utils/logger";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { webhooksDeAutomacao } from "../../helpers/webhooksDeAutomacao";
import ListAutomationWebhooksService from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { LinhaDaFicha, fichaParaOAgente } from "./fichaDoAgente";

export interface ResultadoDoEnvio {
  enviado: boolean;
  /** Por que não foi — vai para a TELA, não só para o log. */
  motivo?: string;
}

/**
 * Descobre para onde mandar a ficha a partir do webhook de automação que a
 * empresa JÁ tem configurado.
 *
 * O `automationWebhookUrl` aponta para
 * `.../api/crm/<clienteId>/evento?secret=...` — ou seja, o CRM já conhece o
 * endereço do agente, o identificador do cliente lá dentro e o segredo. Trocar
 * o último segmento por `ficha` reaproveita tudo isso e não exige configurar
 * nada nas empresas que já estão ligadas.
 *
 * O segredo continua dentro dessa URL, e desde 2026-08-20 ela mora na tabela
 * `AutomationWebhooks` — não mais em `Settings`. A mudança **fechou uma
 * exposição real**: `GET /settings` devolve tudo para qualquer usuário logado,
 * então enquanto o valor morou lá, qualquer atendente conseguia o segredo que
 * fala com o agente em nome da empresa. A rota nova é só de admin.
 *
 * `agentFichaUrl` sobrepõe, para o dia em que o webhook de eventos de alguma
 * empresa apontar para outro lugar (n8n, por exemplo) e a derivação não valer.
 *
 * ## São vários endereços, e a ficha procura o do AGENTE
 *
 * `derivarUrlDaFicha` varre os webhooks cadastrados e fica com **o primeiro que
 * termina em `/evento`** — a assinatura do agente. Os outros (um n8n, um BI)
 * não têm rota de ficha e são ignorados.
 *
 * Isso conserta de quebra o caso que antes não funcionava: uma empresa cujo
 * único webhook apontava para outro lugar não tinha ficha nenhuma.
 *
 * A leitura do texto vem de `helpers/webhooksDeAutomacao`, a mesma que o
 * disparo usa: com dois parsers, um aceitaria um endereço que o outro
 * descarta, e o sintoma seria "o agente recebe o evento mas não recebe a
 * ficha".
 */
const derivarDeUm = (webhookDeEventos: string): string | null => {
  try {
    const url = new URL(webhookDeEventos);
    const partes = url.pathname.replace(/\/+$/, "").split("/");
    if (partes[partes.length - 1] !== "evento") return null;
    partes[partes.length - 1] = "ficha";
    url.pathname = partes.join("/");
    return url.toString();
  } catch {
    return null;
  }
};

/**
 * Aceita a lista pronta (é assim que `urlDoAgente` chama, com as URLs vindas da
 * tabela) ou o texto cru com vários endereços — que é o formato do campo antigo
 * e o que os testes usam. Sem os dois, quem tem a lista teria de juntá-la num
 * texto só para o helper tornar a separá-la.
 */
export const derivarUrlDaFicha = (
  webhookDeEventos?: string | string[] | null
): string | null => {
  const candidatos = Array.isArray(webhookDeEventos)
    ? webhookDeEventos
    : webhooksDeAutomacao(webhookDeEventos);

  for (const candidato of candidatos) {
    const ficha = derivarDeUm(String(candidato ?? "").trim());
    if (ficha) return ficha;
  }
  return null;
};

/**
 * Empurra a ficha para a memória do agente. Best-effort no sentido de nunca
 * lançar — mas o resultado VOLTA para quem chamou, porque ficha que travou só
 * no CRM e não chegou ao agente é pior do que ficha nenhuma: a pessoa acredita
 * que o robô já sabe o endereço e ele continua perguntando.
 */
/**
 * Onde mandar, para esta empresa. Separado do envio porque os dois caminhos
 * (ficha de um lead, e a lista de campos) precisam da mesma resposta.
 */
const urlDoAgente = async (companyId: number): Promise<string | null> => {
  const override = await ListSettingsServiceOne({ companyId, key: "agentFichaUrl" });
  if ((override?.value || "").trim()) return override.value.trim();

  // Os webhooks cadastrados, na ordem em que a tela os mostra. O primeiro que
  // termina em `/evento` é o do agente — os outros (n8n, BI) não têm rota de
  // ficha.
  //
  // A ficha é do CONTATO, não da conexão: a memória do agente é por telefone.
  // Por isso a busca varre a lista inteira em vez de escolher por conexão — e
  // numa empresa com dois agentes o primeiro cadastrado é quem recebe. Se um
  // dia isso incomodar, o caminho é `agentFichaUrl`, que sobrepõe tudo.
  const cadastrados = await ListAutomationWebhooksService(companyId);
  return derivarUrlDaFicha(cadastrados.map(w => w.url));
};

/**
 * Manda ao agente APENAS os nomes dos campos, sem lead nenhum.
 *
 * Fecha um vão circular: o agente só oferece a ferramenta de gravar na ficha
 * quando conhece os nomes, e os nomes só chegariam junto de uma ficha
 * preenchida — que só existe depois de ele gravar. Empurrando a lista no
 * momento em que o admin a cadastra, ele já nasce sabendo o que pode preencher.
 *
 * Silencioso de propósito: quem chamou está salvando uma configuração, e um
 * erro do agente não pode fazer o "Salvar" da tela parecer que falhou.
 */
export const EnviarListaAoAgenteService = async (
  companyId: number,
  lista: string[]
): Promise<void> => {
  try {
    const url = await urlDoAgente(companyId);
    if (!url) return;
    await axios.post(url, { lista }, { timeout: 15000 });
    logger.info(`Lista de campos da ficha enviada ao agente (company ${companyId})`);
  } catch (err: any) {
    logger.error(
      `Erro ao enviar a lista de campos ao agente (company ${companyId}): ` +
        (err?.message || String(err))
    );
  }
};

const EnviarFichaAoAgenteService = async (
  companyId: number,
  numero: string,
  ficha: LinhaDaFicha[]
): Promise<ResultadoDoEnvio> => {
  try {
    const url = await urlDoAgente(companyId);

    if (!url) {
      return {
        enviado: false,
        motivo:
          "Esta empresa não tem o agente de IA configurado (webhook de " +
          "automação ausente ou em formato desconhecido). A ficha foi salva " +
          "no CRM e vale aqui, mas o agente não foi avisado."
      };
    }

    // `campos` são os PREENCHIDOS; `lista` são todos os nomes que existem.
    // Sem a lista, um lead novo (ficha vazia) deixaria o agente sem saber que
    // campos pode preencher — ele nunca gravaria o primeiro.
    await axios.post(
      url,
      {
        numero,
        campos: fichaParaOAgente(ficha),
        lista: ficha.map(l => l.name)
      },
      { timeout: 15000 }
    );

    logger.info(`Ficha enviada ao agente (company ${companyId}, ${numero})`);
    return { enviado: true };
  } catch (err: any) {
    const detalhe = err?.response?.data
      ? JSON.stringify(err.response.data)
      : err?.message || String(err);
    logger.error(
      `Erro ao enviar a ficha ao agente (company ${companyId}, ${numero}, ` +
        `HTTP ${err?.response?.status || "?"}): ${detalhe}`
    );
    return {
      enviado: false,
      motivo:
        "A ficha foi salva no CRM, mas o agente não confirmou o recebimento. " +
        "Ele lê a versão certa na próxima vez que gravar alguma coisa neste " +
        "contato."
    };
  }
};

export default EnviarFichaAoAgenteService;
