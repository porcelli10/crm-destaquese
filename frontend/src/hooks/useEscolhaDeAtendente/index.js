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
let cache = { companyId: null, settings: null, em: 0, pedido: null };

// Lê GET /settings uma vez por empresa a cada 60 s; null = falhou.
const lerSettings = async () => {
  const companyId = localStorage.getItem("companyId");
  const agora = Date.now();
  if (cache.companyId === companyId && cache.settings && agora - cache.em < VALIDADE_MS) {
    return cache.settings;
  }
  if (cache.pedido && cache.companyId === companyId) return cache.pedido;

  cache.companyId = companyId;
  cache.pedido = api
    .get("/settings")
    .then(({ data }) => {
      const settings = Array.isArray(data) ? data : [];
      cache = { companyId, settings, em: Date.now(), pedido: null };
      return settings;
    })
    .catch(() => {
      // Não guardar a falha — o próximo clique pergunta de novo.
      cache.pedido = null;
      return null;
    });
  return cache.pedido;
};

export const escolhaDeAtendenteLigada = async () => {
  const settings = await lerSettings();
  // Na dúvida, o comportamento de sempre: aceita quem está logado.
  if (!settings) return false;
  return settings.find((s) => s.key === CHAVE_ESCOLHER_ATENDENTE)?.value === "enabled";
};

/*
 * "Travar o atendimento de outro atendente" (2026-12-03). Mesma chave do
 * backend (`TravaDeDonoDoTicketService`). Só "enabled" liga; ausente =
 * desligada. Na dúvida (falha ao ler) não trava o campo: o servidor decide.
 */
export const CHAVE_TRAVA_DO_DONO = "travarAtendimentoDeOutro";
export const travaDoDonoLigada = async () => {
  const settings = await lerSettings();
  if (!settings) return false;
  return settings.find((s) => s.key === CHAVE_TRAVA_DO_DONO)?.value === "enabled";
};

/*
 * Participantes e nota interna (2026-12-04). Mesmas chaves do backend
 * (`helpers/colaboracaoNoAtendimento`). Só "enabled" liga.
 */
export const CHAVE_NOTA_INTERNA = "notaInternaNaConversa";
export const CHAVE_PARTICIPANTES = "participantesNoAtendimento";
export const notaInternaLigada = async () => {
  const settings = await lerSettings();
  if (!settings) return false;
  return settings.find((s) => s.key === CHAVE_NOTA_INTERNA)?.value === "enabled";
};

/** Para a tela de Opções: a mudança vale no próximo clique, não daqui a 60 s. */
export const esquecerEscolhaDeAtendente = () => {
  cache = { companyId: null, settings: null, em: 0, pedido: null };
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
