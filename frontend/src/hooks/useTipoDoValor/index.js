import { useEffect, useState } from "react";

import api from "../../services/api";

/*
 * "Esta empresa separa mensalidade de pagamento único?" (2026-10-26).
 *
 * É a configuração `salesValueKind` em Configurações › Opções. Nasce
 * desligada: uma loja de conserto não tem mensalidade, e perguntar "mensal ou
 * único?" a cada venda ali é ruído. Hoje só a Destaque-se liga — a agência
 * precisa separar, no Financeiro, o que entra na base recorrente do contrato
 * pago de uma vez.
 *
 * Três telas lançam valor (botão da conversa, card do Kanban e Detalhes do
 * card) e as três perguntam a mesma coisa; a resposta fica em cache de módulo
 * para a tela do Kanban, que abre o diálogo dezenas de vezes por dia, não
 * bater em `/settings` a cada clique. Mudou a opção? A próxima aba lê o novo
 * valor; a atual segue até recarregar — é o mesmo comportamento das outras
 * opções da empresa.
 */

export const CHAVE_TIPO_DO_VALOR = "salesValueKind";

export const TIPOS_DO_VALOR = [
  { value: "monthly", label: "Mensalidade" },
  { value: "one_time", label: "Pagamento único" },
];

export const rotuloDoTipo = (valor) =>
  TIPOS_DO_VALOR.find((t) => t.value === valor)?.label || null;

let cache = null; // true | false depois da primeira leitura
let emCurso = null;

const ler = () => {
  if (cache !== null) return Promise.resolve(cache);
  if (!emCurso) {
    emCurso = api
      .get("/settings")
      .then(({ data }) => {
        const s = (data || []).find((x) => x.key === CHAVE_TIPO_DO_VALOR);
        cache = s?.value === "enabled";
        return cache;
      })
      .catch(() => false)
      .finally(() => {
        emCurso = null;
      });
  }
  return emCurso;
};

/** Para a tela de Opções avisar o cache quando a pessoa troca o switch. */
export const atualizarCacheDoTipoDoValor = (ligado) => {
  cache = !!ligado;
};

const useTipoDoValor = () => {
  const [ligado, setLigado] = useState(cache === true);

  useEffect(() => {
    let vivo = true;
    ler().then((v) => {
      if (vivo) setLigado(!!v);
    });
    return () => {
      vivo = false;
    };
  }, []);

  return ligado;
};

export default useTipoDoValor;
