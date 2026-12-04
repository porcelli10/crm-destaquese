import api from "../services/api";
import {
  guardarToken,
  lerVisita,
  encerrarVisitaLocal
} from "./tokenDaSessao";

/**
 * Entra numa empresa em modo leitura (só super-admin; o servidor confere).
 *
 * Recarrega a página: contextos, sockets e caches da empresa de origem ficam
 * todos para trás de uma vez, em vez de cada um precisar saber trocar de
 * empresa no meio do caminho.
 */
export const entrarNaEmpresa = async (empresa, { edicao = false } = {}) => {
  const origem = lerVisita()?.origem ?? localStorage.getItem("companyId");
  // Com edição (2026-12-04): o servidor devolve um token do admin do cliente.
  const { data } = await api.post(`/companies/${empresa.id}/visitar`, edicao ? { edicao: true } : {});

  guardarToken(data.token);
  localStorage.setItem(
    "empresaVisitada",
    JSON.stringify({
      id: empresa.id,
      name: empresa.name,
      // E-mail com que o cliente entra no CRM (o do usuário admin dele); o do
      // cadastro da empresa só entra se o servidor não mandar.
      email: data.emailLogin ?? empresa.email ?? null,
      origem: data.empresaOrigem ?? origem,
      edicao: data.edicao === true
    })
  );
  localStorage.setItem("companyId", String(empresa.id));
  window.location.href = "/tickets";
};

/**
 * Volta para a empresa do próprio super. O cookie de refresh é o dele, então o
 * `/auth/refresh_token` devolve exatamente o token que ele tinha antes.
 */
export const voltarDaVisita = async () => {
  const { data } = await api.post("/auth/refresh_token");
  encerrarVisitaLocal();
  guardarToken(data.token);
  window.location.href = "/settings";
};
