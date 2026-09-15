import React, { useState } from "react";
import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";

import { i18n } from "../../translate/i18n";
import { Button, CircularProgress, Grid, TextField, Typography } from "@material-ui/core";
import { Field, Form, Formik } from "formik";
import toastError from "../../errors/toastError";
import { toast } from "react-toastify";
// import api from "../../services/api";
import axios from "axios";
import ApiTester from "../../components/ApiTester";
import ApiTokensCard from "../../components/ApiTokensCard";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(2),
    paddingBottom: 100
  },
  mainHeader: {
    marginTop: theme.spacing(1),
  },
  elementMargin: {
    padding: theme.spacing(2),
  },
  formContainer: {
    maxWidth: 500,
  },
  textRight: {
    textAlign: "right"
  }
}));

const MessagesAPI = () => {
  const classes = useStyles();

  const [formMessageTextData,] = useState({ token: '', number: '', body: '' })
  const [formMessageMediaData,] = useState({ token: '', number: '', medias: '' })
  const [formAddTagData,] = useState({ token: '', number: '', tag: '' })
  const [file, setFile] = useState({})

  /*
   * O token vale para a página inteira.
   *
   * São nove chamadas documentadas aqui, e todas autenticam com o MESMO token
   * da conexão. Guardado em cada testador, experimentar a página significaria
   * colar 36 caracteres nove vezes — e quem faz isso uma vez não faz duas.
   *
   * Os três formulários antigos (texto, mídia e "adicionar tag") continuam com
   * o campo próprio deles: são Formik com `enableReinitialize`, e amarrá-los a
   * este estado faria o formulário se reinicializar a cada tecla digitada no
   * token, apagando o que a pessoa já tivesse escrito nos outros campos.
   */
  const [token, setToken] = useState("")

  /* Redirecionamento por plano removido em 2026-08-17 — ver Prompts. */

  const getEndpoint = () => {
    return process.env.REACT_APP_BACKEND_URL + '/api/messages/send'
  }

  const getTagEndpoint = () => {
    return process.env.REACT_APP_BACKEND_URL + '/api/tags/add'
  }

  const handleSendTextMessage = async (values) => {
    const { number, body } = values;
    const data = { number, body };
    try {
      await axios.request({
        url: getEndpoint(),
        method: 'POST',
        data,
        headers: {
          'Content-type': 'application/json',
          'Authorization': `Bearer ${values.token}`
        }
      })
      toast.success(i18n.t('messagesAPI.toasts.success'));
    } catch (err) {
      toastError(err);
    }
  }

  const handleSendMediaMessage = async (values) => {
    try {
      const firstFile = file[0];
      const data = new FormData();
      data.append('number', values.number);
      data.append('body', firstFile.name);
      data.append('medias', firstFile);
      await axios.request({
        url: getEndpoint(),
        method: 'POST',
        data,
        headers: {
          'Content-type': 'multipart/form-data',
          'Authorization': `Bearer ${values.token}`
        }
      })
      toast.success(i18n.t('messagesAPI.toasts.success'));
    } catch (err) {
      toastError(err);
    }
  }

  const handleAddTag = async (values) => {
    const { number, tag } = values;
    const data = { number, tag };
    try {
      await axios.request({
        url: getTagEndpoint(),
        method: 'POST',
        data,
        headers: {
          'Content-type': 'application/json',
          'Authorization': `Bearer ${values.token}`
        }
      })
      toast.success("Tag adicionada com sucesso!");
    } catch (err) {
      toastError(err);
    }
  }

  const renderFormAddTag = () => {
    return (
      <Formik
        initialValues={formAddTagData}
        enableReinitialize={true}
        onSubmit={(values, actions) => {
          setTimeout(async () => {
            await handleAddTag(values);
            actions.setSubmitting(false);
            actions.resetForm()
          }, 400);
        }}
        className={classes.elementMargin}
      >
        {({ isSubmitting }) => (
          <Form className={classes.formContainer}>
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}>
                <Field
                  as={TextField}
                  label="Token"
                  name="token"
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <Field
                  as={TextField}
                  label="Número"
                  name="number"
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12}>
                <Field
                  as={TextField}
                  label="Tag"
                  name="tag"
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12} className={classes.textRight}>
                <Button
                  type="submit"
                  color="primary"
                  variant="contained"
                  className={classes.btnWrapper}
                >
                  {isSubmitting ? (
                    <CircularProgress
                      size={24}
                      className={classes.buttonProgress}
                    />
                  ) : i18n.t('messagesAPI.buttons.send')}
                </Button>
              </Grid>
            </Grid>
          </Form>
        )}
      </Formik>
    )
  }

  const renderFormMessageText = () => {
    return (
      <Formik
        initialValues={formMessageTextData}
        enableReinitialize={true}
        onSubmit={(values, actions) => {
          setTimeout(async () => {
            await handleSendTextMessage(values);
            actions.setSubmitting(false);
            actions.resetForm()
          }, 400);
        }}
        className={classes.elementMargin}
      >
        {({ isSubmitting }) => (
          <Form className={classes.formContainer}>
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}>
                <Field
                  as={TextField}
                  label={i18n.t("messagesAPI.textMessage.token")}
                  name="token"
                  autoFocus
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <Field
                  as={TextField}
                  label={i18n.t("messagesAPI.textMessage.number")}
                  name="number"
                  autoFocus
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12}>
                <Field
                  as={TextField}
                  label={i18n.t("messagesAPI.textMessage.body")}
                  name="body"
                  autoFocus
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12} className={classes.textRight}>
                <Button
                  type="submit"
                  color="primary"
                  variant="contained"
                  className={classes.btnWrapper}
                >
                  {isSubmitting ? (
                    <CircularProgress
                      size={24}
                      className={classes.buttonProgress}
                    />
                  ) : i18n.t('messagesAPI.buttons.send')}
                </Button>
              </Grid>
            </Grid>
          </Form>
        )}
      </Formik>
    )
  }

  const renderFormMessageMedia = () => {
    return (
      <Formik
        initialValues={formMessageMediaData}
        enableReinitialize={true}
        onSubmit={(values, actions) => {
          setTimeout(async () => {
            await handleSendMediaMessage(values);
            actions.setSubmitting(false);
            actions.resetForm()
            document.getElementById('medias').files = null
            document.getElementById('medias').value = null
          }, 400);
        }}
        className={classes.elementMargin}
      >
        {({ isSubmitting }) => (
          <Form className={classes.formContainer}>
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}>
                <Field
                  as={TextField}
                  label={i18n.t("messagesAPI.mediaMessage.token")}
                  name="token"
                  autoFocus
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <Field
                  as={TextField}
                  label={i18n.t("messagesAPI.mediaMessage.number")}
                  name="number"
                  autoFocus
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  className={classes.textField}
                  required
                />
              </Grid>
              <Grid item xs={12}>
                <input type="file" name="medias" id="medias" required onChange={(e) => setFile(e.target.files)} />
              </Grid>
              <Grid item xs={12} className={classes.textRight}>
                <Button
                  type="submit"
                  color="primary"
                  variant="contained"
                  className={classes.btnWrapper}
                >
                  {isSubmitting ? (
                    <CircularProgress
                      size={24}
                      className={classes.buttonProgress}
                    />
                  ) : i18n.t('messagesAPI.buttons.send')}
                </Button>
              </Grid>
            </Grid>
          </Form>
        )}
      </Formik>
    )
  }

  return (
    <Paper
      className={classes.mainPaper}
      style={{marginLeft: "5px"}}
      // className={classes.elementMargin}
      variant="outlined"
    >
      <Typography variant="h5">
        {i18n.t('messagesAPI.labels.doc')}
      </Typography>
      <ApiTokensCard />
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        {i18n.t('messagesAPI.labels.method')}
      </Typography>
      <Typography component="div">
        <ol>
          <li>
            {i18n.t('messagesAPI.labels.textMessage')}
          </li>
          <li>
            {i18n.t('messagesAPI.labels.mediaMessage')}
          </li>
        </ol>
      </Typography>
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        {i18n.t('messagesAPI.labels.instructions')}
      </Typography>
      <Typography className={classes.elementMargin} component="div">
        <b>{i18n.t('messagesAPI.labels.observations')}</b><br />
        <ul>
          <li>{i18n.t('messagesAPI.labels.before1')} <br />{i18n.t('messagesAPI.labels.before2')}</li>
          <li>
            {i18n.t('messagesAPI.labels.numberDescription')}
            <ul>
              <li>{i18n.t('messagesAPI.labels.countryCode')}</li>
              <li>DDD</li>
              <li>{i18n.t('messagesAPI.labels.number')}</li>
            </ul>
          </li>
        </ul>
      </Typography>
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        {i18n.t('messagesAPI.labels.textMessage2')}
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>{i18n.t('messagesAPI.labels.textMessageInstructions')}</p>
            <b>Endpoint: </b> {getEndpoint()} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer token) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"5599999999999\", \"body\": \"Sua mensagem\" }"}
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          {renderFormMessageText()}
        </Grid>
      </Grid>
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        {i18n.t('messagesAPI.labels.mediaMessage2')}
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>{i18n.t('messagesAPI.labels.textMessageInstructions')}</p>
            <b>Endpoint: </b> {getEndpoint()} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer token) {i18n.t('messagesAPI.labels.e')} Content-Type (multipart/form-data) <br />
            <b>FormData: </b> <br />
            <ul>
              <li>
                <b>number: </b> 5599999999999
              </li>
              <li>
                <b>medias: </b> arquivo
              </li>
            </ul>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          {renderFormMessageMedia()}
        </Grid>
      </Grid>
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Adicionar Tag a um contato
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>Aplica uma tag ao atendimento do contato informado. Se a tag não existir, ela é criada automaticamente.</p>
            <b>Endpoint: </b> {getTagEndpoint()} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"5599999999999\", \"tag\": \"Cliente VIP\" }"} <br />
            <b>Opcional: </b> {"\"color\": \"#FF8800\""} (cor da tag, caso seja criada) <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões), o mesmo usado no envio de mensagens. Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          {renderFormAddTag()}
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Remover Tag de um contato
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Tira a tag do atendimento do contato. A tag continua cadastrada —
              sai só o vínculo com aquele atendimento.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/tags/remove'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"5599999999999\", \"tag\": \"Cliente VIP\" }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="POST"
              path="/api/tags/remove"
              token={token}
              onToken={setToken}
              fields={[
                { name: "number", label: "Número", required: true, placeholder: "5599999999999" },
                { name: "tag", label: "Tag", required: true, placeholder: "Cliente VIP" }
              ]}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Campos personalizados do card (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Preenche campos personalizados no card do Kanban (ex.: valor do
              negócio, origem, vendedor). O card é identificado pelo número do
              contato (atendimento ativo) ou por <code>ticketId</code>. É
              <b> upsert por nome</b>: reenviar o mesmo campo atualiza o valor.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/custom-fields'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body (objeto): </b> {"{ \"number\": \"5599999999999\", \"fields\": { \"Valor\": \"R$ 1.500\", \"Origem\": \"Instagram\" } }"} <br />
            <b>Body (array): </b> {"{ \"ticketId\": 123, \"fields\": [ { \"name\": \"Valor\", \"value\": \"R$ 1.500\" } ] }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="POST"
              path="/api/kanban/custom-fields"
              token={token}
              onToken={setToken}
              json
              jsonExemplo={'{\n  "number": "5599999999999",\n  "fields": { "Valor": "R$ 1.500" }\n}'}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Mover card no pipeline (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Move um card para uma coluna do pipeline. O card é identificado
              pelo número do contato (atendimento ativo) ou por <code>ticketId</code>;
              a coluna, pelo nome (<code>column</code>) ou por <code>tagId</code>.
              Dispara as automações "ao entrar" da coluna de destino.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/move'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body (por nome): </b> {"{ \"number\": \"5599999999999\", \"column\": \"Agendamento\" }"} <br />
            <b>Body (por id): </b> {"{ \"ticketId\": 123, \"tagId\": 7 }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="POST"
              path="/api/kanban/move"
              token={token}
              onToken={setToken}
              fields={[
                { name: "number", label: "Número", placeholder: "5599999999999", ajuda: "ou use ticketId" },
                { name: "ticketId", label: "ticketId", placeholder: "123" },
                { name: "column", label: "Coluna (nome)", placeholder: "Agendamento", ajuda: "ou use tagId" },
                { name: "tagId", label: "tagId", placeholder: "7" }
              ]}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Criar card no pipeline (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Cria o card de uma vez: contato, atendimento e coluna. É o passo
              anterior ao <code>/move</code>, que só move o que já existe. O
              atendimento nasce <b>fechado</b> (aparece no funil, não entra na
              FixIA); quando a pessoa escrever, reabre sozinho. Chamar de novo
              com o mesmo número não cria um segundo card.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/card'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"92 99401-3297\", \"name\": \"Maria\", \"column\": \"Novo lead\" }"} <br />
            <b>Opcionais: </b> <code>email</code>, <code>tagId</code> (no lugar de column),
            <code> pipeline</code> ou <code>pipelineId</code> (funil; sem ele vale o da conexão),
            <code> value</code> (valor do negócio), <code>fields</code> (campos do card: {"{ \"Origem\": \"Site\" }"}) <br />
            <b>Retorna: </b> {"{ ticketId, uuid, contactId, jaExistia, column, pipelineId }"} — 201 criado, 200 já existia
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="POST"
              path="/api/kanban/card"
              token={token}
              onToken={setToken}
              fields={[
                { name: "number", label: "Número", placeholder: "92 99401-3297", ajuda: "com DDD; o 55 entra sozinho" },
                { name: "name", label: "Nome", placeholder: "Maria" },
                { name: "column", label: "Coluna (nome)", placeholder: "Novo lead", ajuda: "em branco = raia padrão" },
                { name: "pipeline", label: "Funil (nome)", placeholder: "Vendas", ajuda: "em branco = o da conexão" },
                { name: "value", label: "Valor", placeholder: "1500" }
              ]}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Consultar lead do pipeline (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Retorna os dados do lead (card): id do atendimento, coluna do
              pipeline, número e nome. O lead é localizado pelo número do contato
              (atendimento ativo) ou por <code>ticketId</code>.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/lead?number=5599999999999'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> GET <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) <br />
            <b>Query: </b> <code>number</code> (ou <code>ticketId</code>) <br />
            <b>Retorno: </b> {"{ \"id\": 123, \"column\": \"Agendamento\", \"number\": \"5599999999999\", \"name\": \"Fulano\" }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="GET"
              path="/api/kanban/lead"
              token={token}
              onToken={setToken}
              fields={[
                { name: "number", label: "Número", placeholder: "5599999999999", ajuda: "ou use ticketId" },
                { name: "ticketId", label: "ticketId", placeholder: "123" }
              ]}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Consultar produtos no estoque
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Consulta o catálogo da loja — feita para o agente de IA responder
              perguntas como <i>"vocês têm tela de iPhone 11? quanto custa?"</i>{" "}
              sem inventar. A busca aceita as palavras em <b>qualquer ordem</b>:
              <code> iphone 11 tela</code> encontra <i>"Tela iPhone 11
              Original"</i>. Produto inativo não aparece, e quem tem saldo vem
              primeiro.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + "/api/products/search?q=tela+iphone+11"} <br />
            <b>{i18n.t("messagesAPI.labels.method2")}: </b> GET <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) <br />
            <b>Query: </b> <code>q</code> (obrigatório) · <code>quantidade=true</code> (opcional) · <code>limit</code> (padrão 10, máximo 25) <br />
            <b>Retorno: </b> {'{ "products": [ { "name": "Tela iPhone 11 Original", "sku": "TL11", "unit": "UN", "price": 389.9, "available": true } ], "count": 1 }'} <br />
            <p style={{ marginBottom: 0 }}>
              <small>
                <b>Somente leitura:</b> esta rota não movimenta estoque. A baixa
                das peças acontece pela Ordem de Serviço.
                <br />
                <b>available</b> responde "tem ou não tem", e o <b>saldo exato
                vem por padrão</b> — passe <code>quantidade=false</code> para
                esconder. Quem recebe a resposta é o agente da sua loja; o que
                ele conta ao cliente é decisão do prompt dele. Serviço aparece
                sempre disponível: mão de obra não acaba.
                <br />
                <b>Busca vazia devolve erro 400</b>, e não uma lista vazia —
                assim o agente não responde "não temos" a uma consulta que nunca
                chegou a ser feita.
                <br />
                <b>Acento não conta</b>, nos dois sentidos:{" "}
                <code>camera</code> encontra <i>"CÂMERA"</i> e{" "}
                <code>câmera</code> encontra <i>"CAMERA"</i>. O cliente não
                acentua no WhatsApp, e o cadastro acentua às vezes.
              </small>
            </p>
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="GET"
              path="/api/products/search"
              token={token}
              onToken={setToken}
              fields={[
                { name: "q", label: "Busca", required: true, placeholder: "tela iphone 11", ajuda: "as palavras valem em qualquer ordem", largura: 12 },
                { name: "limit", label: "limit", placeholder: "10", ajuda: "máximo 25" },
                { name: "quantidade", label: "quantidade", placeholder: "false", ajuda: "false esconde o saldo" }
              ]}
            />
          </div>
        </Grid>
      </Grid>
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Consultar os números dos relatórios
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Devolve o <b>resumo</b> da tela de Relatórios — os mesmos números
              dos cartões — para uso em automação, planilha ou pelo agente de
              IA. São valores agregados: quantos atendimentos, situação, tempo
              até a 1ª resposta, respostas pelo celular e pelo CRM, taxa de
              agendamento, quem está parado na fila de Suporte e os motivos de
              finalização. A <b>lista</b> de atendimentos não sai por aqui.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + "/api/reports/summary?periodo=hoje"} <br />
            <b>{i18n.t("messagesAPI.labels.method2")}: </b> GET <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) <br />
            <b>Query: </b> <code>periodo</code> (padrão <code>30d</code>) · <code>dateFrom</code> / <code>dateTo</code> · <code>conexao=atual</code> · filtros opcionais <br />
            <b>Períodos: </b> <code>hoje</code> · <code>ontem</code> · <code>7d</code> · <code>14d</code> · <code>30d</code> · <code>90d</code> · <code>mes</code> · <code>mes-anterior</code> · <code>tudo</code> <br />
            <b>Retorno: </b> {'{ "escopo": { "companyId": 21, "apenasEstaConexao": false }, "periodo": { "atalho": "hoje", "de": "2026-08-24", "ate": "2026-08-24" }, "resumo": { "total": 42, "open": 12, "pending": 3, "closed": 27, "firstResponseMedian": 0.5, "scheduledRate": 8.3, "answerChannel": { "phone": 30, "crm": 4 }, "byCloseReason": [ { "id": 3, "name": "Venda concluída", "total": 18 } ] } }'} <br />
            <p style={{ marginBottom: 0 }}>
              <small>
                <b>São os mesmos números da tela de Relatórios.</b> A conta é
                uma só, compartilhada com o painel — não há como esta resposta
                divergir do que você vê lá.
                <br />
                <b>O período padrão é os últimos 30 dias</b>, contando hoje. Sem
                isso, quem perguntasse "como foi hoje?" receberia o total desde
                sempre — um número real, mas de outro recorte. Para a base
                inteira, peça <code>periodo=tudo</code>. A resposta sempre
                repete o período que valeu, no campo <code>periodo</code>.
                <br />
                <b>Período escrito errado devolve erro 400</b> com a lista de
                opções, e não o período padrão calado: o número do mês
                apresentado como sendo o da semana é pior do que um erro.
                <br />
                <b>Os números são da empresa inteira.</b> Para recortar só neste
                número de WhatsApp, use <code>conexao=atual</code> — útil para
                quem tem duas conexões com agentes diferentes.
                <br />
                <b>Filtros opcionais</b>, os mesmos da tela:{" "}
                <code>status</code> (open, pending, closed) ·{" "}
                <code>tagIds</code> e <code>tagMode</code> (any, all) ·{" "}
                <code>userIds</code> · <code>whatsappIds</code> ·{" "}
                <code>closeReasonIds</code> · <code>platforms</code> ·{" "}
                <code>answeredVia</code> · <code>scheduled</code> ·{" "}
                <code>supportWait</code>.
                <br />
                <b>A mesma pergunta é respondida do cache por 60 segundos.</b> É
                de propósito: a consulta é pesada e esta rota nasceu para ser
                chamada em laço. Para número ao vivo, use a tela.
              </small>
            </p>
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="GET"
              path="/api/reports/summary"
              token={token}
              onToken={setToken}
              fields={[
                { name: "periodo", label: "periodo", placeholder: "hoje", ajuda: "padrão 30d; veja a lista acima" },
                { name: "conexao", label: "conexao", placeholder: "atual", ajuda: "vazio = empresa inteira" },
                { name: "dateFrom", label: "dateFrom", placeholder: "2026-08-01", ajuda: "vence o periodo" },
                { name: "dateTo", label: "dateTo", placeholder: "2026-08-24" },
                { name: "status", label: "status", placeholder: "open" },
                { name: "answeredVia", label: "answeredVia", placeholder: "phone" }
              ]}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Listar templates aprovados
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Os modelos que a Meta já aprovou nesta conexão, com o nome, o
              idioma e o corpo. É por aqui que a automação descobre o
              <code> templateName</code> que ela precisa mandar no envio abaixo
              — nome digitado à mão erra, e o erro só aparece na recusa.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/message-template'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> GET <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) <br />
            <b>Query: </b> <code>searchParam</code> (opcional, filtra pelo nome) <br />
            <small>
              Só conexões <b>official</b> e <b>iasolution</b> têm template;
              nas outras a resposta é 400. O Instagram não tem, e não vai ter —
              lá não existe HSM.
            </small>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="GET"
              path="/api/message-template"
              token={token}
              onToken={setToken}
              fields={[
                { name: "searchParam", label: "searchParam", placeholder: "orcamento", ajuda: "vazio = todos", largura: 12 }
              ]}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Enviar template (inicia conversa fora da janela de 24h)
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              O único caminho que fala com um contato quando a janela de 24h da
              Meta já fechou. Cria o contato e o atendimento se não existirem.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/message-template/send'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"5599999999999\", \"templateName\": \"orcamento_lead\", \"languageCode\": \"pt_BR\" }"} <br />
            <b>Com variáveis: </b> {"\"manualVariables\": { \"1\": \"João\", \"2\": \"iPhone 13\" }"} <br />
            <p style={{ marginBottom: 0 }}>
              <small>
                <b>As variáveis casam por POSIÇÃO</b>, e é o servidor que monta
                os parâmetros — mande o número do marcador como chave
                (<code>"1"</code>, <code>"2"</code>), não o nome do campo.
                Faltando uma, a Meta recusa com o erro 132000.
                <br />
                <b>Quebra de linha e mais de quatro espaços seguidos</b> são
                achatados antes de sair, em vez de a mensagem falhar — colar um
                endereço de duas linhas é o caso mais comum do mundo.
              </small>
            </p>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="POST"
              path="/api/message-template/send"
              token={token}
              onToken={setToken}
              json
              jsonExemplo={'{\n  "number": "5599999999999",\n  "templateName": "orcamento_lead",\n  "languageCode": "pt_BR",\n  "manualVariables": { "1": "João" }\n}'}
            />
          </div>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Gravar a ficha do cliente
      </Typography>
      <Grid container>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              A ficha que o agente de IA divide com a equipe (endereço,
              aparelho, interesse). É <b>upsert por campo</b>, e a resposta
              devolve a ficha inteira com o <code>pinned</code> de cada linha.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/leads/ficha'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão ou token de API) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"5599999999999\", \"fields\": { \"Endereço\": \"Rua X, 100\" } }"} <br />
            <p style={{ marginBottom: 0 }}>
              <small>
                <b>Campo que a equipe fixou não é sobrescrito</b>, e a chamada
                não falha por isso: ele volta na resposta com
                <code> pinned: true</code>. É assim que o agente descobre o que
                não deve reescrever, mesmo que o aviso do CRM não tenha chegado.
                <br />
                <b>Só grava campo que a empresa cadastrou</b> em Configurações
                › Ficha do cliente. Com a lista vazia, nada é gravado.
              </small>
            </p>
          </Typography>
        </Grid>
        <Grid item xs={12} sm={6}>
          <Typography className={classes.elementMargin}>
            <b>{i18n.t('messagesAPI.labels.tests')}</b>
          </Typography>
          <div className={classes.elementMargin}>
            <ApiTester
              method="POST"
              path="/api/leads/ficha"
              token={token}
              onToken={setToken}
              json
              jsonExemplo={'{\n  "number": "5599999999999",\n  "fields": { "Endereço": "Rua X, 100" }\n}'}
            />
          </div>
        </Grid>
      </Grid>
    </Paper>
  );
};

export default MessagesAPI;
