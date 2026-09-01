/**
 * As frases que PARECEM marcador e ainda estão esperando decisão, em memória.
 *
 * ## Por que isto existe
 *
 * O `MarcarLeadOrganicoService` afirmava "Orgânico" para todo atendimento que
 * nascia sem `TicketReferrals` e sem `TicketOrigins`. A regra está certa e o
 * defeito estava numa premissa dela: **"sem origem" e "sem regra cadastrada"
 * não são a mesma coisa.**
 *
 * Medido na empresa 9 em 2026-09-01, antes desta guarda: 9 frases de marcação
 * chegando ao vivo e **só 2 confirmadas** — e as duas confirmadas eram a 4ª e a
 * 5ª maiores. A maior de todas ("Olá! Tenho interesse e queria mais
 * informações, por favor.", 277 contatos) nunca teve regra. Resultado: **64
 * atendimentos etiquetados como orgânicos** entre 14/08 e 01/09 que na verdade
 * vieram de anúncio.
 *
 * A etiqueta errada é pior que etiqueta nenhuma: ela é plausível, ninguém
 * desconfia, e alimenta o relatório de fechamento por origem — que é onde
 * alguém decide cortar verba de anúncio.
 *
 * ## A lista é a MESMA que a tela mostra
 *
 * Não há segunda régua aqui: quem responde "esta frase está pendente?" é o
 * `SugerirMarcadoresService`, o mesmo que desenha `/lead-origins`. Uma
 * definição própria divergiria justamente no caso raro, e a divergência
 * apareceria como "a tela sugere a frase e o CRM chama o lead de orgânico
 * mesmo assim".
 *
 * De carona, isso dá a semântica certa para o "ignorar": frase ignorada tem
 * regra, sai das sugestões, e volta a valer como orgânica — que é exatamente o
 * que o admin quis dizer ao ignorá-la.
 *
 * ## Por que cache, e por que 10 minutos
 *
 * A consulta varre a 1ª mensagem de cada atendimento dos últimos 180 dias.
 * Rodá-la a cada atendimento novo custaria uma varredura por lead — na empresa
 * 9 são ~1.500 por mês, e ela mora no caminho do webhook.
 *
 * 10 minutos e não 1 como o `cacheDeRegras`: aquele decide **atribuir uma
 * campanha** e quem acabou de confirmar precisa ver o efeito; este só decide
 * **deixar de afirmar** uma etiqueta, e o atraso máximo é uma etiqueta a menos
 * em quem chegou nesse intervalo. Quem confirma ou ignora invalida o cache na
 * hora, pelo `esquecerSugestoesDaEmpresa`.
 *
 * **É por processo**, como o `cacheDeRegras`, e pelo mesmo motivo: um cache
 * distribuído seria infraestrutura para resolver um atraso de minutos em algo
 * que se recalcula sozinho.
 */

const VALIDADE_MS = 10 * 60_000;

interface Entrada {
  em: number;
  marcadores: Set<string>;
}

const cache = new Map<number, Entrada>();

/**
 * As frases pendentes de decisão da empresa, já normalizadas.
 *
 * **Ela LANÇA quando a consulta falha**, de propósito. Quem chama usa isto para
 * decidir se pode afirmar "orgânico", e não dá para afirmar o que não se
 * conseguiu conferir — devolver um conjunto vazio faria a falha se disfarçar de
 * "não há nada pendente" e a etiqueta errada voltaria calada, que é o defeito
 * que esta guarda existe para fechar. O chamador trata e não etiqueta.
 *
 * ## O `SugerirMarcadoresService` é carregado SOB DEMANDA
 *
 * Ele importa o `sequelize` do projeto, que registra os models no import. Com o
 * import no topo, este arquivo passa a arrastar o banco inteiro para quem
 * apenas o menciona — e o `MarcarLeadOrganicoService` é mencionado por meia
 * dúzia de serviços. Na prática, ao subir o import para o topo, DUAS suítes que
 * nada têm a ver com sugestão pararam de CARREGAR (`DetectarOrigemDoLeadService`
 * e `CodigoDeClique`), com "Model not initialized".
 *
 * É o mesmo defeito que o `config/auth` causou na cadeia da cobrança, e a mesma
 * saída: quem precisa do banco o pede na hora de usar. Não é estilo — sem isso,
 * todo spec futuro que tocasse nesta cadeia teria de mockar um serviço de
 * sugestão que ele não usa.
 */
export const marcadoresPendentes = async (
  companyId: number
): Promise<Set<string>> => {
  const agora = Date.now();
  const guardado = cache.get(companyId);
  if (guardado && agora - guardado.em < VALIDADE_MS) return guardado.marcadores;

  const { default: SugerirMarcadoresService } = await import(
    "./SugerirMarcadoresService"
  );

  const sugestoes = await SugerirMarcadoresService({ companyId });
  const marcadores = new Set(sugestoes.map(s => s.marcador));

  cache.set(companyId, { em: agora, marcadores });
  return marcadores;
};

/**
 * Chamado ao gravar uma regra: confirmar ou ignorar tira a frase das
 * sugestões, e a lista guardada aqui passa a estar velha na mesma hora.
 */
export const esquecerSugestoesDaEmpresa = (companyId: number): void => {
  cache.delete(companyId);
};
