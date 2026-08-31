import { diaCivil } from "./periodoDoRelatorio";

/**
 * A régua de cobrança: quem é cobrado, por qual etapa, e quando.
 *
 * Helper PURO, sem model e sem banco, pelo mesmo motivo do
 * `mensagemDeCobranca` e do `planejarSincronizacao`: a decisão de mandar
 * cobrança para um cliente é a parte cara de errar, e ela precisa ser testável
 * sem subir nada. O serviço ao lado só busca, chama isto, e grava.
 */

export const CHAVE_REGUA_LIGADA = "chargeRuleEnabled";
export const CHAVE_TETO_POR_RODADA = "chargeRuleBatchLimit";
export const CHAVE_MAX_ATRASO = "chargeRuleMaxOverdueDays";

/**
 * Quantas cobranças a régua manda por rodada, por empresa.
 *
 * Não é medo de escala: é o custo de uma primeira configuração errada. Uma
 * loja que ligue a régua com 400 títulos vencidos dispararia 400 conversas
 * iniciadas pela empresa de uma vez — cada uma cobrada pela Meta — antes de
 * alguém conseguir desligar. Com teto, o estrago do primeiro engano cabe em 50
 * e a rodada seguinte é dez minutos depois.
 */
export const TETO_PADRAO_POR_RODADA = 50;

/**
 * Não cobra o que venceu há mais de isto.
 *
 * A guarda existe para o dia em que a régua é LIGADA, não para o dia a dia.
 * Uma loja que importe o contas a receber histórico tem títulos de meses
 * atrás; sem teto de idade, ligar o interruptor mandaria cobrança para gente
 * que já pagou por fora, que já foi negativada, ou que nem é mais cliente — e
 * essa mensagem não se desfaz.
 *
 * 90 dias porque é o horizonte em que uma cobrança por WhatsApp ainda é
 * cobrança e não constrangimento. Configurável por empresa.
 */
export const MAX_DIAS_DE_ATRASO_PADRAO = 90;

/**
 * A régua não cobra de novo o que foi cobrado nas últimas 24 horas.
 *
 * Cobre o caso real: o atendente combina o pagamento na conversa e manda a
 * cobrança à mão, e três horas depois a etapa de D+7 vence e o job manda outra.
 * O cliente recebe duas cobranças do mesmo valor no mesmo dia, uma delas
 * contradizendo o que acabou de ser combinado.
 */
export const HORAS_ENTRE_COBRANCAS = 24;

export interface EtapaDaRegua {
  id?: number;
  name: string;
  /** Negativo = antes do vencimento; positivo = depois. */
  offsetDays: number;
  active?: boolean;
  channels?: { email?: boolean; whatsapp?: boolean; sms?: boolean };
  cascade?: boolean;
  message?: string | null;
  templateName?: string | null;
  templateLanguage?: string | null;
}

/**
 * O modelo que o botão "Usar régua sugerida" cria.
 *
 * Existe pela mesma razão dos modelos de pipeline do Kanban e dos motivos de
 * finalização sugeridos: sem ele, cada loja digita as mesmas quatro etapas à
 * mão — e, pior, decide sozinha os prazos, que é justamente a parte em que um
 * palpite ruim custa cliente.
 *
 * Os canais seguem o custo: o lembrete antes do vencimento sai só por e-mail,
 * o WhatsApp entra no dia, e o SMS só no atraso longo — quando já vale pagar
 * para alcançar quem não abriu as outras duas.
 */
export const ETAPAS_SUGERIDAS: EtapaDaRegua[] = [
  {
    name: "Lembrete 3 dias antes",
    offsetDays: -3,
    channels: { email: true, whatsapp: false, sms: false },
    cascade: true
  },
  {
    name: "No dia do vencimento",
    offsetDays: 0,
    channels: { email: true, whatsapp: true, sms: false },
    cascade: true
  },
  {
    name: "3 dias em atraso",
    offsetDays: 3,
    channels: { email: true, whatsapp: true, sms: false },
    cascade: true
  },
  {
    name: "15 dias em atraso",
    offsetDays: 15,
    channels: { email: true, whatsapp: true, sms: true },
    cascade: true
  }
];

/**
 * Dias entre o vencimento e hoje. Positivo = vencido.
 *
 * ## As DUAS pontas precisam do mesmo cuidado com fuso, e por motivos diferentes
 *
 * **O vencimento** é `DATEONLY` ("2026-08-06"), e `new Date("2026-08-06")` é
 * meia-noite **UTC**: lido pelo fuso local num servidor a oeste, vira dia 5.
 * Por isso ele é partido na mão, sem passar por `Date`.
 *
 * **O "hoje"** é a ponta que a primeira versão disto errou, e o teste pegou.
 * Usar `hoje.getDate()` lê o dia no fuso do PROCESSO — que em produção é UTC,
 * porque o container roda assim. Entre 21:00 e a meia-noite do Brasil, o UTC
 * já está no dia seguinte, e a régua dispararia a cobrança **um dia cedo, todo
 * dia**, nas horas mais movimentadas — sem erro em lugar nenhum.
 *
 * Quem resolve isso é o `diaCivil` do `periodoDoRelatorio`, que já existia
 * pelo mesmo motivo. Reusar é o ponto: duas réguas de fuso divergiriam
 * exatamente nas três horas em que o defeito aparece.
 */
export const diferencaEmDias = (
  vencimento: unknown,
  hoje = new Date()
): number | null => {
  if (!vencimento) return null;

  const texto =
    vencimento instanceof Date
      ? vencimento.toISOString().slice(0, 10)
      : String(vencimento).slice(0, 10);

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return null;

  const venc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

  const h = /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaCivil(hoje.getTime()));
  if (!h) return null;

  const agora = Date.UTC(Number(h[1]), Number(h[2]) - 1, Number(h[3]));

  return Math.floor((agora - venc) / 86400000);
};

/** Canais normalizados, com o padrão por baixo. */
export const canaisDaEtapa = (
  etapa: EtapaDaRegua
): { email: boolean; whatsapp: boolean; sms: boolean } => ({
  email: Boolean(etapa.channels?.email),
  whatsapp: Boolean(etapa.channels?.whatsapp),
  sms: Boolean(etapa.channels?.sms)
});

export const temAlgumCanal = (etapa: EtapaDaRegua): boolean => {
  const c = canaisDaEtapa(etapa);
  return c.email || c.whatsapp || c.sms;
};

/**
 * Qual etapa vale para este lançamento AGORA. `null` = nenhuma.
 *
 * ## A regra é "a mais avançada ainda não disparada", e não "a do dia exato"
 *
 * Casar o dia exato (`diff === offsetDays`) seria o reflexo natural, e ele
 * **perde cobrança em silêncio**: bastou o job não rodar naquele dia — um
 * deploy, uma queda do Redis, a fila parada — para aquela etapa nunca mais
 * valer para aquele título, porque amanhã o `diff` já é outro.
 *
 * Casar `diff >= offsetDays` e disparar TODAS as elegíveis é pior ainda: uma
 * loja que cadastre um título vencido há 20 dias receberia as quatro etapas de
 * uma vez, quatro mensagens no mesmo minuto para o mesmo cliente.
 *
 * Pegando a **mais avançada elegível que ainda não saiu**, os dois casos se
 * resolvem sozinhos: o dia perdido é recuperado no dia seguinte, e o título
 * atrasado recebe uma cobrança só — a que corresponde ao estado dele.
 */
export const etapaAplicavel = ({
  etapas,
  diasDesdeVencimento,
  offsetsJaDisparados
}: {
  etapas: EtapaDaRegua[];
  diasDesdeVencimento: number;
  offsetsJaDisparados: number[];
}): EtapaDaRegua | null => {
  const jaSaiu = new Set(offsetsJaDisparados);

  const elegiveis = etapas
    .filter(e => e.active !== false)
    .filter(e => temAlgumCanal(e))
    .filter(e => e.offsetDays <= diasDesdeVencimento)
    .filter(e => !jaSaiu.has(e.offsetDays))
    // Da mais avançada para a menos: a primeira já é a resposta.
    .sort((a, b) => b.offsetDays - a.offsetDays);

  return elegiveis[0] || null;
};

export type MotivoDePular =
  | "sem_vencimento"
  | "sem_contato"
  | "ja_pago"
  | "nao_e_receita"
  | "atraso_demais"
  | "cobrado_ha_pouco"
  | "nenhuma_etapa";

/** O lançamento, reduzido ao que a decisão precisa. */
export interface LancamentoParaRegua {
  id: number;
  type: string;
  dueDate?: string | null;
  paidAt?: string | null;
  contactId?: number | null;
  lastChargedAt?: Date | string | null;
}

export interface DecisaoDaRegua {
  cobrar: boolean;
  etapa?: EtapaDaRegua;
  diasDesdeVencimento?: number;
  motivo?: MotivoDePular;
}

/**
 * Decide UM lançamento. É a função que o job chama num laço.
 *
 * A ordem das guardas é do mais barato e mais definitivo para o menos: o que
 * nunca poderia ser cobrado sai antes do que depende de olhar a régua.
 */
export const decidirCobranca = ({
  lancamento,
  etapas,
  offsetsJaDisparados,
  maxDiasDeAtraso = MAX_DIAS_DE_ATRASO_PADRAO,
  hoje = new Date()
}: {
  lancamento: LancamentoParaRegua;
  etapas: EtapaDaRegua[];
  offsetsJaDisparados: number[];
  maxDiasDeAtraso?: number;
  hoje?: Date;
}): DecisaoDaRegua => {
  if (lancamento.type !== "receita") {
    return { cobrar: false, motivo: "nao_e_receita" };
  }

  /*
   * Já pago sai primeiro, e é a guarda mais importante daqui: cobrar quem já
   * pagou manda a pessoa pagar duas vezes, e nenhuma outra falha deste módulo
   * custa isso.
   */
  if (lancamento.paidAt) return { cobrar: false, motivo: "ja_pago" };

  /*
   * Sem contato não há para quem mandar. Medido em 2026-08-31: **0 dos 136**
   * lançamentos da base tinham cliente vinculado — então este é hoje o motivo
   * que mais aparece, e por isso ele é um motivo nomeado e não um silêncio. É
   * o número que a tela precisa mostrar para a loja saber o que fazer.
   */
  if (!lancamento.contactId) return { cobrar: false, motivo: "sem_contato" };

  const diff = diferencaEmDias(lancamento.dueDate, hoje);

  if (diff === null) return { cobrar: false, motivo: "sem_vencimento" };

  if (diff > maxDiasDeAtraso) {
    return { cobrar: false, diasDesdeVencimento: diff, motivo: "atraso_demais" };
  }

  if (cobradoHaPouco(lancamento.lastChargedAt, hoje)) {
    return { cobrar: false, diasDesdeVencimento: diff, motivo: "cobrado_ha_pouco" };
  }

  const etapa = etapaAplicavel({
    etapas,
    diasDesdeVencimento: diff,
    offsetsJaDisparados
  });

  if (!etapa) {
    return { cobrar: false, diasDesdeVencimento: diff, motivo: "nenhuma_etapa" };
  }

  return { cobrar: true, etapa, diasDesdeVencimento: diff };
};

export const cobradoHaPouco = (
  lastChargedAt: Date | string | null | undefined,
  hoje = new Date()
): boolean => {
  if (!lastChargedAt) return false;

  const quando = new Date(lastChargedAt).getTime();
  if (!Number.isFinite(quando)) return false;

  return hoje.getTime() - quando < HORAS_ENTRE_COBRANCAS * 3600000;
};

/**
 * Valida a régua inteira ANTES de gravar.
 *
 * Devolve a lista de problemas em vez de lançar no primeiro: a tela grava a
 * régua toda de uma vez, e apontar um erro por vez faria a pessoa salvar
 * quatro vezes para descobrir os quatro. Mesma decisão do `AutomationWebhooks`,
 * que valida tudo antes de apagar.
 */
export const validarEtapas = (etapas: EtapaDaRegua[]): string[] => {
  const erros: string[] = [];
  const vistos = new Map<number, number>();

  etapas.forEach((etapa, i) => {
    const onde = `Etapa ${i + 1}`;

    if (!String(etapa.name || "").trim()) {
      erros.push(`${onde}: dê um nome à etapa.`);
    }

    if (!Number.isInteger(Number(etapa.offsetDays))) {
      erros.push(`${onde}: o prazo precisa ser um número inteiro de dias.`);
    }

    if (!temAlgumCanal(etapa)) {
      erros.push(`${onde}: escolha ao menos um canal.`);
    }

    const offset = Number(etapa.offsetDays);
    const antes = vistos.get(offset);

    /*
     * Duas etapas no mesmo dia são duas cobranças no mesmo dia para o mesmo
     * cliente — a reclamação mais previsível deste módulo. O índice único é a
     * trava final; esta mensagem é para a pessoa entender antes de bater nela.
     */
    if (antes !== undefined) {
      erros.push(
        `${onde}: já existe outra etapa no mesmo prazo (${offset} dias), ` +
          `na posição ${antes + 1}. Dois disparos no mesmo dia chegariam ` +
          `como cobrança repetida.`
      );
    } else {
      vistos.set(offset, i);
    }
  });

  return erros;
};

/**
 * A etapa precisa de template para alcançar quem está fora da janela de 24h.
 *
 * Não é erro — é aviso, e a diferença importa: uma etapa só de e-mail não
 * precisa de template nenhum, e recusá-la seria impedir a configuração mais
 * barata que existe. O que a tela faz é dizer, na hora de salvar, que aquela
 * etapa vai alcançar **só quem escreveu nas últimas 24h** — que nas 21
 * conexões desta base (todas `official`) é quase ninguém, porque cobrança é
 * por definição a loja falando primeiro.
 */
export const avisosDasEtapas = (etapas: EtapaDaRegua[]): string[] =>
  etapas
    .filter(e => e.active !== false)
    .filter(e => canaisDaEtapa(e).whatsapp && !String(e.templateName || "").trim())
    .map(
      e =>
        `"${e.name}" manda por WhatsApp sem template aprovado: ela vai ` +
        `alcançar só quem escreveu para a loja nas últimas 24 horas.`
    );
