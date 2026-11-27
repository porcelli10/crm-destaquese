/*
 * Cria um comunicado do sistema PENDENTE na Empresa 1, para alguém de lá
 * aprovar (ou recusar) na tela Comunicados.
 *
 *   node dist/scripts/criarComunicado.js /tmp/comunicado.json
 *
 * O JSON: { "title": "...", "text": "...", "ctaLabel": "Ver agora",
 *           "ctaUrl": "/kanban", "onlyAdmins": false, "companyIds": null }
 *
 * É o passo do deploy: toda funcionalidade que o cliente precisa entender
 * ganha um rascunho aqui. Nada chega aos clientes sem a aprovação.
 */
import "../bootstrap";
import fs from "fs";
import sequelize from "../database";
import { criarComunicado } from "../services/AnnouncementService/ComunicadoService";

const main = async () => {
  const arquivo = process.argv[2];
  if (!arquivo || !fs.existsSync(arquivo)) {
    console.error("Uso: node dist/scripts/criarComunicado.js <arquivo.json>");
    process.exit(1);
  }
  try {
    const corpo = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    const registro = await criarComunicado(corpo);
    console.log(`Comunicado #${registro.id} criado, aguardando aprovação: ${registro.title}`);
    await sequelize.close();
    process.exit(0);
  } catch (err: any) {
    console.error("Falhou:", err?.message || err);
    await sequelize.close();
    process.exit(1);
  }
};

main();
