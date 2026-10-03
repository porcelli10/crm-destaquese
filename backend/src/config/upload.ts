import path from "path";
import multer from "multer";
import fs from "fs";
import AppError from "../errors/AppError";

const publicFolder = path.resolve(__dirname, "..", "..", "public");

// Subpastas que o frontend usa. `typeArch` e `fileId` vêm do body: sem esta
// lista, "../../" escapava de public/ e gravava em qualquer lugar do container.
const PASTAS_PERMITIDAS = ["fileList", "quickMessage", "announcements"];

// /public é servido sem login na origem da API: página enviada por um
// atendente rodaria script ali.
const EXTENSOES_BLOQUEADAS = [".html", ".htm", ".xhtml", ".shtml", ".php"];

const nomeSeguro = (originalname: string): string =>
  path.basename(originalname.replace(/\\/g, "/")).replace(/ /g, "_");

export default {
  directory: publicFolder,
  fileFilter(req: any, file: any, cb: any) {
    const extensao = path.extname(file.originalname || "").toLowerCase();
    if (EXTENSOES_BLOQUEADAS.includes(extensao)) {
      return cb(new AppError("ERR_FILE_TYPE_NOT_ALLOWED", 400));
    }
    return cb(null, true);
  },
  storage: multer.diskStorage({
    destination: async function (req, file, cb) {

      const { typeArch, fileId } = req.body;

      let folder;

      if (typeArch) {
        if (
          !PASTAS_PERMITIDAS.includes(typeArch) ||
          (fileId && !/^\d+$/.test(String(fileId)))
        ) {
          return cb(new AppError("ERR_INVALID_UPLOAD_TARGET", 400) as any, "");
        }
        folder =
          typeArch === "announcements"
            ? path.resolve(publicFolder, typeArch)
            : path.resolve(publicFolder, typeArch, fileId ? String(fileId) : "");
      }
      else
      {
        folder =  path.resolve(publicFolder)
      }

      if (!fs.existsSync(folder)) {
        fs.mkdirSync(folder,  { recursive: true })
        fs.chmodSync(folder, 0o777)
      }
      return cb(null, folder);
    },
    filename(req, file, cb) {
      const { typeArch } = req.body;

      // `fileList` mora numa pasta por id e mantém o nome original. Os demais
      // ganham o carimbo de tempo — inclusive `quickMessage`, que divide UMA
      // pasta entre todas as empresas: sem ele, dois clientes subindo
      // "tabela.pdf" sobrescreviam o arquivo um do outro.
      const fileName = typeArch === "fileList" ? nomeSeguro(file.originalname) : new Date().getTime() + '_' + nomeSeguro(file.originalname);
      return cb(null, fileName);
    }
  })
};
