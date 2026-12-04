import { useState, useEffect, useContext, useRef } from "react";
import { useHistory } from "react-router-dom";

import { toast } from "react-toastify";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { apagarQuadrosGuardados } from "../../helpers/quadroGuardado";
import { SocketContext } from "../../context/Socket/SocketContext";
import {
  guardarToken,
  lerTokenGuardado,
  precisaRenovar,
  renovarToken,
  emVisita,
  encerrarVisitaLocal
} from "../../helpers/tokenDaSessao";
import moment from "moment";

/**
 * De quanto em quanto tempo se PERGUNTA se o token precisa ser renovado.
 *
 * A pergunta é barata: decodifica o token guardado e compara duas datas, sem
 * tocar na rede. Quem decide renovar de fato é `precisaRenovar`, que olha a
 * validade que o PRÓPRIO token declara — assim, mudar `JWT_EXPIRES_IN` no
 * servidor não pede mudança nenhuma aqui, e um número cravado neste arquivo
 * não passa a mentir no dia em que o prazo do backend mudar.
 *
 * Um minuto porque é o piso que o navegador impõe a temporizador de aba em
 * segundo plano; pedir menos não adiantaria.
 */
const INTERVALO_DA_CONFERENCIA_MS = 60 * 1000;

/** Piso entre duas TENTATIVAS, para renovação que falha não virar enxurrada. */
const CARENCIA_DE_RENOVACAO_MS = 30 * 1000;

const useAuth = () => {
  const history = useHistory();
  const [isAuth, setIsAuth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState({});

  api.interceptors.request.use(
    (config) => {
      // `lerTokenGuardado`, nunca `JSON.parse` cru: com a chave envenenada
      // ("undefined", 2026-11-26) o parse lançava AQUI e toda requisição
      // morria antes de sair — login incluído, sem erro visível na tela.
      const token = lerTokenGuardado();
      if (token) {
        config.headers["Authorization"] = `Bearer ${token}`;
        setIsAuth(true);
      }
      return config;
    },
    (error) => {
      Promise.reject(error);
    }
  );

  let isRefreshing = false;
  let failedRequestsQueue = [];

  /*
   * Empresa PAUSADA pelo admin (2026-11-09): o servidor responde 403
   * ERR_COMPANY_PAUSED em qualquer requisição, na renovação do token e no
   * login. A sessão acaba aqui, com o motivo na tela — ficar logado vendo
   * erro em todo clique seria pior.
   */
  const sairPorPausa = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("companyId");
    apagarQuadrosGuardados();
    api.defaults.headers.Authorization = undefined;
    setIsAuth(false);
    setUser({});
    toast.error(i18n.t("backendErrors.ERR_COMPANY_PAUSED"), {
      toastId: "empresa-pausada"
    });
    if (window.location.pathname !== "/login") history.push("/login");
  };

  api.interceptors.response.use(
    (response) => {
      return response;
    },
    async (error) => {
      const originalRequest = error.config;

      // O backend usa 403 para DUAS coisas: token invalido (isAuth) e falta de
      // permissao (ex.: ERR_NO_PERMISSION). Só o primeiro pode disparar refresh
      // e logout — tratar o segundo como sessao expirada expulsava o usuário de
      // dentro do sistema em vez de so mostrar o erro.
      const backendError = error?.response?.data?.error;
      if (backendError === "ERR_COMPANY_PAUSED") {
        sairPorPausa();
        return Promise.reject(error);
      }

      const isTokenError =
        error?.response?.status === 403 &&
        typeof backendError === "string" &&
        (backendError.startsWith("Invalid token") ||
          backendError === "ERR_SESSION_EXPIRED");

      if (isTokenError && !originalRequest._retry) {
        if (isRefreshing) {
          return new Promise((resolve, reject) => {
            failedRequestsQueue.push({ resolve, reject });
          })
            .then((token) => {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              return api(originalRequest);
            })
            .catch((err) => {
              return Promise.reject(err);
            });
        }

        originalRequest._retry = true;
        isRefreshing = true;

        // Token de visita vencido (4h): o refresh devolve o token da empresa
        // de origem, então a visita acaba aqui e a tela recomeça nela.
        const eraVisita = emVisita();
        if (eraVisita) encerrarVisitaLocal();

        try {
          const { data } = await api.post("/auth/refresh_token");

          if (data?.token) {
            guardarToken(data.token);

            failedRequestsQueue.forEach((request) => {
              request.resolve(data.token);
            });
            failedRequestsQueue = [];
          }

          if (eraVisita) {
            window.location.href = "/settings";
            return new Promise(() => {});
          }

          return api(originalRequest);
        } catch (refreshError) {
          failedRequestsQueue.forEach((request) => {
            request.reject(refreshError);
          });
          failedRequestsQueue = [];

          localStorage.removeItem("token");
          localStorage.removeItem("companyId");
          apagarQuadrosGuardados();
          api.defaults.headers.Authorization = undefined;
          setIsAuth(false);

          return Promise.reject(refreshError);
        } finally {
          isRefreshing = false;
        }
      }

      if (
        error?.response?.status === 401 ||
        (isTokenError && originalRequest._retry)
      ) {
        localStorage.removeItem("token");
        localStorage.removeItem("companyId");
        apagarQuadrosGuardados();
        api.defaults.headers.Authorization = undefined;
        setIsAuth(false);
      }

      return Promise.reject(error);
    }
  );

  const socketManager = useContext(SocketContext);

  useEffect(() => {
    const token = lerTokenGuardado();
    (async () => {
      if (token && emVisita()) {
        // Recarregou durante uma visita: o `/auth/refresh_token` devolveria a
        // empresa de origem. Quem sabe montar o usuário da visita é o /visita.
        try {
          const { data } = await api.get("/auth/visita");
          setIsAuth(true);
          setUser(data.user);
        } catch (err) {
          // Token da visita vencido ou recusado: encerra e deixa o interceptor
          // refazer a sessão na empresa de origem.
          encerrarVisitaLocal();
          window.location.href = "/settings";
          return;
        }
      } else if (token) {
        try {
          const { data } = await api.post("/auth/refresh_token");
          // ANTES do `setUser`, de propósito: os efeitos que abrem socket
          // dependem de `user` e disparam de novo quando ele chega. Gravando
          // depois, eles reabririam a conexão com o token velho — que é
          // exatamente o defeito que isto conserta.
          guardarToken(data.token);
          setIsAuth(true);
          setUser(data.user);
        } catch (err) {
          if (err?.response?.data?.error === "ERR_COMPANY_PAUSED") {
            sairPorPausa();
          } else {
            toastError(err);
          }
        }
      }
      setLoading(false);
    })();
  }, []);

  /*
   * Renova o token ANTES de ele vencer, enquanto a aba estiver aberta.
   *
   * Sem isto o token só é renovado quando alguma requisição leva 403 — e **aba
   * parada não faz requisição nenhuma**. Passado o prazo de silêncio, a
   * primeira reconexão do socket (o transporte é polling, ele reconecta
   * sozinho) apresenta um token vencido, o servidor recusa com "jwt expired" e
   * a aba fica sem tempo real. Medido na produção em 2026-08-28: **7 das 88
   * conexões de socket em 45 minutos** morriam assim, além de 66 requisições
   * HTTP recusadas pelo mesmo motivo.
   *
   * **São quatro gatilhos, e nenhum sozinho cobre uma aba esquecida:**
   *
   * | gatilho | o que só ele pega |
   * |---|---|
   * | relógio | a aba visível que ninguém toca |
   * | `visibilitychange` | voltar para a aba depois de um tempo em outra |
   * | `focus` | voltar para a JANELA sem trocar de aba |
   * | `online` | a rede voltando, ou o notebook acordando |
   *
   * **O `focus` não é redundante com o `visibilitychange`.** Uma aba que
   * continua visível enquanto a pessoa usa outro programa NÃO dispara
   * `visibilitychange` — e é exatamente essa a aba deixada aberta o dia
   * inteiro, que é o caso da queixa.
   *
   * O relógio pergunta de minuto em minuto e quase sempre não faz nada: quem
   * decide é `precisaRenovar`, lendo o `exp` do próprio token. E o navegador
   * CONGELA aba em segundo plano — nesse estado temporizador nenhum roda, e
   * quem salva é o par `visibilitychange`/`focus` na volta, mais a renovação
   * que o socket pede ao reconectar.
   */
  const ultimaRenovacao = useRef(0);

  useEffect(() => {
    if (!isAuth) return undefined;

    let vivo = true;
    // Zero, e não `Date.now()`: quem evita renovar um token recém-emitido é o
    // `precisaRenovar`. A carência aqui existe só para tentativa que FALHA não
    // virar uma requisição por minuto.
    ultimaRenovacao.current = 0;

    const renovar = async () => {
      if (!vivo) return;

      const token = lerTokenGuardado();
      if (!token || !precisaRenovar(token)) return;
      if (Date.now() - ultimaRenovacao.current < CARENCIA_DE_RENOVACAO_MS) return;

      ultimaRenovacao.current = Date.now();
      // `renovarToken` não lança e é deduplicado — os quatro gatilhos disparam
      // juntos quando o notebook acorda, e isso vira UMA requisição. Falhar
      // aqui não tira ninguém do sistema: quem decide o logout é o interceptor
      // de resposta, quando a renovação deixa de ser possível.
      await renovarToken();
    };

    const aoVoltar = () => {
      if (document.visibilityState !== "hidden") renovar();
    };

    const relogio = setInterval(renovar, INTERVALO_DA_CONFERENCIA_MS);
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    window.addEventListener("online", aoVoltar);

    return () => {
      vivo = false;
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
      window.removeEventListener("online", aoVoltar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuth]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    if (companyId) {
      const socket = socketManager.getSocket(companyId);

      // A pausa derruba quem está com a tela aberta, sem esperar o próximo clique.
      socket.on(`company-${companyId}-paused`, () => {
        if (!emVisita()) sairPorPausa();
      });

      socket.on(`company-${companyId}-user`, (data) => {
        if (data.action === "update" && data.user.id === user.id) {
          setUser(data.user);
        }
      });

      return () => {
        socket.disconnect();
      };
    }
  }, [socketManager, user]);

  const handleLogin = async (userData) => {
    setLoading(true);

    try {
      const { data } = await api.post("/auth/login", userData);
      const {
        user: { companyId, id },
      } = data;

      /*
       * O `cshow` saiu junto (2026-08-17): ele era gravado aqui e lido só pelo
       * menu, para mostrar Campanhas. Com o menu não escondendo mais recurso
       * nenhum, sobrou uma chave que ninguém lê.
       */

      /*
       * O vencimento da assinatura NÃO decide mais quem entra (2026-08-17).
       *
       * Até aqui, data vencida recusava o login com "Opss! Sua assinatura
       * venceu" — uma trava de cobrança que a Destaque-se não opera mais
       * dentro do CRM. Quem não deve mais acessar é desligado pelo `status`
       * da empresa, que é uma decisão explícita de alguém; a data passar
       * sozinha, sem ninguém decidir nada, deixava o cliente na rua.
       *
       * O `companyDueDate` também saiu do localStorage: valor guardado que
       * ninguém mais lê é convite para alguém voltar a confiar nele.
       */
      moment.locale("pt-br");

      guardarToken(data.token);
      localStorage.setItem("companyId", companyId);
      localStorage.setItem("userId", id);
      setUser(data.user);
      setIsAuth(true);
      toast.success(i18n.t("auth.toasts.success"));
      history.push("/tickets");
      setLoading(false);
    } catch (err) {
      toastError(err);
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);

    try {
      await api.delete("/auth/logout");
      setIsAuth(false);
      setUser({});
      localStorage.removeItem("token");
      localStorage.removeItem("companyId");
      localStorage.removeItem("userId");
      localStorage.removeItem("empresaVisitada");
      // O quadro do Kanban guardado no navegador tem nomes e telefones de
      // leads; no computador compartilhado da loja ele não fica para o próximo.
      apagarQuadrosGuardados();
      api.defaults.headers.Authorization = undefined;
      setLoading(false);
      history.push("/login");
    } catch (err) {
      toastError(err);
      setLoading(false);
    }
  };

  // A troca obrigatória do primeiro acesso deu certo: some o popup.
  const marcarSenhaTrocada = () =>
    setUser((atual) => ({ ...atual, mustChangePassword: false }));

  const getCurrentUserInfo = async () => {
    try {
      const { data } = await api.get("/auth/me");
      return data;
    } catch (err) {
      toastError(err);
    }
  };

  return {
    isAuth,
    user,
    loading,
    handleLogin,
    handleLogout,
    getCurrentUserInfo,
    marcarSenhaTrocada,
  };
};

export default useAuth;
