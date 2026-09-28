import React, { useCallback, useContext, useEffect, useRef, useState } from "react";

import api from "../../services/api";
import { AuthContext } from "../../context/Auth/AuthContext";
import EscolherAtendenteModal from "../../components/EscolherAtendenteModal";

/*
 * Mesma chave de `backend/.../AutorDaRespostaNoPainelService`. Os dois lados
 * não se importam (builds separados).
 */
export const CHAVE_ESCOLHER_ATENDENTE = "escolherAtendenteAoAceitar";

/*
 * O interruptor é lido de `GET /settings` e guardado por 60 s, POR EMPRESA.
 * São três botões Aceitar e a lista de atendimentos monta dezenas de cards;
 * ler a cada clique seria uma ida ao servidor antes de qualquer aceite.
 * 60 s é o preço de quem acabou de mudar a configuração em outra aba.
 */
const VALIDADE_MS = 60 * 1000;
let cache = { companyId: null, valor: false, em: 0, pedido: null };

export const escolhaDeAtendenteLigada = async () => {
  const companyId = localStorage.getItem("companyId");
  const agora = Date.now();
  if (cache.companyId === companyId && agora - cache.em < VALIDADE_MS) {
    return cache.valor;
  }
  if (cache.pedido && cache.companyId === companyId) return cache.pedido;

  cache.companyId = companyId;
  cache.pedido = api
    .get("/settings")
    .then(({ data }) => {
      const valor = Array.isArray(data)
        ? data.find((s) => s.key === CHAVE_ESCOLHER_ATENDENTE)?.value ===
          "enabled"
        : false;
      cache = { companyId, valor, em: Date.now(), pedido: null };
      return valor;
    })
    .catch(() => {
      // Na dúvida, o comportamento de sempre: aceita quem está logado. Não
      // guardar a falha — o próximo clique pergunta de novo.
      cache.pedido = null;
      return false;
    });
  return cache.pedido;
};

/** Para a tela de Opções: a mudança vale no próximo clique, não daqui a 60 s. */
export const esquecerEscolhaDeAtendente = () => {
  cache = { companyId: null, valor: false, em: 0, pedido: null };
};

/*
 * Os três botões Aceitar passam por aqui:
 *
 *   const { pedirAtendente, seletor } = useEscolhaDeAtendente();
 *   const userId = await pedirAtendente();   // null = desistiu
 *   ...
 *   {seletor}
 *
 * Com o interruptor desligado devolve na hora o id de quem está logado, sem
 * abrir nada — o aceite de sempre. Ligado, abre o seletor e espera a escolha.
 */
const useEscolhaDeAtendente = () => {
  const { user } = useContext(AuthContext);
  const [aberto, setAberto] = useState(false);
  const resolver = useRef(null);
  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      // Desmontar com o seletor aberto conta como desistência, senão quem
      // espera a promessa fica pendurado para sempre.
      if (resolver.current) resolver.current(null);
      resolver.current = null;
    };
  }, []);

  const pedirAtendente = useCallback(async () => {
    const ligado = await escolhaDeAtendenteLigada();
    if (!ligado) return user?.id ?? null;

    if (resolver.current) resolver.current(null);
    return new Promise((resolve) => {
      resolver.current = resolve;
      if (montado.current) setAberto(true);
    });
  }, [user]);

  const responder = (userId) => {
    setAberto(false);
    const r = resolver.current;
    resolver.current = null;
    if (r) r(userId);
  };

  const seletor = (
    <EscolherAtendenteModal
      open={aberto}
      padraoId={user?.id}
      onCancelar={() => responder(null)}
      onEscolher={(id) => responder(id)}
    />
  );

  return { pedirAtendente, seletor };
};

export default useEscolhaDeAtendente;
