import AppError from "../../errors/AppError";
import Roulette from "../../models/Roulette";
import RoulettePrize from "../../models/RoulettePrize";
import Company from "../../models/Company";
import { fatiaDisponivel, fatiasVisiveis } from "../../helpers/sorteioDaRoleta";
import {
  deveMostrarAvaliacao,
  normalizarUrlDeAvaliacao
} from "../../helpers/avaliacaoDoGoogle";

interface FatiaPublica {
  id: number;
  label: string;
  color: string;
  /** Já acabou. A fatia continua desenhada, mas a roda não para nela. */
  esgotado: boolean;
}

export interface RoletaPublica {
  title: string;
  subtitle: string | null;
  consentText: string | null;
  primaryColor: string;
  requireEmail: boolean;
  /**
   * Para onde o botão "Avaliar no Google" leva, ou `null` quando o passo não
   * vale para esta campanha.
   *
   * Sai já NORMALIZADO e só quando o interruptor está ligado E há link: quem
   * decide se o passo existe é o servidor, não a página. Assim o link colado
   * sem `https://` funciona, e um interruptor ligado sem destino simplesmente
   * não produz o passo — em vez de pôr um botão morto na frente do cadastro.
   */
  googleReviewUrl: string | null;
  /** Segundos até a pergunta "conseguiu avaliar?". Só importa com URL. */
  googleReviewWaitSeconds: number;
  empresa: string;
  prizes: FatiaPublica[];
}

/**
 * O que a página pública da roleta recebe.
 *
 * ## Montada por INCLUSÃO, campo a campo
 *
 * Devolver o registro e apagar dois campos é como o vazamento acontece: alguém
 * acrescenta uma coluna no model meses depois e ela sai pela rota pública sem
 * ninguém notar. Mesma decisão do `PublicServiceOrderService`.
 *
 * Ficam de fora, com motivo:
 *
 * - **`weight`** — é a chance de cada prêmio. Publicá-lo põe na página, à
 *   vista, que o fone sai 1 vez em 200. Não é segredo por vergonha: é que a
 *   página pública não é o lugar de negociar a promoção, e o número fora de
 *   contexto vira reclamação no balcão.
 * - **`stock` e `stockUsed`** — quantos brindes a loja ainda tem é informação
 *   de dentro. Sai só o booleano `esgotado`, que é o que a roda precisa.
 * - **`token`, `tagId`, `whatsappId`, `cooldownHours`** — configuração. O
 *   `whatsappMessage` também não sai: quem monta o `wa.me` é o servidor,
 *   depois do giro, com o cupom real dentro.
 * - **`googleReviewEnabled`** — o interruptor em si não diz nada à página. Ela
 *   precisa saber se HÁ passo, e isso é o interruptor mais o link: sai um
 *   campo só, já resolvido.
 *
 * O nome da EMPRESA sai, e é o único dado dela: sem ele a página não diz de
 * qual loja é a promoção, e um QR code colado numa parede precisa se
 * identificar sozinho.
 */
const ShowPublicRouletteService = async (
  token: string
): Promise<RoletaPublica> => {
  const roleta = await Roulette.findOne({
    where: { token, active: true },
    include: [
      { model: RoulettePrize, as: "prizes" },
      { model: Company, as: "company", attributes: ["name"] }
    ]
  });

  /*
   * Token errado e roleta desativada respondem a MESMA coisa. Diferenciar
   * contaria a quem tenta adivinhar se chegou perto — mesma regra da O.S.
   * pública.
   */
  if (!roleta) throw new AppError("ERR_ROULETTE_NOT_FOUND", 404);

  /*
   * A MESMA lista que o giro usa para calcular o índice em que a roda para.
   * Duas ordenações fariam a animação apontar para um prêmio e o cupom dizer
   * outro — sem erro em lugar nenhum.
   */
  const prizes = fatiasVisiveis(roleta.prizes || [])
    .map(p => ({
      id: p.id,
      label: p.label,
      color: p.color,
      esgotado: !p.isLose && !fatiaDisponivel(p)
    }));

  return {
    title: roleta.title,
    subtitle: roleta.subtitle,
    consentText: roleta.consentText,
    primaryColor: roleta.primaryColor,
    requireEmail: roleta.requireEmail,
    googleReviewUrl: deveMostrarAvaliacao(roleta)
      ? normalizarUrlDeAvaliacao(roleta.googleReviewUrl)
      : null,
    googleReviewWaitSeconds: Math.max(
      0,
      Number(roleta.googleReviewWaitSeconds ?? 30) || 0
    ),
    empresa: (roleta as any).company?.name || "",
    prizes
  };
};

export default ShowPublicRouletteService;
