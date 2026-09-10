import ServiceOrder from "../../models/ServiceOrder";
import { VariaveisManuais } from "../../helpers/variaveisDeTemplate";
import { NOMES_DAS_VARIAVEIS, valoresDaOs } from "./valoresDaOs";

/**
 * O template que leva o PDF da Ordem de Serviço quando a janela de 24h fechou.
 *
 * ## Por que ele existe
 *
 * Mídia livre só sai dentro da janela de 24h contada da última mensagem do
 * CLIENTE. Medido na produção em 2026-09-10, na Leo Cell (a empresa que usa
 * O.S. de verdade): **no instante em que a O.S. é criada a janela está fechada
 * em 13 das 15**. O balcão atende quem entrou na loja, não quem acabou de
 * escrever no WhatsApp — então a janela fechada é o caso NORMAL aqui, não a
 * exceção.
 *
 * Fora dela, a única forma de a Meta entregar um documento é um template
 * aprovado com header do tipo DOCUMENT. Não há contorno, e não é escolha nossa.
 *
 * ## Nasce DESLIGADO, e isso não é excesso de zelo
 *
 * Template custa **conversa iniciada pela empresa**, e depende de um modelo
 * aprovado na WABA daquela loja — que o CRM não tem como criar nem conferir de
 * antemão. Ligado por padrão, o primeiro deploy passaria a cobrar conversa de
 * 30 empresas apontando para um template que não existe, e a falha apareceria
 * como "a O.S. parou de enviar". Mesma régua da régua de cobrança e da trava do
 * agente por coluna.
 */
export const SERVICE_ORDER_TEMPLATE_KEY = "serviceOrderTemplate";

export interface ServiceOrderTemplateConfig {
  enabled: boolean;
  /** nome do template aprovado na Meta */
  name: string;
  languageCode: string;
  /**
   * As variáveis do CORPO, na ordem das posições `{{1}}`, `{{2}}`…
   *
   * Guardamos o NOME da variável da O.S. (`"cliente"`, `"numero"`), não o valor:
   * o valor muda a cada O.S., e é `valoresDaOs` que o resolve na hora do envio.
   * A Meta casa parâmetro por POSIÇÃO, então a ordem deste array É o contrato —
   * trocá-la manda o número da O.S. no lugar do nome do cliente, sem erro
   * nenhum.
   */
  variables: string[];
}

export const TEMPLATE_PADRAO: ServiceOrderTemplateConfig = {
  enabled: false,
  name: "",
  languageCode: "pt_BR",
  variables: []
};

/**
 * Sempre devolve uma config completa: o que veio do banco por cima do padrão.
 *
 * - **Variável desconhecida é DESCARTADA**, não repassada. Um nome digitado
 *   errado ("clientes") não tem valor em `valoresDaOs`, e o parâmetro sairia
 *   VAZIO — e parâmetro vazio faz a Meta recusar a mensagem INTEIRA, não só
 *   aquele pedaço. Descartar aqui faz a falta aparecer na validação do envio,
 *   com o motivo, em vez de virar um `132000` genérico.
 * - **`enabled` só vale com nome**: ligado sem template é um interruptor que
 *   promete um caminho inexistente, e o sintoma seria a O.S. falhando ao ser
 *   enviada em vez de dizer que falta configurar. Mesma decisão do "ligado sem
 *   link não liga" da avaliação do Google na roleta.
 */
export const parseTemplateConfig = (
  raw?: string | null
): ServiceOrderTemplateConfig => {
  let stored: any = {};

  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      stored = parsed;
    }
  } catch {
    stored = {};
  }

  const name = typeof stored.name === "string" ? stored.name.trim() : "";
  const languageCode =
    typeof stored.languageCode === "string" && stored.languageCode.trim()
      ? stored.languageCode.trim()
      : TEMPLATE_PADRAO.languageCode;

  const variables = Array.isArray(stored.variables)
    ? stored.variables
        .map((v: unknown) => String(v ?? "").trim())
        .filter((v: string) => NOMES_DAS_VARIAVEIS.includes(v))
    : [];

  return {
    enabled: stored.enabled === true && !!name,
    name,
    languageCode,
    variables
  };
};

export const serializeTemplateConfig = (
  input: any
): ServiceOrderTemplateConfig => parseTemplateConfig(JSON.stringify(input || {}));

/**
 * Os valores das posições `{{1}}`, `{{2}}`… desta O.S.
 *
 * Devolve também o que ficou **vazio**, e quem chama precisa olhar: a Meta
 * recusa a mensagem inteira quando um parâmetro vem em branco (é o mesmo
 * cuidado que o disparo em massa documenta). Acontece de verdade — `{{marca}}`
 * numa O.S. em que ninguém preencheu a marca, ou `{{link}}` sem
 * `FRONTEND_URL` no ambiente.
 *
 * Preferir a recusa a um "-" de enchimento é deliberado: o cliente receberia
 * "Sua O.S. do aparelho - está pronta", e quem apertou o botão não teria como
 * saber que faltou preencher algo.
 */
export const variaveisDoTemplate = (
  config: ServiceOrderTemplateConfig,
  serviceOrder: ServiceOrder
): { variaveis: VariaveisManuais; vazias: string[] } => {
  const valores = valoresDaOs(serviceOrder);
  const variaveis: VariaveisManuais = {};
  const vazias: string[] = [];

  config.variables.forEach((nome, indice) => {
    const valor = valores[nome] || "";
    if (!valor) vazias.push(nome);
    variaveis[String(indice + 1)] = valor;
  });

  return { variaveis, vazias };
};
