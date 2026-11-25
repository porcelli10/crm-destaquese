import * as Yup from "yup";
import { aparelhoDoAtendente } from "../../helpers/ligacaoPeloCrm";

import AppError from "../../errors/AppError";
import { percentualAceitavel, percentualValido } from "../../helpers/comissaoDaVenda";
import { baseValida } from "../../helpers/comissaoDoTecnico";
import { nasceSuperAdmin } from "../../helpers/empresaDaPlataforma";
import { SerializeUser } from "../../helpers/SerializeUser";
import User from "../../models/User";

interface Request {
  email: string;
  password: string;
  name: string;
  queueIds?: number[];
  companyId?: number;
  profile?: string;
  whatsappId?: number;
  allTicket?:string;
  commissionRate?: number | string | null;
  /** % e base da comissão do técnico na O.S.; vazio = usa o padrão da empresa */
  technicianCommissionRate?: number | string | null;
  technicianCommissionBase?: string | null;
  /** ramal ou celular para ligar pelo CRM; vazio = não liga */
  voipPhone?: string | null;
  /** vê os atendimentos da empresa inteira (só faz diferença no perfil user) */
  verTodasConversas?: boolean;
  /**
   * Quem está criando já é super-admin? Decide, junto da empresa, se o novo
   * usuário nasce super — ver `helpers/empresaDaPlataforma`. Ausente vale
   * `false`: é o caso do `POST /auth/signup`, que não tem usuário por trás.
   */
  criadoPorSuper?: boolean;
}

interface Response {
  email: string;
  name: string;
  id: number;
  profile: string;
}

const CreateUserService = async ({
  email,
  password,
  name,
  queueIds = [],
  companyId,
  profile = "admin",
  whatsappId,
  allTicket,
  commissionRate,
  technicianCommissionRate,
  technicianCommissionBase,
  voipPhone,
  verTodasConversas = false,
  criadoPorSuper = false
}: Request): Promise<Response> => {
  if (!percentualAceitavel(commissionRate) || !percentualAceitavel(technicianCommissionRate)) {
    throw new AppError("A comissão deve ser um percentual entre 0 e 100.", 400);
  }

  const celular = aparelhoDoAtendente(voipPhone);
  if (celular === false) {
    throw new AppError(
      "Ramal ou celular para ligações inválido. Informe o ramal (ex.: 1001) ou o celular com DDD.",
      400
    );
  }

  /*
   * O teto de usuários por plano saiu em 2026-08-17, com a aposentadoria do
   * controle de assinatura dentro do CRM. Ele lia `company.plan.users` — e a
   * empresa cadastrada sem plano, que passou a ser o normal, quebrava aqui
   * antes mesmo da validação, com "cannot read property users of null".
   */

  const schema = Yup.object().shape({
    name: Yup.string().required().min(2),
    email: Yup.string()
      .email()
      .required()
      .test(
        "Check-email",
        "An user with this email already exists.",
        async value => {
          if (!value) return false;
          const emailExists = await User.findOne({
            where: { email: value }
          });
          return !emailExists;
        }
      ),
    password: Yup.string().required().min(5)
  });

  try {
    await schema.validate({ email, password, name });
  } catch (err) {
    throw new AppError(err.message);
  }

  const user = await User.create(
    {
      email,
      password,
      name,
      companyId,
      profile,
      /*
       * Explícito, e não deixado no default `false` da coluna: é este campo
       * que dá acesso entre empresas, e ler a linha do `create` tem de
       * responder de onde ele veio.
       */
      super: nasceSuperAdmin(companyId, criadoPorSuper),
      whatsappId: whatsappId || null,
	  allTicket,
      commissionRate: percentualValido(commissionRate),
      technicianCommissionRate: percentualValido(technicianCommissionRate),
      technicianCommissionBase: baseValida(technicianCommissionBase),
      voipPhone: celular || null,
      verTodasConversas: verTodasConversas === true
    },
    { include: ["queues", "company"] }
  );

  await user.$set("queues", queueIds);

  await user.reload();

  const serializedUser = SerializeUser(user);

  return serializedUser;
};

export default CreateUserService;
