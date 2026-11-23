import axios from "axios";
import { mensagemDeServidorIndisponivel } from "../helpers/servidorIndisponivel";

const api = axios.create({
	baseURL: process.env.REACT_APP_BACKEND_URL,
	withCredentials: true,
});

export const openApi = axios.create({
	baseURL: process.env.REACT_APP_BACKEND_URL
});

/*
 * Servidor fora do ar (deploy, queda): troca o texto do axios em inglês
 * ("Request failed with status code 502", "Network Error") pela mensagem em
 * português. É o PRIMEIRO interceptador registrado, então quem vem depois (o
 * do useAuth) e toda tela que mostra `err.message` já recebem o texto novo.
 */
const traduzirServidorIndisponivel = error => {
  const mensagem = mensagemDeServidorIndisponivel(error);
  if (mensagem) {
    error.message = mensagem;
    error.servidorIndisponivel = true;
  }
  return Promise.reject(error);
};
api.interceptors.response.use(r => r, traduzirServidorIndisponivel);
openApi.interceptors.response.use(r => r, traduzirServidorIndisponivel);

export default api;
