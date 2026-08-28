import { useState, useEffect, useContext, useRef } from "react";
import { useHistory } from "react-router-dom";

import { toast } from "react-toastify";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { SocketContext } from "../../context/Socket/SocketContext";
import moment from "moment";

/** De quanto em quanto tempo o token é renovado com a aba aberta. */
const INTERVALO_DE_RENOVACAO_MS = 10 * 60 * 1000;

/** Piso entre duas renovações, para o `visibilitychange` não virar enxurrada. */
const CARENCIA_DE_RENOVACAO_MS = 2 * 60 * 1000;

const useAuth = () => {
  const history = useHistory();
  const [isAuth, setIsAuth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState({});

  /*
   * Guardar o token tem UM lugar, e ele é o `localStorage`.
   *
   * Quem lê o token não é o axios: é o interceptor de REQUISIÇÃO logo abaixo,
   * que monta o `Authorization` a partir do `localStorage` a cada chamada, e
   * o `SocketManager`, que lê de lá ao abrir a conexão. Gravar só em
   * `api.defaults.headers` — como a renovação de abertura fazia — não tem
   * efeito nenhum: o interceptor sobrescreve o cabeçalho com o valor guardado.
   *
   * O estrago não aparecia no HTTP, que se conserta sozinho (403 "Invalid
   * token" → renova → grava → repete a chamada). Aparecia no SOCKET, que lê o
   * token UMA vez, ao abrir, e não tem por onde repetir: a aba subia, a lista
   * carregava pela API e não chegava evento nenhum — o card não saía da Equipe
   * ao finalizar, mensagem nova não mexia a lista, e só um SEGUNDO F5 resolvia
   * (aí o `localStorage` já tinha sido renovado pelo 403 da carga anterior).
   */
  const guardarToken = (token) => {
    localStorage.setItem("token", JSON.stringify(token));
    api.defaults.headers.Authorization = `Bearer ${token}`;
  };

  api.interceptors.request.use(
    (config) => {
      const token = localStorage.getItem("token");
      if (token) {
        config.headers["Authorization"] = `Bearer ${JSON.parse(token)}`;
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

        try {
          const { data } = await api.post("/auth/refresh_token");

          if (data) {
            guardarToken(data.token);

            failedRequestsQueue.forEach((request) => {
              request.resolve(data.token);
            });
            failedRequestsQueue = [];
          }

          return api(originalRequest);
        } catch (refreshError) {
          failedRequestsQueue.forEach((request) => {
            request.reject(refreshError);
          });
          failedRequestsQueue = [];

          localStorage.removeItem("token");
          localStorage.removeItem("companyId");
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
        api.defaults.headers.Authorization = undefined;
        setIsAuth(false);
      }

      return Promise.reject(error);
    }
  );

  const socketManager = useContext(SocketContext);

  useEffect(() => {
    const token = localStorage.getItem("token");
    (async () => {
      if (token) {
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
          toastError(err);
        }
      }
      setLoading(false);
    })();
  }, []);

  /*
   * Renova o token ANTES de ele vencer, enquanto a aba estiver aberta.
   *
   * O token vive 15 minutos (`config/auth.expiresIn`) e, sem isto, ele só é
   * renovado quando alguma requisição leva 403 — e uma aba parada não faz
   * requisição nenhuma. Passados os 15 minutos de silêncio, a primeira
   * reconexão do socket (o transporte é polling, ele reconecta sozinho)
   * apresenta um token vencido, o servidor recusa com "jwt expired" e a aba
   * fica sem tempo real. Medido na produção em 2026-08-28: **7 das 88 conexões
   * de socket em 45 minutos** morriam assim, além de 66 requisições HTTP
   * recusadas pelo mesmo motivo.
   *
   * **10 minutos, e não 14.** O navegador atrasa temporizador de aba em
   * segundo plano, e a margem é o que sobra para esse atraso.
   *
   * O `visibilitychange` cobre o resto, que é o caso comum: voltar para a aba
   * depois de um tempo renova na hora, antes de qualquer clique. Com a
   * carência de 2 minutos ele não vira uma chamada por alternância de aba.
   */
  const ultimaRenovacao = useRef(0);

  useEffect(() => {
    if (!isAuth) return undefined;

    let vivo = true;
    // A sessão acabou de ser aberta (login ou a renovação de abertura), então
    // o token é novo: a carência começa a contar daqui, e não do zero — senão
    // a primeira troca de aba pediria outro token sem necessidade.
    ultimaRenovacao.current = Date.now();

    const renovar = async () => {
      if (!vivo || !localStorage.getItem("token")) return;
      if (Date.now() - ultimaRenovacao.current < CARENCIA_DE_RENOVACAO_MS) return;
      ultimaRenovacao.current = Date.now();
      try {
        const { data } = await api.post("/auth/refresh_token");
        if (vivo && data?.token) guardarToken(data.token);
      } catch (err) {
        // Falhar aqui não tira ninguém do sistema: o interceptor de resposta
        // continua tentando renovar na próxima requisição, e é ele quem
        // decide o logout quando a renovação não é mais possível.
        ultimaRenovacao.current = 0;
      }
    };

    const aoVoltarParaAAba = () => {
      if (document.visibilityState === "visible") renovar();
    };

    const relogio = setInterval(renovar, INTERVALO_DE_RENOVACAO_MS);
    document.addEventListener("visibilitychange", aoVoltarParaAAba);

    return () => {
      vivo = false;
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltarParaAAba);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuth]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    if (companyId) {
      const socket = socketManager.getSocket(companyId);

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
      api.defaults.headers.Authorization = undefined;
      setLoading(false);
      history.push("/login");
    } catch (err) {
      toastError(err);
      setLoading(false);
    }
  };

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
  };
};

export default useAuth;
