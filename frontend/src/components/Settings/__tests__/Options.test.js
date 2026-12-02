import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

jest.mock("../../../services/api", () => ({
  __esModule: true,
  default: { get: jest.fn(() => Promise.resolve({ data: [] })), put: jest.fn(), post: jest.fn() },
}));
jest.mock("../../../hooks/useSettings", () => ({
  __esModule: true,
  default: () => ({ update: jest.fn(() => Promise.resolve()) }),
}));
jest.mock("../AutomationWebhooks", () => () => <div>webhooks</div>);
jest.mock("../DistribuicaoAutomatica", () => () => <div>regua de distribuicao</div>);
jest.mock("../NtfyIntegrationCard", () => () => <div>ntfy</div>);
jest.mock("../VoipIntegrationCard", () => () => null);

// eslint-disable-next-line import/first
import Options from "../Options";

const settings = [
  { key: "presencaAgendamento", value: "enabled" },
  { key: "presencaAgendamentoMinutos", value: "90" },
  { key: "lembreteKanban", value: "enabled" },
];

describe("Options (layout novo)", () => {
  it("monta as 9 áreas e as opções, com a tolerância quando a presença está ligada", () => {
    render(<Options settings={settings} />);
    for (const area of [
      "Atendimento",
      "Agente de IA",
      "Distribuição automática",
      "Kanban",
      "Vendas e comissão",
      "Ordem de serviço",
      "Pesquisa de satisfação",
      "Campanhas",
      "Telefonia",
    ]) {
      expect(screen.getAllByText(area).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("Registrar presença no agendamento")).toBeTruthy();
    expect(screen.getByText("Tolerância")).toBeTruthy();
    expect(screen.getByText("Enviar pesquisa ao finalizar")).toBeTruthy();
    expect(screen.getByText("regua de distribuicao")).toBeTruthy();
    expect(screen.getByLabelText("Registrar presença no agendamento").checked).toBe(true);
  });

  it("a busca acha a presença pelo termo 'falta'", () => {
    render(<Options settings={settings} />);
    fireEvent.change(screen.getByLabelText("Buscar configuração"), { target: { value: "falta" } });
    expect(screen.getByText("Registrar presença no agendamento")).toBeTruthy();
    expect(screen.queryByText("Comando /encerrar devolve para a IA")).toBeNull();
  });
});
