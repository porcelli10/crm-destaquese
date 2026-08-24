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
            <b>Headers: </b> Authorization (Bearer + token da conexão) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body: </b> {"{ \"number\": \"5599999999999\", \"tag\": \"Cliente VIP\" }"} <br />
            <b>Opcional: </b> {"\"color\": \"#FF8800\""} (cor da tag, caso seja criada) <br />
            <b>Remover tag: </b> POST {process.env.REACT_APP_BACKEND_URL + '/api/tags/remove'} com {"{ \"number\": \"5599999999999\", \"tag\": \"Cliente VIP\" }"} <br />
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
        Campos personalizados do card (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Preenche campos personalizados no card do Kanban (ex.: valor do
              negócio, origem, vendedor). O card é identificado pelo número do
              contato (atendimento ativo) ou por <code>ticketId</code>. É
              <b> upsert por nome</b>: reenviar o mesmo campo atualiza o valor.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/custom-fields'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body (objeto): </b> {"{ \"number\": \"5599999999999\", \"fields\": { \"Valor\": \"R$ 1.500\", \"Origem\": \"Instagram\" } }"} <br />
            <b>Body (array): </b> {"{ \"ticketId\": 123, \"fields\": [ { \"name\": \"Valor\", \"value\": \"R$ 1.500\" } ] }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Mover card no pipeline (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Move um card para uma coluna do pipeline. O card é identificado
              pelo número do contato (atendimento ativo) ou por <code>ticketId</code>;
              a coluna, pelo nome (<code>column</code>) ou por <code>tagId</code>.
              Dispara as automações "ao entrar" da coluna de destino.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/move'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> POST <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão) {i18n.t('messagesAPI.labels.e')} Content-Type (application/json) <br />
            <b>Body (por nome): </b> {"{ \"number\": \"5599999999999\", \"column\": \"Agendamento\" }"} <br />
            <b>Body (por id): </b> {"{ \"ticketId\": 123, \"tagId\": 7 }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Consultar lead do pipeline (Kanban)
      </Typography>
      <Grid container>
        <Grid item xs={12}>
          <Typography className={classes.elementMargin} component="div">
            <p>
              Retorna os dados do lead (card): id do atendimento, coluna do
              pipeline, número e nome. O lead é localizado pelo número do contato
              (atendimento ativo) ou por <code>ticketId</code>.
            </p>
            <b>Endpoint: </b> {process.env.REACT_APP_BACKEND_URL + '/api/kanban/lead?number=5599999999999'} <br />
            <b>{i18n.t('messagesAPI.labels.method2')}: </b> GET <br />
            <b>Headers: </b> Authorization (Bearer + token da conexão) <br />
            <b>Query: </b> <code>number</code> (ou <code>ticketId</code>) <br />
            <b>Retorno: </b> {"{ \"id\": 123, \"column\": \"Agendamento\", \"number\": \"5599999999999\", \"name\": \"Fulano\" }"} <br />
            <small><b>Token:</b> use o token da <b>conexão do WhatsApp</b> (menu Conexões). Não é o login do usuário.</small>
          </Typography>
        </Grid>
      </Grid>

      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Consultar produtos no estoque
      </Typography>
      <Grid container>
        <Grid item xs={12}>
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
            <b>Headers: </b> Authorization (Bearer + token da conexão) <br />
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
      </Grid>
      <Typography variant="h6" color="primary" className={classes.elementMargin}>
        Consultar os números dos relatórios
      </Typography>
      <Grid container>
        <Grid item xs={12}>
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
            <b>Headers: </b> Authorization (Bearer + token da conexão) <br />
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
      </Grid>
    </Paper>
  );
};

export default MessagesAPI;
