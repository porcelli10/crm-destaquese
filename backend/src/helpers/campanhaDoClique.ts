/**
 * A campanha de um clique registrado pela landing.
 *
 * O `utm_campaign` é o melhor: quem configura o sufixo de URL no Google Ads
 * escolhe o que vai nele. Sem ele, o Google já põe o ID da campanha no link
 * (`gad_campaignid=24056955571`), e a landing manda a URL inteira em `pagina`.
 * Medido na IBTECH em 2026-10-20: 34 cliques, nenhum com `utm_campaign` e 32
 * com `gad_campaignid` — sem esta leitura toda origem pelo clique ficava
 * "google" sem campanha, pior do que a frase que ela substituiu.
 *
 * O rótulo é o ID CRU, e não "Google Ads 2405...": é o que o sufixo
 * recomendado (`utm_campaign={campaignid}`) vai mandar, e com dois rótulos a
 * mesma campanha viraria duas linhas no relatório no dia da troca.
 */
export const campanhaDoClique = (clique: {
  utm_campaign?: string;
  gad_campaignid?: string;
  pagina?: string;
}): string | null => {
  const utm = String(clique?.utm_campaign || "").trim();
  if (utm) return utm;

  const direto = String(clique?.gad_campaignid || "").trim();
  if (/^\d{4,20}$/.test(direto)) return direto;

  const m = String(clique?.pagina || "").match(/[?&]gad_campaignid=(\d{4,20})(?:&|#|$)/);
  return m ? m[1] : null;
};
