/**
 * Regras puras da API de tarefas do assistente do gestor
 * (`services/TaskServices/TarefasParaApiService`).
 */

const semAcento = (s: string): string =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

export interface UsuarioResumo {
  id: number;
  name: string;
}

export type EscolhaDeResponsavel =
  | { tipo: "achou"; usuario: UsuarioResumo }
  | { tipo: "ambiguo"; opcoes: UsuarioResumo[] }
  | { tipo: "nenhum"; opcoes: UsuarioResumo[] };

/**
 * Acha o responsável pelo NOME que o dono disse ("Ana", "ana paula").
 *
 * Nome igual ganha; senão, quem tem o termo como primeira palavra; senão,
 * quem contém o termo. Dois candidatos no mesmo nível = ambíguo — nunca
 * adivinha: a tarefa apitaria na tela da pessoa errada.
 */
export const escolherResponsavel = (
  usuarios: UsuarioResumo[],
  termo: string
): EscolhaDeResponsavel => {
  const t = semAcento(termo);
  if (!t) return { tipo: "nenhum", opcoes: usuarios };
  const niveis: Array<(n: string) => boolean> = [
    n => n === t,
    n => n.split(/\s+/)[0] === t || n.startsWith(`${t} `),
    n => n.includes(t)
  ];
  for (const casa of niveis) {
    const achados = usuarios.filter(u => casa(semAcento(u.name)));
    if (achados.length === 1) return { tipo: "achou", usuario: achados[0] };
    if (achados.length > 1) return { tipo: "ambiguo", opcoes: achados };
  }
  return { tipo: "nenhum", opcoes: usuarios };
};

export interface TarefaParaApi {
  id: number;
  titulo: string;
  descricao: string | null;
  status: "pendente" | "concluida";
  prazo: string | null;
  vencida: boolean;
  recorrente: boolean;
  responsavel: string | null;
  cliente: { nome: string | null; telefone: string | null } | null;
}

/** O que a API devolve de uma tarefa — por inclusão, sem ids internos de usuário. */
export const resumirTarefa = (t: any, agora: Date = new Date()): TarefaParaApi => {
  const contato = t.contact || t.ticket?.contact || null;
  const prazo = t.dueAt ? new Date(t.dueAt) : null;
  return {
    id: Number(t.id),
    titulo: t.title,
    descricao: t.description || null,
    status: t.status,
    prazo: prazo ? prazo.toISOString() : null,
    vencida: t.status === "pendente" && !!prazo && prazo.getTime() < agora.getTime(),
    recorrente: !!t.recurrence,
    responsavel: t.user?.name || null,
    cliente: contato
      ? { nome: contato.name || null, telefone: contato.number || null }
      : null
  };
};
