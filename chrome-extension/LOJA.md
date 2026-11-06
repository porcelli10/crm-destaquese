# Publicação na Chrome Web Store

Textos prontos para o cadastro da extensão. Este arquivo NÃO entra no ZIP.

## Pacote

`destaque-se-crm-extensao-<versão>.zip`, gerado a partir desta pasta (o
`manifest.json` fica na raiz do ZIP). Para uma atualização, aumente o
`version` do `manifest.json`, gere o ZIP de novo e envie em "Pacote" › "Enviar
novo pacote". Quem já instalou recebe sozinho depois da revisão.

## Visibilidade

**Não listada** (Distribuição › Visibilidade). Só quem tem o link encontra.

## Página da loja

**Nome:** Destaque-se CRM no WhatsApp

**Resumo (até 132 caracteres):**
Abra o CRM Destaque-se ao lado do WhatsApp Web: funil, ficha, notas, tarefas e O.S. do cliente da conversa aberta.

**Categoria:** Ferramentas de produtividade › Comunicação (ou "Produtividade")

**Idioma:** Português (Brasil)

**Descrição:**

Para quem atende pelo WhatsApp Web e usa o CRM Destaque-se.

Ao abrir uma conversa no WhatsApp Web, o painel lateral mostra o cliente dela no CRM, sem trocar de aba:

- Coluna do funil: mova o card e lance o valor da venda.
- Etiquetas: adicione e remova.
- Ficha do cliente: endereço, aparelho, interesse e os demais campos da empresa.
- Notas: registre cada contato ("liguei às 14h, caixa postal").
- Tarefas: crie lembretes com prazo e conclua as pendentes.
- Ordem de serviço em andamento, com link para abri-la no CRM.

Quando o WhatsApp não mostra o número da conversa, o painel procura o cliente pelo nome e lembra a sua escolha.

A extensão não envia mensagens, não clica e não lê o conteúdo das conversas: ela só identifica qual conversa está aberta.

É preciso ter login no CRM Destaque-se (atende.destaqueseagora.com.br).

**Imagens:**
- Ícone: `icons/128.png` (já está no pacote).
- Pelo menos 1 captura de tela em **1280×800** (ou 640×400): o WhatsApp Web com o painel aberto ao lado. Use um contato de teste, sem dado de cliente real.

## Privacidade

**URL da política de privacidade:**
https://atende.destaqueseagora.com.br/privacidade-extensao.html

**Finalidade única:**
Mostrar e atualizar, num painel lateral, o cadastro no CRM Destaque-se do cliente da conversa aberta no WhatsApp Web.

**Justificativa das permissões:**

| Permissão | Justificativa |
|---|---|
| `sidePanel` | O CRM é exibido no painel lateral do Chrome, ao lado do WhatsApp Web. |
| `storage` | Guardar a sessão de login do CRM e o cliente escolhido para uma conversa, para não pedir de novo. |
| `tabs` | Saber se a aba ativa é o WhatsApp Web e acompanhar a troca de aba, para mostrar o cliente certo. |
| `scripting` | Ativar a leitura da conversa aberta numa aba do WhatsApp Web que já estava aberta antes da instalação. |
| Acesso a `web.whatsapp.com` | Identificar qual conversa está aberta (nome e número). Não lê nem envia mensagens. |
| Acesso a `api2.destaqueseagora.com.br` | É o servidor do CRM Destaque-se: login, leitura e gravação dos dados do cliente. |

**Código remoto:** Não. Todo o código está no pacote.

**Dados coletados (formulário de práticas de dados):**
- Informações de identificação pessoal: **sim** (nome e telefone do contato da conversa, para localizar o cliente no CRM).
- Autenticação: **sim** (login no CRM).
- Conteúdo de comunicações: **não**.
- Declarar: os dados não são vendidos, não são usados para fins alheios à finalidade única e não são usados para crédito.

## Para o revisor do Google

O painel exige login. Informe nas "Instruções para o revisor" um usuário de teste do CRM (de uma empresa de demonstração, sem dados de clientes reais) e os passos:

1. Abrir https://web.whatsapp.com e entrar.
2. Clicar no ícone da extensão.
3. Entrar com o usuário de teste.
4. Abrir uma conversa: o painel mostra o cliente, ou a busca por nome.
