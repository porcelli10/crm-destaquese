/*
 * As regras puras da API de tarefas do assistente do gestor: quem é o
 * responsável pelo nome que o dono disse (nunca adivinhar) e o que sai de
 * uma tarefa.
 */
import {
  escolherResponsavel,
  resumirTarefa
} from "../tarefaParaApi";

const usuarios = [
  { id: 1, name: "Marco Admin" },
  { id: 2, name: "Ana Paula" },
  { id: 3, name: "Anael" },
  { id: 4, name: "João" },
  { id: 5, name: "Ana Clara" }
];

describe("escolherResponsavel", () => {
  it("nome igual ganha, sem acento e sem caixa", () => {
    expect(escolherResponsavel(usuarios, "joao")).toEqual({
      tipo: "achou",
      usuario: { id: 4, name: "João" }
    });
  });

  it("primeira palavra com 2 candidatos é ambíguo — não adivinha", () => {
    const r = escolherResponsavel(usuarios, "Ana");
    expect(r.tipo).toBe("ambiguo");
    expect((r as any).opcoes.map((o: any) => o.id)).toEqual([2, 5]);
  });

  it("nome completo desfaz a ambiguidade", () => {
    expect(escolherResponsavel(usuarios, "ana clara")).toEqual({
      tipo: "achou",
      usuario: { id: 5, name: "Ana Clara" }
    });
  });

  it("trecho do nome, quando único", () => {
    expect(escolherResponsavel(usuarios, "marco")).toEqual({
      tipo: "achou",
      usuario: { id: 1, name: "Marco Admin" }
    });
  });

  it("ninguém: devolve a lista para o dono escolher", () => {
    const r = escolherResponsavel(usuarios, "Pedro");
    expect(r.tipo).toBe("nenhum");
    expect((r as any).opcoes).toHaveLength(5);
  });
});

describe("resumirTarefa", () => {
  const agora = new Date("2026-11-12T18:00:00Z");

  it("pendente com prazo no passado é vencida; cliente vem do contato", () => {
    const r = resumirTarefa(
      {
        id: 9,
        title: "Ligar pro João",
        description: null,
        status: "pendente",
        dueAt: "2026-11-12T12:00:00Z",
        recurrence: null,
        user: { name: "Ana Paula" },
        contact: { name: "João", number: "5583999998888" }
      },
      agora
    );
    expect(r).toEqual({
      id: 9,
      titulo: "Ligar pro João",
      descricao: null,
      status: "pendente",
      prazo: "2026-11-12T12:00:00.000Z",
      vencida: true,
      recorrente: false,
      responsavel: "Ana Paula",
      cliente: { nome: "João", telefone: "5583999998888" }
    });
  });

  it("concluída nunca é vencida; sem contato, cliente nulo", () => {
    const r = resumirTarefa(
      { id: 1, title: "x", status: "concluida", dueAt: "2026-11-01T12:00:00Z" },
      agora
    );
    expect(r.vencida).toBe(false);
    expect(r.cliente).toBeNull();
    expect(r.responsavel).toBeNull();
  });
});
