import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import api from "../services/api";

/**
 * Ligar pelo CRM: se a empresa liga e se ESTE usuário tem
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
/**
 * Entrega o número ao softphone do PC (MicroSIP) pelo link `sip:`. Um <a>
 * clicado, e não `location.href`: o navegador abre o programa sem tentar
 * navegar a página. Na primeira vez o Chrome pergunta se pode abrir o
 * MicroSIP — marcar "sempre permitir" tira a pergunta.
 */
const abrirNoSoftphone = (numero) => {
  const a = document.createElement("a");
  a.href = `sip:${numero}`;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

export const ligarPeloCrm = async (ticketId) => {
  try {
    const { data } = await api.post(`/tickets/${ticketId}/call`);
    if (data?.discar) {
      abrirNoSoftphone(data.discar);
      toast.success("Discando pelo MicroSIP do computador.", { autoClose: 4000 });
      return true;
    }
    toast.success(
      "Ligando: atenda o SEU ramal ou celular — a ligação para o cliente começa quando você atender.",
      { autoClose: 6000 }
    );
    return true;
  } catch (err) {
    toast.error(
      err?.response?.data?.erro || "Não foi possível ligar."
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
