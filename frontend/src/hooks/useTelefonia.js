import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import api from "../services/api";

/**
 * Ligar pelo CRM (Directcall): se a empresa liga e se ESTE usuário tem
 * celular, e a ação de ligar.
 *
 * A situação é lida uma vez e guardada no módulo: o botão aparece em cada
 * card do Kanban, e uma ida ao servidor por card seriam centenas. A tela de
 * configuração a esquece ao salvar (`esquecerSituacaoDaTelefonia`).
 */

let situacao = null;
let pedido = null;

export const esquecerSituacaoDaTelefonia = () => {
  situacao = null;
  pedido = null;
};

const carregarSituacao = () => {
  if (situacao) return Promise.resolve(situacao);
  if (!pedido) {
    pedido = api
      .get("/voip/status")
      .then(({ data }) => {
        situacao = data;
        return data;
      })
      .catch(() => {
        pedido = null;
        return { ativo: false, temCelular: false };
      });
  }
  return pedido;
};

/**
 * Liga para o cliente do atendimento. O servidor devolve o motivo em
 * português quando não dá; ele vai para a tela, porque quem clicou está
 * olhando para o celular esperando tocar.
 */
export const ligarPeloCrm = async (ticketId) => {
  try {
    await api.post(`/tickets/${ticketId}/call`);
    toast.success(
      "Ligando: atenda o SEU celular — a ligação para o cliente começa quando você atender.",
      { autoClose: 6000 }
    );
    return true;
  } catch (err) {
    toast.error(
      err?.response?.data?.erro || "Não foi possível ligar pela Directcall."
    );
    return false;
  }
};

const useTelefonia = () => {
  const [estado, setEstado] = useState(
    situacao || { ativo: false, temCelular: false }
  );

  useEffect(() => {
    let vivo = true;
    carregarSituacao().then((s) => {
      if (vivo) setEstado(s);
    });
    return () => {
      vivo = false;
    };
  }, []);

  return estado;
};

export default useTelefonia;
