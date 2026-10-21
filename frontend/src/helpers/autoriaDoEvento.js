/*
 * Quem fez um acontecimento da linha do tempo do atendimento. Uma régua só,
 * usada pelo histórico do card (Kanban) e pelo marcador na conversa.
 */
import PersonOutlineIcon from "@material-ui/icons/PersonOutline";
import OfflineBoltOutlinedIcon from "@material-ui/icons/OfflineBoltOutlined";
import AndroidOutlinedIcon from "@material-ui/icons/AndroidOutlined";
import SmartphoneOutlinedIcon from "@material-ui/icons/SmartphoneOutlined";
import CodeOutlinedIcon from "@material-ui/icons/CodeOutlined";
import SettingsOutlinedIcon from "@material-ui/icons/SettingsOutlined";

/**
 * Quem fez cada movimentação, com o ícone que a linha mostra. A automação usa
 * o raio, o mesmo do cabeçalho da coluna no Kanban.
 */
export const AUTORIA = {
  atendente: { Icone: PersonOutlineIcon, rotulo: "Atendente", curto: "atendente" },
  automacao: { Icone: OfflineBoltOutlinedIcon, rotulo: "Automação", curto: "automação" },
  agente: { Icone: AndroidOutlinedIcon, rotulo: "Agente de IA", curto: "agente de IA" },
  celular: { Icone: SmartphoneOutlinedIcon, rotulo: "Pelo celular", curto: "pelo celular" },
  api: { Icone: CodeOutlinedIcon, rotulo: "API externa (agente de IA, site ou n8n)", curto: "API" },
  sistema: { Icone: SettingsOutlinedIcon, rotulo: "Sistema", curto: "sistema" },
};

/**
 * De quem é o evento da linha do tempo. Pessoa vinculada vence tudo; sem ela,
 * o `via` do payload diz o meio. Troca de coluna sem pessoa e sem `via` é
 * anterior a 21/10/2026 ou de um caminho interno (valor, roleta) — "sistema".
 */
export const autoriaDoEvento = (e) => {
  if (e.user?.name || e.userId) return "atendente";
  const via = e.payload?.via;
  if (via === "automation") return "automacao";
  if (via === "api") return "api";
  if (via === "ai") return "agente";
  if (via === "phone") return "celular";
  return "sistema";
};

