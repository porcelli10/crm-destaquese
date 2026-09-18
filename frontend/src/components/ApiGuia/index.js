import React from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import IconButton from "@material-ui/core/IconButton";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";

import copiarTexto from "../../helpers/copiarTexto";

const useStyles = makeStyles(theme => ({
  secao: { padding: theme.spacing(2) },
  titulo: { padding: theme.spacing(2), paddingBottom: 0 },
  passo: {
    marginBottom: theme.spacing(1.5),
    "& b": { display: "block", marginBottom: 2 }
  },
  codigo: {
    position: "relative",
    fontFamily: "monospace",
    fontSize: 13,
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    padding: theme.spacing(1.5),
    paddingRight: theme.spacing(5),
    borderRadius: 6,
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    color: theme.palette.tinta,
    margin: `${theme.spacing(1)}px 0`
  },
  copiar: { position: "absolute", top: 4, right: 4 },
  inline: {
    fontFamily: "monospace",
    fontSize: "0.92em",
    background: theme.palette.superficie2,
    padding: "1px 5px",
    borderRadius: 4
  },
  tabela: { marginTop: theme.spacing(1), marginBottom: theme.spacing(2) },
  suave: { color: theme.palette.tintaSuave }
}));

const BASE = process.env.REACT_APP_BACKEND_URL;

/**
 * As rotas externas, na ordem em que aparecem na página abaixo. `ancora` é o
 * id do título da seção — o índice é navegável, não decorativo.
 */
const ROTAS = [
  ["POST", "/api/messages/send", "Enviar mensagem (texto ou mídia) para um número", "api-enviar"],
  ["POST", "/api/tags/add", "Aplicar etiqueta ao atendimento do contato", "api-tag-add"],
  ["POST", "/api/tags/remove", "Tirar etiqueta do atendimento", "api-tag-remove"],
  ["POST", "/api/kanban/custom-fields", "Gravar campos personalizados no card", "api-campos"],
  ["POST", "/api/kanban/move", "Mover um card que já existe para uma coluna", "api-mover"],
  ["POST", "/api/kanban/card", "Criar o card: contato + atendimento + coluna", "api-criar-card"],
  ["GET", "/api/kanban/lead", "Consultar id, coluna e nome do lead", "api-lead"],
  ["GET", "/api/products/search", "Buscar produtos no estoque (preço e saldo)", "api-estoque"],
  ["GET", "/api/reports/summary", "Os números dos Relatórios, por período", "api-relatorios"],
  ["GET", "/api/message-template", "Listar templates aprovados na conexão", "api-templates"],
  ["POST", "/api/message-template/send", "Enviar template (abre conversa fora das 24h)", "api-template-enviar"],
  ["POST", "/api/leads/ficha", "Gravar a ficha do cliente (campos do agente)", "api-ficha"],
  ["POST", "/api/contacts/nome", "Preencher o nome do contato (só se ainda não tiver)", null],
  ["GET", "/api/service-orders", "Consultar as O.S. no InforOS — lojas com essa integração (?telefone=&numero=)", null],
  ["GET", "/api/os", "Consultar as O.S. criadas no CRM (?telefone=&numero=)", null],
  ["GET", "/api/charges", "Consultar contas a receber (situacao=abertas|vencidas|pagas)", null],
  ["GET", "/api/charges/history", "Histórico de cobranças de um lançamento (?id=)", null],
  ["POST", "/api/charges", "Registrar uma cobrança (cria o cliente se preciso)", null],
  ["POST", "/api/charges/settle", "Dar baixa numa cobrança", null]
];

const EXEMPLO_CURL = `curl -X POST ${BASE}/api/kanban/card \\
  -H "Authorization: Bearer SEU_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{ "number": "92 99401-3297", "name": "Maria", "column": "Novo lead" }'`;

const EXEMPLO_RESPOSTA = `{ "message": "Card criado com sucesso", "ticketId": 103601,
  "uuid": "8ea033d0-…", "contactId": 69464, "jaExistia": false,
  "column": { "id": 40, "name": "Novo lead" }, "pipelineId": 7 }`;

const Codigo = ({ texto }) => {
  const classes = useStyles();
  const copiar = async () => {
    if (await copiarTexto(texto)) toast.success("Copiado");
    else toast.error("Não foi possível copiar — selecione o texto e copie à mão");
  };
  return (
    <div className={classes.codigo}>
      {texto}
      <Tooltip title="Copiar">
        <IconButton size="small" className={classes.copiar} onClick={copiar} aria-label="Copiar">
          <FileCopyOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </div>
  );
};

/**
 * "Como usar a API": o que alguém precisa saber ANTES de ler a documentação
 * rota a rota que vem abaixo — endereço, autenticação, formato, um exemplo
 * inteiro, o índice das rotas e o que cada erro quer dizer.
 *
 * Existe porque a abertura antiga da aba ("Métodos de Envio: texto e mídia",
 * "cadastre o token na conexão") era de quando a API só enviava mensagem, e
 * mandava o integrador para o menu Conexões — hoje o token nasce aqui mesmo,
 * no cartão acima, e a API faz muito mais do que enviar.
 */
const ApiGuia = () => {
  const classes = useStyles();
  const c = t => <code className={classes.inline}>{t}</code>;

  return (
    <>
      <Typography variant="h6" color="primary" className={classes.titulo}>
        Como usar a API
      </Typography>
      <Typography component="div" className={classes.secao}>
        <div className={classes.passo}>
          <b>1. Endereço</b>
          Todas as rotas ficam em {c(BASE)}. Só HTTPS.
        </div>

        <div className={classes.passo}>
          <b>2. Autenticação</b>
          Toda chamada leva o cabeçalho {c("Authorization: Bearer SEU_TOKEN")}.
          Servem dois tokens, e os dois valem em todas as rotas:
          <ul>
            <li>
              <b>Token de API</b> — criado no cartão acima ({c("crm_…")}). É o
              recomendado para site, n8n, BI e qualquer integração: dá para
              revogar um sem mexer nos outros. Onde a rota precisa de uma
              conexão (enviar mensagem, criar card), usa a escolhida ao criar
              o token, ou a padrão da empresa.
            </li>
            <li>
              <b>Token da conexão</b> — menu Conexões, editar a conexão. Vale
              só para aquele número. É o que o agente de IA usa.
            </li>
          </ul>
          <span className={classes.suave}>
            Não é o login nem a senha de usuário. Token errado, revogado ou
            ausente responde {c("401")}.
          </span>
        </div>

        <div className={classes.passo}>
          <b>3. Formato</b>
          Corpo em JSON ({c("Content-Type: application/json")}), exceto o envio
          de arquivo, que é {c("multipart/form-data")}. Telefone sempre
          completo, com país e DDD e sem máscara: {c("5592994013297")}. Só
          {c(" /api/kanban/card")} e o envio de template aceitam sem o 55 e
          com máscara ({c("92 99401-3297")}) — nas demais, mande completo. As
          rotas {c("GET")} recebem os parâmetros na query string.
        </div>

        <div className={classes.passo}>
          <b>4. Um exemplo inteiro</b>
          Criar um card no Kanban a partir de um formulário do site:
          <Codigo texto={EXEMPLO_CURL} />
          A resposta traz o id do atendimento e o {c("uuid")}, que abre a
          conversa no painel em {c("/tickets/<uuid>")}:
          <Codigo texto={EXEMPLO_RESPOSTA} />
        </div>

        <div className={classes.passo}>
          <b>5. Respostas e erros</b>
          <ul>
            <li>{c("200")} / {c("201")} — deu certo; o corpo diz o que foi feito.</li>
            <li>{c("400")} — o pedido está incompleto ou inválido. O campo {c("error")} explica o quê (ex.: número sem DDD).</li>
            <li>{c("401")} — token ausente, errado ou revogado.</li>
            <li>{c("404")} — a rota existe, mas o contato, a coluna ou o funil pedido não foi encontrado nesta empresa.</li>
            <li>{c("500")} — falha do servidor; repita depois e, se persistir, avise o suporte com o horário.</li>
          </ul>
        </div>

        <div className={classes.passo}>
          <b>6. Duas dicas que evitam chamado</b>
          <ul>
            <li>
              <b>Reenvio não duplica.</b> Chamar {c("/api/kanban/card")} ou
              {c(" /api/tags/add")} duas vezes com o mesmo número não cria um
              segundo card nem uma segunda etiqueta — pode configurar
              retentativa no n8n sem medo.
            </li>
            <li>
              <b>Texto vai como JSON, não como multipart.</b> No n8n o nó HTTP
              herda {c("multipart-form-data")} do nó que manda imagem; para
              mandar só texto, troque para JSON.
            </li>
          </ul>
        </div>

        <b>Todas as rotas</b>
        <Table size="small" className={classes.tabela}>
          <TableHead>
            <TableRow>
              <TableCell>Método</TableCell>
              <TableCell>Rota</TableCell>
              <TableCell>Para quê</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {ROTAS.map(([metodo, rota, paraQue, ancora]) => (
              <TableRow key={rota + metodo}>
                <TableCell className={classes.inline}>{metodo}</TableCell>
                <TableCell className={classes.inline}>
                  {ancora ? <a href={`#${ancora}`}>{rota}</a> : rota}
                </TableCell>
                <TableCell>{paraQue}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <span className={classes.suave}>
          Cada rota está detalhada abaixo, com um testador ao lado — cole o
          token uma vez e ele vale para a página inteira.
        </span>
      </Typography>
    </>
  );
};

export default ApiGuia;
