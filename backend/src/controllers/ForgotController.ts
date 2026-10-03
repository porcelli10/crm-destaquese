import { v4 as uuid } from "uuid";
import { Request, Response } from "express";
import SendMail from "../services/ForgotPassWordServices/SendMail";
import ResetPassword from "../services/ResetPasswordService/ResetPassword";
type IndexQuery = { email?: string; token?: string; password?: string };
export const store = async (req: Request, res: Response): Promise<Response> => {
  const { email } = req.params as IndexQuery;
  const TokenSenha = uuid();
  const forgotPassword = await SendMail(email, TokenSenha);
  if (!forgotPassword) {
     return res.status(200).json({ message: "E-mail enviado com sucesso" });
  }
  return res.status(404).json({ error: "E-mail enviado com sucesso" });
};
export const resetPasswords = async (
  req: Request,
  res: Response
): Promise<Response> => {
  // Os dados vêm no CORPO. Na URL (a forma antiga, ainda aceita para o painel
  // que estiver aberto em cache) a senha nova ficava gravada em todo log de
  // acesso pelo caminho.
  const corpo = (req.body || {}) as IndexQuery;
  const email = corpo.email || req.params.email;
  const token = corpo.token || req.params.token;
  const password = corpo.password || req.params.password;
  if (!email || !token || !password) {
    return res.status(400).json({ error: "Dados incompletos" });
  }
  const resetPassword = await ResetPassword(email, token, password);
  if (!resetPassword) {
    return res.status(200).json({ message: "Senha redefinida com sucesso" });
  }
  return res.status(404).json({ error: "Verifique o Token informado" });
};
