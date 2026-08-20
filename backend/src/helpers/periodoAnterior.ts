/**
 * Desloca um período para trás com a MESMA duração, para comparar.
 *
 * Não é "o mês anterior": um filtro de 10 dias compara com os 10 dias
 * anteriores, e não com um mês inteiro. Comparar durações diferentes produz
 * uma variação que não significa nada.
 *
 * Estava dentro do `DreService`, privado. Saiu para cá quando o relatório de
 * atendimentos passou a comparar a taxa de agendamento com o período anterior:
 * duas implementações da mesma janela divergiriam justamente na borda (um mês
 * de 31 dias comparado com um de 30), e a divergência apareceria como "o DRE e
 * o relatório discordam de quantos dias tem o período anterior".
 */
export const periodoAnterior = (
  dateFrom: string,
  dateTo: string
): { de: string; ate: string } => {
  const de = new Date(`${dateFrom}T00:00:00`);
  const ate = new Date(`${dateTo}T00:00:00`);
  const dias = Math.max(
    1,
    Math.round((ate.getTime() - de.getTime()) / 86400000) + 1
  );

  const anteriorAte = new Date(de);
  anteriorAte.setDate(anteriorAte.getDate() - 1);

  const anteriorDe = new Date(anteriorAte);
  anteriorDe.setDate(anteriorDe.getDate() - (dias - 1));

  // `toISOString` devolve UTC, e as datas acima nascem à meia-noite LOCAL — no
  // fuso -03 isso volta o dia em um. Formatar pelos componentes locais evita o
  // deslocamento, que apareceria como um período anterior um dia torto.
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;

  return { de: iso(anteriorDe), ate: iso(anteriorAte) };
};

export default periodoAnterior;
