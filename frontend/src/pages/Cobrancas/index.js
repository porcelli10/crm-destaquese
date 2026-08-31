import React, { useContext, useState } from "react";

import Paper from "@material-ui/core/Paper";
import Tab from "@material-ui/core/Tab";
import Tabs from "@material-ui/core/Tabs";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";

import AReceber from "../../components/Settings/AReceber";
import ChargeRuleManager from "../../components/Settings/ChargeRuleManager";
import EmailIntegrationCard from "../../components/Settings/EmailIntegrationCard";
import BirthdayGreetingCard from "../../components/Settings/BirthdayGreetingCard";
import HistoricoDeCobrancas from "../../components/Settings/HistoricoDeCobrancas";

import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  /*
   * A página rola INTEIRA, como Relatórios e diferente das telas de listagem
   * onde só a tabela rola: aqui o conteúdo de cada aba tem altura muito
   * diferente (a régua é uma tabela editável, o e-mail é um formulário), e uma
   * área de altura fixa sobraria pixels numa e apertaria a outra.
   */
  areaDeRolagem: {
    flex: 1,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  papel: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  abas: {
    borderBottom: `1px solid ${theme.palette.borda}`,
    marginBottom: theme.spacing(3),
  },
  aviso: {
    fontSize: "0.875rem",
    lineHeight: 1.6,
    color: theme.palette.tintaSuave,
  },
}));

/**
 * Cobranças: tudo que o CRM manda sozinho para o cliente.
 *
 * ## Por que é uma área do menu, e não uma aba de Configurações
 *
 * Ela nasceu como três abas em Configurações (2026-08-31) e foi movida no mesmo
 * dia, a pedido do Fabio. A razão é o que a área contém: o **histórico** é
 * operacional — alguém abre para ver se o cliente foi avisado, do mesmo jeito
 * que abre o Caixa ou os Relatórios. Configuração é o que se toca uma vez;
 * isto se consulta.
 *
 * A régua, a conta de e-mail e o aniversário vieram junto porque se configuram
 * na MESMA sessão de trabalho: ligar a cobrança automática sem conectar o
 * e-mail liga um canal que não existe.
 *
 * ## Admin, como o Caixa e os Relatórios
 *
 * A tela mostra o que foi cobrado da empresa inteira e decide quanto ela gasta
 * com isso. O backend recusa quem não é admin em todas as rotas daqui — a
 * guarda na tela existe para não desenhar um botão que sempre erra.
 */
const Cobrancas = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const [aba, setAba] = useState("receber");

  if (user.profile !== "admin") {
    return (
      <MainContainer>
        <MainHeader>
          <Title subtitle="Cobrança automática, canais e aniversário">
            Cobranças
          </Title>
        </MainHeader>
        <Paper className={classes.papel} elevation={0}>
          <Typography className={classes.aviso}>
            Esta área é do administrador da empresa: ela mostra o que foi
            cobrado de todos os clientes e decide quanto a loja gasta com isso.
            Para cobrar um cliente, use o botão <strong>Cobrar</strong> no Caixa
            ou no menu da conversa.
          </Typography>
        </Paper>
      </MainContainer>
    );
  }

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="O que o CRM manda sozinho: régua, canais e aniversário">
          Cobranças
        </Title>
      </MainHeader>

      <div className={classes.areaDeRolagem}>
        <Paper className={classes.papel} elevation={0}>
          <Tabs
            value={aba}
            onChange={(_, v) => setAba(v)}
            indicatorColor="primary"
            textColor="primary"
            variant="scrollable"
            scrollButtons="auto"
            className={classes.abas}
          >
            {/*
              "A receber" primeiro, e é a aba que abre: é o que alguém vem
              fazer aqui — ver quem deve e cobrar. O histórico responde depois
              ("o cliente foi avisado?"), e o resto é configuração.
            */}
            <Tab label="A receber" value="receber" />
            <Tab label="Histórico" value="historico" />
            <Tab label="Régua de cobrança" value="regua" />
            <Tab label="Conta de e-mail" value="email" />
            <Tab label="Aniversário" value="aniversario" />
          </Tabs>

          {aba === "receber" && <AReceber />}
          {aba === "historico" && <HistoricoDeCobrancas />}
          {aba === "regua" && <ChargeRuleManager />}
          {aba === "email" && <EmailIntegrationCard />}
          {aba === "aniversario" && <BirthdayGreetingCard />}
        </Paper>
      </div>
    </MainContainer>
  );
};

export default Cobrancas;
