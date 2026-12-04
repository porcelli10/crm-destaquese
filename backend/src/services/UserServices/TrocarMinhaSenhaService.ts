import AppError from "../../errors/AppError";
import User from "../../models/User";

export const TAMANHO_MINIMO_DA_SENHA = 6;

interface Request {
  userId: number | string;
  novaSenha: unknown;
  senhaAtual?: unknown;
}

/**
 * A pessoa troca a PRÓPRIA senha (2026-12-04).
 *
 * - Com a troca obrigatória pendente (`mustChangePassword`, o primeiro acesso
 *   da empresa nova), a senha atual não é pedida: ela acabou de entrar com a
 *   senha padrão. Fora disso, a senha atual é obrigatória — senão um token
 *   roubado bastaria para tomar a conta.
 * - A nova não pode ser igual à atual: trocar pela senha padrão de novo
 *   desfaria o motivo da troca.
 * - Não mexe em `tokenVersion`: a sessão de quem trocou continua valendo.
 */
const TrocarMinhaSenhaService = async ({
  userId,
  novaSenha,
  senhaAtual
}: Request): Promise<void> => {
  const nova = typeof novaSenha === "string" ? novaSenha : "";
  if (nova.trim().length < TAMANHO_MINIMO_DA_SENHA) {
    throw new AppError(
      `A nova senha precisa ter pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.`,
      400
    );
  }

  const user = await User.findByPk(userId);
  if (!user) throw new AppError("ERR_NO_USER_FOUND", 404);

  if (!user.mustChangePassword) {
    const atual = typeof senhaAtual === "string" ? senhaAtual : "";
    if (!atual || !(await user.checkPassword(atual))) {
      throw new AppError("A senha atual não confere.", 400);
    }
  }

  if (await user.checkPassword(nova)) {
    throw new AppError("A nova senha precisa ser diferente da atual.", 400);
  }

  await user.update({ password: nova, mustChangePassword: false });
};

export default TrocarMinhaSenhaService;
