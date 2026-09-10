import {
  CAMPO_CODIGO,
  CAMPO_DATA_CADASTRO,
  CAMPO_DOCUMENTO,
  CAMPO_ENDERECO,
  camposDaFicha,
  emailDoCadastro,
  enderecoDoCadastro,
  nomeDoCadastro,
  RegistroDaCentral,
  mesmoCliente,
  separarConflitos,
  telefonesDoCadastro,
  telefonesParaProcurar,
  telefonesUsaveis
} from "../cadastroDaCentral";

const registro = (partes: Partial<RegistroDaCentral> = {}): RegistroDaCentral => ({
  cod: "1052",
  nomes: ["5 ESTRELAS", "DISTRIBUIDORA"],
  documento: "27.119.439/0001-94",
  contatosBrutos: "(98) 9 8719-3786",
  enderecoBruto: "Avenida Mato Grosso, 129 TURU-São Luís/MA CEP: 65066810",
  emailBruto: "",
  dataCadastro: "22/01/2025",
  ...partes
});

describe("telefone: o FORMATO diz quantos dígitos deveria ter", () => {
  it("celular escrito com o dígito solto quer 11", () => {
    const [t] = telefonesDoCadastro("(98) 9 8719-3786");
    expect(t.usavel).toBe(true);
    expect(t.numero).toBe("5598987193786");
  });

  it("fixo escrito sem o dígito solto quer 10", () => {
    const [t] = telefonesDoCadastro("(98) 3303-4760");
    expect(t.usavel).toBe(true);
    expect(t.numero).toBe("559833034760");
  });

  it("10 dígitos no espaçamento de celular é AMBÍGUO: procura, não cria", () => {
    /*
     * "(98) 8 2996-104" tem 10 dígitos e o espaçamento de celular de 11 — pode
     * ser um fixo completo ou um celular que perdeu um dígito. Conferido na
     * produção: É um número completo (contato 57369 "Carmem Lúcia",
     * 559882996104, e o nome do cadastro confirma).
     *
     * Então serve para PROCURAR — se casar, o CRM testemunha que existe — e
     * nunca para criar contato, que seria inventar uma pessoa.
     */
    const [t] = telefonesDoCadastro("(98) 8 2996-104");
    expect(t.ambiguo).toBe(true);
    expect(t.usavel).toBe(false);
    expect(t.numero).toBe("559882996104");
  });

  it("o ambíguo entra na busca e fica FORA da criação", () => {
    const r = registro({ contatosBrutos: "(98) 8 2996-104" });
    expect(telefonesParaProcurar(r)).toEqual(["559882996104"]);
    expect(telefonesUsaveis(r)).toEqual([]);
  });

  it("descarta o que o relatório cortou pela metade", () => {
    expect(telefonesDoCadastro("(98) 3235-9")[0].usavel).toBe(false);
    expect(telefonesDoCadastro("(98) 8729-")[0].usavel).toBe(false);
  });

  it("descarta DDD que não existe", () => {
    // o 0800 de um banco e o gabarito vazio — com o 55 na frente viram
    // números que não são de ninguém
    expect(telefonesDoCadastro("(00) 4004-0104")[0].usavel).toBe(false);
    expect(telefonesUsaveis(registro({ contatosBrutos: "(0000)0000-0000" }))).toEqual(
      []
    );
  });

  it("lê os vários telefones da mesma linha, com ou sem barra", () => {
    expect(
      telefonesUsaveis(
        registro({ contatosBrutos: "(98) 3015-3536 / (98)3015-3537" })
      )
    ).toEqual(["559830153536", "559830153537"]);
  });

  it("emenda o telefone quebrado na largura da coluna", () => {
    // o PDF escreve "(98) 9 8719-" numa linha e "3786" na seguinte; a extração
    // junta SEM separador antes de chegar aqui
    expect(telefonesUsaveis(registro({ contatosBrutos: "(98) 9 8719-3786" }))).toEqual([
      "5598987193786"
    ]);
  });

  it("devolve o repetido uma vez só", () => {
    expect(
      telefonesUsaveis(
        registro({ contatosBrutos: "(98) 3303-4760(98) 3303-4760" })
      )
    ).toEqual(["559833034760"]);
  });

  it("lê o segundo telefone escrito SEM parênteses, colado no primeiro", () => {
    /*
     * Parte dos cadastros guarda o segundo número sem formatação nenhuma. Exigir
     * os parênteses deixava um registro inteiro de fora (só tinha esse) e fazia
     * outros dois não alcançarem contato que já existia no CRM.
     */
    expect(
      telefonesUsaveis(registro({ contatosBrutos: "(98) 8528-325398982611000" }))
    ).toEqual(["559885283253", "5598982611000"]);
  });

  it("telefone sem parênteses vale sozinho", () => {
    expect(telefonesUsaveis(registro({ contatosBrutos: "9236157496" }))).toEqual([
      "559236157496"
    ]);
  });

  it("a SOBRA curta não vira telefone", () => {
    // "7648" é o segundo pedaço de um telefone quebrado, e "33321001" é um
    // trecho de 8 dígitos sem DDD — nenhum dos dois dá para discar
    expect(
      telefonesUsaveis(registro({ contatosBrutos: "(98) 8456-12757648" }))
    ).toEqual(["559884561275"]);
    expect(
      telefonesUsaveis(registro({ contatosBrutos: "(98) 8769-205433321001" }))
    ).toEqual(["559887692054"]);
  });

  it("sem contato nenhum, lista vazia", () => {
    expect(telefonesDoCadastro("")).toEqual([]);
    expect(telefonesDoCadastro(null)).toEqual([]);
  });
});

describe("endereço", () => {
  it("passa como está, com o CEP cortado e tudo", () => {
    const e = enderecoDoCadastro(
      registro({ enderecoBruto: "Avenida Mato Grosso, 129 TURU-São Luís/MA CEP: 65.066-8" })
    );
    // completar o CEP inventaria uma localização
    expect(e).toBe("Avenida Mato Grosso, 129 TURU-São Luís/MA CEP: 65.066-8");
  });

  it("o GABARITO vazio não é endereço", () => {
    // cadastro sem endereço sai com a pontuação fixa da linha, não em branco
    expect(enderecoDoCadastro(registro({ enderecoBruto: ", -/ CEP:" }))).toBe("");
    expect(enderecoDoCadastro(registro({ enderecoBruto: "CEP:" }))).toBe("");
    expect(enderecoDoCadastro(registro({ enderecoBruto: "" }))).toBe("");
  });

  it("colapsa o espaço que a emenda das linhas deixou", () => {
    expect(
      enderecoDoCadastro(registro({ enderecoBruto: "RUA F,  20   PARQUE ATHENAS" }))
    ).toBe("RUA F, 20 PARQUE ATHENAS");
  });
});

describe("e-mail", () => {
  it("o espaço no meio é da COLUNA, e sai antes de validar", () => {
    expect(
      emailDoCadastro(registro({ emailBruto: "albertodejesus@  gmail.com" }))
    ).toBe("albertodejesus@gmail.com");
    expect(
      emailDoCadastro(registro({ emailBruto: "Carmemlucia.lopes@ gmail .com" }))
    ).toBe("Carmemlucia.lopes@gmail.com");
  });

  it("descarta o que o campo livre trouxe no lugar do e-mail", () => {
    expect(emailDoCadastro(registro({ emailBruto: "NAO POSSUI" }))).toBe("");
    expect(emailDoCadastro(registro({ emailBruto: "não tem" }))).toBe("");
    expect(emailDoCadastro(registro({ emailBruto: "mabrepresentacoes@gmail" }))).toBe(
      ""
    );
    expect(emailDoCadastro(registro({ emailBruto: "" }))).toBe("");
  });
});

describe("nome", () => {
  it("junta razão social e fantasia, que vêm quebradas", () => {
    expect(
      nomeDoCadastro(
        registro({ nomes: ["A A MATOS LTDA", "LOJAS TORRES", "CONSTRUÇÕES"] })
      )
    ).toBe("A A MATOS LTDA LOJAS TORRES CONSTRUÇÕES");
  });

  it("sem nome nenhum, vazio", () => {
    expect(nomeDoCadastro(registro({ nomes: [] }))).toBe("");
  });
});

describe("campos da ficha", () => {
  it("os quatro, na ordem da gaveta", () => {
    expect(camposDaFicha(registro()).map(c => c.name)).toEqual([
      CAMPO_ENDERECO,
      CAMPO_DOCUMENTO,
      CAMPO_CODIGO,
      CAMPO_DATA_CADASTRO
    ]);
  });

  it("campo vazio NÃO entra — mandá-lo apagaria o que já está gravado", () => {
    /*
     * O painel trata valor vazio como "devolva este campo ao agente" e APAGA a
     * linha. O cadastro incompleto de um cliente não pode apagar o endereço que
     * a equipe descobriu na conversa.
     */
    const campos = camposDaFicha(
      registro({ documento: "", enderecoBruto: ", -/ CEP:" })
    );
    expect(campos.map(c => c.name)).toEqual([CAMPO_CODIGO, CAMPO_DATA_CADASTRO]);
    expect(campos.every(c => c.value)).toBe(true);
  });

  it("o documento vai para o campo CNPJ mesmo sendo CPF", () => {
    // é o campo que a empresa já tem; um segundo faria a mesma informação
    // morar em dois lugares, e 40 dos 199 registros são CPF
    const campos = camposDaFicha(registro({ documento: "989.883.523-81" }));
    expect(campos.find(c => c.name === CAMPO_DOCUMENTO)?.value).toBe(
      "989.883.523-81"
    );
  });
});

describe("ambiguidade", () => {
  const mapa = (...rs: RegistroDaCentral[]) =>
    new Map(rs.map(r => [r.cod, r]));

  it("um cadastro com dois contatos grava nos DOIS", () => {
    // a mesma loja com o fixo e o celular: endereço e CNPJ são os mesmos
    const { aplicar, conflitos } = separarConflitos([
      { cod: "941", contactId: 10 },
      { cod: "941", contactId: 11 }
    ]);
    expect(aplicar).toHaveLength(2);
    expect(conflitos).toEqual([]);
  });

  it("um contato disputado por dois cadastros DIFERENTES não recebe nada", () => {
    /*
     * Dois CNPJs de empresas diferentes apontando para o mesmo WhatsApp (o
     * celular do contador, por exemplo). Gravar faria o último vencer em
     * silêncio, e a ficha passaria a descrever outra empresa.
     */
    const { aplicar, conflitos, resolvidos } = separarConflitos(
      [
        { cod: "723", contactId: 20 },
        { cod: "996", contactId: 20 }
      ],
      {
        registros: mapa(
          registro({ cod: "723", documento: "11.111.111/0001-11", nomes: ["UM"] }),
          registro({ cod: "996", documento: "22.222.222/0001-22", nomes: ["OUTRO"] })
        )
      }
    );
    expect(aplicar).toEqual([]);
    expect(resolvidos).toEqual([]);
    expect(conflitos).toEqual([{ contactId: 20, cods: ["723", "996"] }]);
  });

  it("sem os registros, NADA é resolvido — barra os dois", () => {
    // quem não passa os registros não pode afirmar que é o mesmo cliente
    const { aplicar, conflitos } = separarConflitos([
      { cod: "723", contactId: 20 },
      { cod: "996", contactId: 20 }
    ]);
    expect(aplicar).toEqual([]);
    expect(conflitos).toHaveLength(1);
  });

  it("MESMO CLIENTE cadastrado duas vezes: grava o mais recente", () => {
    // 738/776 da FortMaxx: mesmo CPF, nome fantasia diferente, e o cadastro
    // novo é o que corrige o endereço ("TRAVESSAA" -> "TRAVESSA")
    const { aplicar, conflitos, resolvidos } = separarConflitos(
      [
        { cod: "738", contactId: 20 },
        { cod: "776", contactId: 20 }
      ],
      {
        registros: mapa(
          registro({
            cod: "738",
            documento: "238.753.723-87",
            nomes: ["CARLOS DE SOUSA MINI MIX"],
            dataCadastro: "04/11/2024"
          }),
          registro({
            cod: "776",
            documento: "238.753.723-87",
            nomes: ["CARLOS DE SOUSA CARLOS CONSTRUÇÕES"],
            dataCadastro: "08/11/2024"
          })
        )
      }
    );
    expect(conflitos).toEqual([]);
    expect(aplicar).toEqual([{ cod: "776", contactId: 20 }]);
    expect(resolvidos).toEqual([
      { contactId: 20, cods: ["738", "776"], escolhido: "776" }
    ]);
  });

  it("o que JÁ está gravado vence o mais recente", () => {
    /*
     * Trocar a ficha de lugar mexeria numa linha correta só para deixar outro
     * código nela.
     */
    const { aplicar } = separarConflitos(
      [
        { cod: "1277", contactId: 20 },
        { cod: "1366", contactId: 20 }
      ],
      {
        registros: mapa(
          registro({ cod: "1277", documento: "", nomes: ["ALBERTO"], dataCadastro: "15/05/2025" }),
          registro({ cod: "1366", documento: "", nomes: ["ALBERTO"], dataCadastro: "05/08/2025" })
        ),
        jaGravados: new Set(["1277:20"])
      }
    );
    expect(aplicar).toEqual([{ cod: "1277", contactId: 20 }]);
  });

  it("empate de data cai no maior código, para não depender da ordem", () => {
    // 1588 e 1589 são do mesmo dia
    const { aplicar } = separarConflitos(
      [
        { cod: "1588", contactId: 20 },
        { cod: "1589", contactId: 20 }
      ],
      {
        registros: mapa(
          registro({ cod: "1588", documento: "31.030.891/0001-52", dataCadastro: "25/02/2026" }),
          registro({ cod: "1589", documento: "31.030.891/0001-52", dataCadastro: "25/02/2026" })
        )
      }
    );
    expect(aplicar).toEqual([{ cod: "1589", contactId: 20 }]);
  });

  it("resolver a disputa de um contato não tira o cod do OUTRO contato dele", () => {
    /*
     * O caso do cod 919: ele disputa o contato 20 com o 1418 e perde, mas tem um
     * segundo contato só dele (o 21) — a mesma loja com dois números.
     */
    const { aplicar } = separarConflitos(
      [
        { cod: "1418", contactId: 20 },
        { cod: "919", contactId: 20 },
        { cod: "919", contactId: 21 }
      ],
      {
        registros: mapa(
          registro({ cod: "1418", documento: "41.539.182/0001-50", dataCadastro: "15/09/2025" }),
          registro({ cod: "919", documento: "41.539.182/0001-50", dataCadastro: "29/11/2024" })
        )
      }
    );
    expect(aplicar).toEqual([
      { cod: "1418", contactId: 20 },
      { cod: "919", contactId: 21 }
    ]);
  });

  it("o conflito de um não impede os outros", () => {
    const { aplicar, conflitos } = separarConflitos(
      [
        { cod: "723", contactId: 20 },
        { cod: "996", contactId: 20 },
        { cod: "1052", contactId: 30 }
      ],
      {
        registros: mapa(
          registro({ cod: "723", documento: "11.111.111/0001-11", nomes: ["UM"] }),
          registro({ cod: "996", documento: "22.222.222/0001-22", nomes: ["OUTRO"] })
        )
      }
    );
    expect(aplicar).toEqual([{ cod: "1052", contactId: 30 }]);
    expect(conflitos).toHaveLength(1);
  });

  it("mesmoCliente: documento OU nome — um critério só não bastaria", () => {
    const a = registro({ documento: "11.111.111/0001-11", nomes: ["MINI MIX"] });
    const b = registro({ documento: "11.111.111/0001-11", nomes: ["OUTRO NOME"] });
    const c = registro({ documento: "22.222.222/0001-22", nomes: ["MINI MIX"] });
    const d = registro({ documento: "33.333.333/0001-33", nomes: ["TERCEIRO"] });
    expect(mesmoCliente(a, b)).toBe(true); // doc igual, fantasia diferente
    expect(mesmoCliente(a, c)).toBe(true); // nome igual, doc diferente
    expect(mesmoCliente(a, d)).toBe(false);
    expect(mesmoCliente(a, undefined)).toBe(false);
  });

  it("sem documento nos dois, nome vazio NÃO casa", () => {
    const a = registro({ documento: "", nomes: [] });
    const b = registro({ documento: "", nomes: [] });
    expect(mesmoCliente(a, b)).toBe(false);
  });

  it("o mesmo par repetido conta uma vez", () => {
    const { aplicar } = separarConflitos([
      { cod: "1052", contactId: 30 },
      { cod: "1052", contactId: 30 }
    ]);
    expect(aplicar).toEqual([{ cod: "1052", contactId: 30 }]);
  });

  it("lista vazia não inventa conflito", () => {
    expect(separarConflitos([])).toEqual({
      aplicar: [],
      conflitos: [],
      resolvidos: []
    });
  });
});
