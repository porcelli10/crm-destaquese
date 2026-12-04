import Queue from "../models/Queue";
import Company from "../models/Company";
import User from "../models/User";
import Setting from "../models/Setting";

interface SerializedUser {
  id: number;
  name: string;
  email: string;
  profile: string;
  companyId: number;
  company: Company | null;
  super: boolean;
  queues: Queue[];
  allTicket: string;
  verTodasConversas: boolean;
  profilePicUrl: string | null;
  mustChangePassword: boolean;
}

export const SerializeUser = async (user: User): Promise<SerializedUser> => {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    profile: user.profile,
    companyId: user.companyId,
    company: user.company,
    super: user.super,
    queues: user.queues,
    allTicket: user.allTicket,
    verTodasConversas: user.verTodasConversas === true,
    // Sem isto o atendente abre o painel sem a PRÓPRIA foto: a barra superior
    // e o modal de Perfil leem o usuário da sessão, não uma consulta à API.
    profilePicUrl: user.profilePicUrl,
    // O painel abre o popup de troca de senha (primeiro acesso da empresa).
    mustChangePassword: user.mustChangePassword === true
  };
};
