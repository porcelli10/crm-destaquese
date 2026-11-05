import {
  cpfValido,
  faltaNoEndereco,
  lerDocumento,
  montarTextoDoEndereco,
  normalizarTomador,
  pendenciasDaNfse,
  subtotaisDaOs
} from "../tomadorDaNota";

const ENDERECO = {
  addressZip: "69005010",
  addressStreet: "Rua Barroso",
  addressNumber: "120",
  addressDistrict: "Centro",
  addressCity: "Manaus",
  addressState: "AM",
  addressCityCode: "1302603"
};

describe("documento", () => {
  it("CPF válido sai formatado", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
    expect(lerDocumento("52998224725")).toMatchObject({
      tipo: "cpf",
      valido: true,
      formatado: "529.982.247-25"
    });
  });
  it("CPF com dígito errado é inválido, mas não some", () => {
    expect(lerDocumento("52998224724").valido).toBe(false);
    expect(normalizarTomador({ customerDocument: "529.982.247-24" }).customerDocument).toBe(
      "529.982.247-24"
    );
  });
  it("CNPJ válido sai formatado", () => {
    expect(lerDocumento("11222333000181").formatado).toBe("11.222.333/0001-81");
  });
});

describe("normalizarTomador", () => {
  it("só os campos presentes; CEP, IBGE e UF normalizados", () => {
    expect(
      normalizarTomador({
        addressZip: "69005-010",
        addressState: "am",
        addressCityCode: "130260-3",
        customerEmail: " Joao@Mail.com "
      })
    ).toEqual({
      addressZip: "69005010",
      addressState: "AM",
      addressCityCode: "1302603",
      customerEmail: "joao@mail.com"
    });
  });
  it("vazio vira nulo (limpa)", () => {
    expect(normalizarTomador({ addressNumber: "  " })).toEqual({ addressNumber: null });
  });
});

describe("endereço", () => {
  it("monta o texto que o PDF imprime", () => {
    expect(montarTextoDoEndereco({ ...ENDERECO, addressComplement: "Sala 3" })).toBe(
      "Rua Barroso, 120, Sala 3 - Centro, Manaus/AM - CEP 69005-010"
    );
  });
  it("sem rua não monta (o texto antigo vale)", () => {
    expect(montarTextoDoEndereco({ addressCity: "Manaus" })).toBeNull();
  });
  it("sem número vira s/n no texto, mas é pendência para a nota", () => {
    expect(montarTextoDoEndereco({ addressStreet: "Rua A" })).toBe("Rua A, s/n");
    expect(faltaNoEndereco({ ...ENDERECO, addressNumber: "" })).toEqual(["número"]);
  });
});

describe("subtotaisDaOs", () => {
  it("separa mão de obra de peça", () => {
    expect(
      subtotaisDaOs([
        { type: "servico", quantity: 1, unitPrice: 150 },
        { type: "peca", quantity: 2, unitPrice: 40.5 }
      ])
    ).toEqual({ servicos: 150, pecas: 81 });
  });
});

describe("pendenciasDaNfse", () => {
  const servico = [{ type: "servico", quantity: 1, unitPrice: 100 }];

  it("tudo certo: nenhuma pendência", () => {
    const r = pendenciasDaNfse(
      { customerDocument: "529.982.247-25", ...ENDERECO },
      servico,
      []
    );
    expect(r.pendencias).toEqual([]);
  });

  it("empresa incompleta, sem serviço e documento inválido", () => {
    const r = pendenciasDaNfse(
      { customerDocument: "123" },
      [{ type: "peca", quantity: 1, unitPrice: 50 }],
      ["CNPJ"]
    );
    expect(r.pendencias).toHaveLength(3);
    expect(r.avisos.join(" ")).toMatch(/peças não entram/);
  });

  it("sem documento é AVISO, não pendência", () => {
    const r = pendenciasDaNfse({}, servico, []);
    expect(r.pendencias).toEqual([]);
    expect(r.avisos[0]).toMatch(/contador/);
  });

  it("CNPJ sem endereço é pendência", () => {
    const r = pendenciasDaNfse({ customerDocument: "11222333000181" }, servico, []);
    expect(r.pendencias[0]).toMatch(/endereço completo/);
  });

  it("endereço pela metade é pendência", () => {
    const r = pendenciasDaNfse({ addressStreet: "Rua A" }, servico, []);
    expect(r.pendencias[0]).toMatch(/falta CEP, número/);
  });

  it("endereço só em texto livre vira aviso", () => {
    const r = pendenciasDaNfse({ address: "Rua A, 1" }, servico, []);
    expect(r.avisos.join(" ")).toMatch(/texto livre/);
  });
});
