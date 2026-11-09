import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import {
  acharModelo,
  corpoDoTemplateEnviado,
  ModeloDeTemplate
} from "../../helpers/corpoDoTemplate";
import { listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import { listIaSolutionTemplates } from "../IaSolutionServices/iaSolutionApi";

/**
 * Busca na Meta (ou no Hub) o corpo aprovado do template que acabou de ser
 * enviado, para o histórico do CRM mostrar a frase e não o rótulo
 * `[Template enviado: <nome>]`. Ver `helpers/corpoDoTemplate` para o porquê.
 *
 * **NUNCA lança.** Ele é chamado DEPOIS que a mensagem já saiu, de dentro do
 * `try` dos senders — um erro aqui viraria "o template não foi enviado" na
 * tela de quem acabou de entregar a mensagem ao cliente. Falhou, volta
 * `undefined` e o sender cai no rótulo de sempre: registro pior, nunca envio
 * perdido.
 */

/** A lista muda quando a Meta aprova um template — não a cada mensagem. */
const VALIDADE_MS = 10 * 60 * 1000;

interface Entrada {
  em: number;
  lista: ModeloDeTemplate[];
}

const cache = new Map<number, Entrada>();

/** Só para os testes: o cache é de processo e sobrevive entre um caso e outro. */
export const limparCacheDeTemplates = (): void => cache.clear();

const baixarLista = async (whatsapp: Whatsapp): Promise<ModeloDeTemplate[]> =>
  whatsapp.channel === "iasolution"
    ? listIaSolutionTemplates(whatsapp)
    : listOfficialTemplates(whatsapp);

const listaDaConexao = async (
  whatsapp: Whatsapp,
  agora: number
): Promise<{ lista: ModeloDeTemplate[]; doCache: boolean }> => {
  const guardada = cache.get(whatsapp.id);
  if (guardada && agora - guardada.em < VALIDADE_MS) {
    return { lista: guardada.lista, doCache: true };
  }

  const lista = await baixarLista(whatsapp);
  cache.set(whatsapp.id, { em: agora, lista });
  return { lista, doCache: false };
};

interface Request {
  whatsapp: Whatsapp;
  templateName: string;
  languageCode?: string;
  /** o `components` que foi enviado, para preencher os `{{n}}` */
  components?: any[];
}

const BuscarCorpoDoTemplateService = async ({
  whatsapp,
  templateName,
  languageCode,
  components
}: Request): Promise<string | undefined> => {
  if (!templateName) return undefined;

  try {
    const agora = Date.now();
    const { lista, doCache } = await listaDaConexao(whatsapp, agora);

    let corpo = corpoDoTemplateEnviado(
      lista,
      templateName,
      languageCode,
      components
    );

    // Template aprovado depois da última busca não estaria na lista guardada.
    // Sem esta segunda chance, ele voltaria como rótulo pelos 10 minutos
    // seguintes — e é justamente o template novo que alguém está estreando.
    if (!corpo && doCache) {
      cache.delete(whatsapp.id);
      const nova = await listaDaConexao(whatsapp, agora);
      corpo = corpoDoTemplateEnviado(
        nova.lista,
        templateName,
        languageCode,
        components
      );
    }

    if (!corpo) {
      logger.warn(
        `[template] corpo de "${templateName}" não encontrado na conexão ${whatsapp.id}`
      );
    }

    return corpo;
  } catch (err: any) {
    logger.warn(
      `[template] falha ao buscar o corpo de "${templateName}" na conexão ${whatsapp.id}: ${
        err?.response?.data?.error?.message || err?.message || err
      }`
    );
    return undefined;
  }
};

/**
 * O modelo inteiro (com `components`) de um template da conexão, pela mesma
 * lista guardada do corpo. Diferente do corpo, LANÇA quando a lista não vem:
 * quem pede o modelo (o envio do carrossel) precisa da estrutura para montar o
 * envio, e seguir sem ela mandaria um carrossel que a Meta recusa.
 */
export const buscarModeloDoTemplate = async (
  whatsapp: Whatsapp,
  templateName: string,
  languageCode?: string
): Promise<ModeloDeTemplate | undefined> => {
  const agora = Date.now();
  const { lista, doCache } = await listaDaConexao(whatsapp, agora);
  const achado = acharModelo(lista, templateName, languageCode);
  if (achado || !doCache) return achado;
  cache.delete(whatsapp.id);
  const nova = await listaDaConexao(whatsapp, agora);
  return acharModelo(nova.lista, templateName, languageCode);
};

/**
 * O template existe APROVADO nesta conexão? Pela mesma lista guardada.
 *
 * O funil é da EMPRESA, mas o template é da WABA de cada conexão: em 06/11 a
 * CB iPhones tinha `orcamento_followup_1/2` aprovados só na conexão 47 e o
 * funil disparava pela 48 (#132001 "não existe"); a Cell'K, pela 79, que não
 * tem template nenhum.
 *
 * `null` = não deu para saber (Meta fora, token vencido): quem chama NÃO barra
 * por isso — parar um funil por instabilidade da Meta seria pior que tentar.
 * Template com outro idioma não conta: a Meta recusa o envio do mesmo jeito.
 */
export const templateAprovadoNaConexao = async (
  whatsapp: Whatsapp,
  templateName: string,
  languageCode?: string
): Promise<boolean | null> => {
  const aprovado = (lista: ModeloDeTemplate[]): boolean => {
    const modelo = acharModelo(lista, templateName, languageCode) as any;
    if (!modelo) return false;
    const idioma = (v?: string) => String(v || "").replace("-", "_").toLowerCase();
    if (languageCode && idioma(modelo.language) !== idioma(languageCode)) return false;
    return !modelo.status || String(modelo.status).toUpperCase() === "APPROVED";
  };
  try {
    const agora = Date.now();
    const { lista, doCache } = await listaDaConexao(whatsapp, agora);
    if (aprovado(lista) || !doCache) return aprovado(lista);
    cache.delete(whatsapp.id);
    const nova = await listaDaConexao(whatsapp, agora);
    return aprovado(nova.lista);
  } catch (err: any) {
    logger.warn(
      `[template] não deu para conferir "${templateName}" na conexão ${whatsapp.id}: ${
        err?.response?.data?.error?.message || err?.message || err
      }`
    );
    return null;
  }
};

export default BuscarCorpoDoTemplateService;
