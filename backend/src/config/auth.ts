// Segredos de JWT são obrigatórios. Sem eles o app não deve subir: rodar com um
// fallback público (o antigo "mysecret") permitiria a qualquer um forjar tokens.
const secret = process.env.JWT_SECRET;
const refreshSecret = process.env.JWT_REFRESH_SECRET;

if (!secret || !refreshSecret) {
  throw new Error(
    "JWT_SECRET e JWT_REFRESH_SECRET são obrigatórios (variáveis de ambiente ausentes)."
  );
}

export default {
  secret,
  expiresIn: "15m",
  refreshSecret,
  refreshExpiresIn: "7d"
};
