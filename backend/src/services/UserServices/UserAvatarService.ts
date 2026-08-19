import fs from "fs";
import path from "path";
import User from "../../models/User";
import AppError from "../../errors/AppError";

/**
 * Foto do atendente.
 *
 * A pasta é a RAIZ de `public/`, a mesma do resto dos anexos — é ela que está
 * no bind mount `/opt/crm-destaquese-media:/app/public` e, portanto, a única
 * que sobrevive a um `service update --force`. Subpasta não quebraria o
 * download aqui (a foto não passa pelos senders), mas fica na raiz pelo mesmo
 * motivo que tudo o mais: uma pasta só para fazer backup.
 */
const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

/**
 * O navegador é quem renderiza, então webp entra — ao contrário da logo da
 * O.S., onde a lista é curta porque o PDFKit só desenha PNG e JPEG.
 */
const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp"
};

/**
 * 512 KB, e aqui o teto pesa mais do que na logo da O.S.
 *
 * **A imagem `node:20-alpine` não tem `sharp`** (ver CLAUDE.md), então o que
 * for gravado é servido exatamente como chegou — e a foto do atendente é
 * baixada por todo mundo que abre a lista de atendimentos, não uma vez num
 * PDF. Uma foto de celular de 4 MB viraria 4 MB no carregamento de cada
 * painel.
 *
 * Por isso quem redimensiona é o NAVEGADOR, antes de enviar
 * (`frontend/src/helpers/redimensionarImagem.js`, 256px): é o único lugar do
 * caminho onde existe um decodificador de imagem. Este teto é a rede de
 * segurança para quem chamar a rota direto — e é folgado de propósito, porque
 * 256x256 sai com algumas dezenas de KB.
 */
const MAX_BYTES = 512 * 1024;

const apagarArquivo = (nomeDoArquivo?: string | null) => {
  if (!nomeDoArquivo) return;
  const caminho = path.resolve(publicFolder, path.basename(nomeDoArquivo));
  try {
    if (fs.existsSync(caminho)) fs.unlinkSync(caminho);
  } catch (err) {
    // Arquivo órfão não justifica derrubar a operação: a coluna já aponta para
    // a foto nova, e o que ficou para trás é lixo em disco, não erro de uso.
  }
};

interface Autor {
  id: number;
  companyId: number;
  profile: string;
}

/**
 * Quem pode mexer na foto de quem.
 *
 * Cada atendente troca a **própria** foto (o modal de Perfil, no menu da barra
 * superior, é o mesmo `UserModal` da tela de Usuários), e o admin troca a de
 * qualquer pessoa **da própria empresa**. Deixar só o admin transformaria uma
 * tarefa cosmética num pedido — e a foto nunca seria posta.
 *
 * O `companyId` é lido do usuário-alvo NO BANCO, nunca do que o chamador
 * mandou: é a mesma regra do `UpdateUserService`, e é o que impede um admin de
 * uma empresa de mexer no cadastro de outra.
 */
const carregarAlvo = async (userId: string | number, autor: Autor) => {
  const alvo = await User.findByPk(userId);

  if (!alvo) {
    throw new AppError("ERR_NO_USER_FOUND", 404);
  }

  const ehOProprio = Number(alvo.id) === Number(autor.id);
  const ehAdminDaMesmaEmpresa =
    autor.profile === "admin" &&
    Number(alvo.companyId) === Number(autor.companyId);

  if (!ehOProprio && !ehAdminDaMesmaEmpresa) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return alvo;
};

export const SalvarFotoDoUsuarioService = async (
  userId: string | number,
  file: Express.Multer.File,
  autor: Autor
): Promise<{ profilePicUrl: string | null }> => {
  // A permissão é conferida ANTES de mexer em arquivo: sem isso, uma recusa
  // deixaria o upload do multer largado em `public/`.
  const alvo = await carregarAlvo(userId, autor);

  if (!file) {
    throw new AppError("ERR_NO_FILE_UPLOADED", 400);
  }

  const limpar = () => {
    try {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch (err) {
      /* nada a fazer */
    }
  };

  const ext = ALLOWED[file.mimetype];
  if (!ext) {
    limpar();
    throw new AppError("ERR_AVATAR_INVALID_TYPE", 400);
  }

  if (file.size > MAX_BYTES) {
    limpar();
    throw new AppError("ERR_AVATAR_TOO_LARGE", 400);
  }

  // Nome próprio, com o id do usuário no prefixo: o multer usa o nome ORIGINAL
  // do arquivo, e dois atendentes subindo "foto.jpg" sobrescreveriam um ao
  // outro — a foto de um apareceria no ticket do outro. O timestamp existe
  // para o navegador não servir a imagem antiga do cache depois da troca.
  const nomeDoArquivo = `avatar-${alvo.id}-${Date.now()}.${ext}`;
  fs.renameSync(file.path, path.resolve(publicFolder, nomeDoArquivo));

  const anterior = alvo.getDataValue("profilePicUrl");

  await alvo.update({ profilePicUrl: nomeDoArquivo });

  // Só depois de gravar: se a atualização falhasse, ter apagado antes deixaria
  // o usuário sem foto nenhuma, com a coluna ainda apontando para o vazio.
  apagarArquivo(anterior);

  return { profilePicUrl: alvo.profilePicUrl };
};

export const RemoverFotoDoUsuarioService = async (
  userId: string | number,
  autor: Autor
): Promise<void> => {
  const alvo = await carregarAlvo(userId, autor);

  const anterior = alvo.getDataValue("profilePicUrl");
  if (!anterior) return;

  await alvo.update({ profilePicUrl: null });
  apagarArquivo(anterior);
};
