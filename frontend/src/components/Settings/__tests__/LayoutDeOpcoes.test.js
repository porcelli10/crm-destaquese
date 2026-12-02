import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { PainelDeOpcoes, Secao, Opcao, Bloco } from "../LayoutDeOpcoes";

const montar = () =>
  render(
    <PainelDeOpcoes
      secoes={[
        { id: "atendimento", titulo: "Atendimento" },
        { id: "kanban", titulo: "Kanban" },
      ]}
    >
      <Secao id="atendimento" titulo="Atendimento">
        <Opcao titulo="Avisar quem recebe o atendimento" descricao="Popup no painel." />
        <Opcao titulo="Visualizou e não respondeu" termos="não lida" />
      </Secao>
      <Secao id="kanban" titulo="Kanban">
        <Opcao titulo="Registrar presença no agendamento" termos="tolerância">
          <Opcao aninhada titulo="Tolerância" />
        </Opcao>
        <Bloco termos="lembrete">
          <div>conteúdo do bloco</div>
        </Bloco>
      </Secao>
    </PainelDeOpcoes>
  );

const buscar = (texto) =>
  fireEvent.change(screen.getByLabelText("Buscar configuração"), { target: { value: texto } });

describe("LayoutDeOpcoes", () => {
  it("mostra tudo sem busca, com o índice das áreas", () => {
    montar();
    expect(screen.getByText("Avisar quem recebe o atendimento")).toBeTruthy();
    expect(screen.getByText("Registrar presença no agendamento")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Kanban" }).length).toBeGreaterThan(0);
  });

  it("a busca ignora acento e maiúscula e esconde o que não casa", () => {
    montar();
    buscar("PRESENCA");
    expect(screen.getByText("Registrar presença no agendamento")).toBeTruthy();
    expect(screen.queryByText("Avisar quem recebe o atendimento")).toBeNull();
    // a seção sem nada que case some
    expect(document.getElementById("opcoes-atendimento").style.display).toBe("none");
  });

  it("buscar uma opção filha mantém a mãe e mostra a filha", () => {
    montar();
    buscar("tolerancia");
    expect(screen.getByText("Registrar presença no agendamento")).toBeTruthy();
    expect(screen.getByText("Tolerância")).toBeTruthy();
  });

  it("os termos extras entram na busca", () => {
    montar();
    buscar("não lida");
    expect(screen.getByText("Visualizou e não respondeu")).toBeTruthy();
  });

  it("título da seção casa: a seção inteira aparece", () => {
    montar();
    buscar("kanban");
    expect(screen.getByText("Registrar presença no agendamento")).toBeTruthy();
    expect(screen.getByText("conteúdo do bloco")).toBeTruthy();
  });

  it("sem resultado, avisa", () => {
    montar();
    buscar("zzzz");
    expect(screen.getByText(/Nenhuma configuração com/)).toBeTruthy();
  });
});
