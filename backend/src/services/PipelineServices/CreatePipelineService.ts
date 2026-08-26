import AppError from "../../errors/AppError";
import Pipeline from "../../models/Pipeline";

interface Request {
  companyId: number;
  name: string;
}

// "Vendas", "vendas " e "VENDAS" são o mesmo funil para quem lê o seletor.
// Acento conta, mesma régua dos motivos de finalização: "Pós-venda" e
// "Pos-venda" aparecem diferentes na tela, e tratá-los como iguais esconderia
// um funil que o admin acha que criou.
export const mesmoNome = (a: string, b: string): boolean =>
  (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();

/**
 * Nome vazio não vira funil, e nome repetido também não: dois quadros com o
 * mesmo nome no seletor não são distinguíveis.
 *
 * A comparação é em memória e não por `iLike` porque `%` e `_` são curinga no
 * SQL — um funil chamado "50% à vista" casaria com meia lista. São dois ou três
 * por empresa; carregá-los não custa nada.
 *
 * O índice único do banco é a trava final: dois cliques simultâneos passariam
 * os dois por esta consulta.
 */
const CreatePipelineService = async ({
  companyId,
  name
}: Request): Promise<Pipeline> => {
  const nome = (name || "").trim();
  if (!nome) throw new AppError("ERR_PIPELINE_NAME_REQUIRED");

  const existentes = await Pipeline.findAll({ where: { companyId } });
  if (existentes.some(p => mesmoNome(p.name, nome))) {
    throw new AppError("ERR_PIPELINE_DUPLICATED");
  }

  // O novo entra no FIM. Sem gravar posição, todos nasceriam em 0 e o padrão da
  // empresa — que é o primeiro da ordem — passaria a ser decidido pelo id, ou
  // seja, mudaria sozinho conforme alguém criasse funis.
  const ultima = existentes.reduce(
    (maior, p) => Math.max(maior, Number(p.position) || 0),
    0
  );

  return Pipeline.create({
    companyId,
    name: nome,
    position: existentes.length ? ultima + 1 : 0
  } as any);
};

export default CreatePipelineService;
