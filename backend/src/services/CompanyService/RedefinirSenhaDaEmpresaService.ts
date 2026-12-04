import { randomInt } from "crypto";
import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import User from "../../models/User";

// Sem 0/O, 1/l/I: a senha é ditada ou copiada para o cliente.
const ALFABETO = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const gerarSenhaTemporaria = (tamanho = 10): string =>
  Array.from({ length: tamanho }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");

/**
 * "Redefinir senha" em Configurações › Empresas (só super, 2026-12-04).
 *
 * A Empresa 1 nunca vê a senha que o cliente escolheu (só existe o hash). O que
 * ela pode é trocar a senha do admin da empresa por uma TEMPORÁRIA, mostrada uma
 * vez para ser enviada ao cliente; o próximo login dele cai no popup de troca
 * obrigatória.
 *
 * Sobe o `tokenVersion`: as sessões abertas desse usuário deixam de renovar —
 * se a senha foi redefinida por suspeita, quem estava dentro sai.
 */
const RedefinirSenhaDaEmpresaService = async (
  empresaId: number
): Promise<{ email: string; senha: string; nome: string }> => {
  const empresa = await Company.findByPk(empresaId, { attributes: ["id", "name"] });
  if (!empresa) throw new AppError("ERR_NO_COMPANY_FOUND", 404);

  const admin = await User.findOne({
    where: { companyId: empresaId, profile: "admin" },
    order: [["id", "ASC"]]
  });
  if (!admin) throw new AppError("Esta empresa não tem usuário admin.", 400);

  const senha = gerarSenhaTemporaria();
  await admin.update({
    password: senha,
    mustChangePassword: true,
    tokenVersion: (admin.tokenVersion || 0) + 1
  });

  return { email: admin.email, senha, nome: admin.name };
};

export default RedefinirSenhaDaEmpresaService;
