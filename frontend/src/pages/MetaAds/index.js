import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";

import LinkOffIcon from "@material-ui/icons/LinkOff";
import TrendingUpOutlinedIcon from "@material-ui/icons/TrendingUpOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import MetaAdsConnectModal from "../../components/MetaAdsConnectModal";
import MetaConversionConfigModal from "../../components/MetaConversionConfigModal";
import SwapHorizOutlinedIcon from "@material-ui/icons/SwapHorizOutlined";
import Tag from "../../components/Tag";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

const COLUMNS = 6;

/**
 * Uma conta só devolve a venda à Meta se o token tiver as permissões de
 * eventos. Como isso não aparece em lugar nenhum da Meta depois de autorizar,
 * a tela mostra por conta — senão a falha só apareceria no primeiro
 * fechamento, semanas depois.
 */
const conversoesTag = (conversions, datasetProprio) => {
  // Com dataset próprio configurado, o envio não passa mais pelo token de
  // Anúncios — as permissões dele deixam de importar para a conversão.
  if (datasetProprio) return { cor: "#3FA45B", texto: "Dataset próprio" };
  if (conversions?.ready) return { cor: "#3FA45B", texto: "Ativas" };
  if (conversions?.known)
    return { cor: "#D14343", texto: "Faltam permissões" };
  return { cor: "#8A8A8A", texto: "Não verificado" };
};

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  muted: {
    color: theme.palette.type === "light" ? "#8A8A8A" : "#7A7A85",
    fontSize: "0.75rem",
  },
  conta: {
    fontFamily: "monospace",
    fontSize: "0.75rem",
  },
}));

// Um token de usuário de longa duração vence em ~60 dias. Avisar só no dia em
// que para é tarde: o relatório de campanha já teria buracos.
const DIAS_DE_AVISO = 10;

const validade = (expiresAt) => {
  if (!expiresAt) return { texto: "não vence", alerta: false };

  const dias = Math.ceil(
    (new Date(expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
  );

  if (dias < 0) return { texto: "expirado", alerta: true };
  if (dias <= DIAS_DE_AVISO)
    return { texto: `vence em ${dias} dia${dias === 1 ? "" : "s"}`, alerta: true };
  return { texto: `vence em ${dias} dias`, alerta: false };
};

const MetaAds = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [connectOpen, setConnectOpen] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [conversionConfig, setConversionConfig] = useState(null);
  const [removendo, setRemovendo] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const [contasRes, configRes] = await Promise.all([
        api.get("/meta-ads/accounts"),
        api.get("/meta-ads/conversion-config").catch(() => ({ data: null })),
      ]);
      setAccounts(contasRes.data?.accounts || []);
      setConversionConfig(configRes.data || null);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const handleRemover = async () => {
    try {
      await api.delete(`/meta-ads/accounts/${removendo.id}`);
      toast.success("Conta de anúncios desvinculada.");
      carregar();
    } catch (err) {
      toastError(err);
    }
    setRemovendo(null);
  };

  return (
    <MainContainer>
      <ConfirmationModal
        title={
          removendo &&
          `Desvincular ${removendo.name || removendo.adAccountId}?`
        }
        open={confirmOpen}
        onClose={setConfirmOpen}
        onConfirm={handleRemover}
      >
        Os atendimentos continuam guardando de qual anúncio vieram. O que se
        perde é o cruzamento com o gasto desta conta.
      </ConfirmationModal>

      <MetaAdsConnectModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        onSaved={carregar}
      />

      <MetaConversionConfigModal
        open={conversionOpen}
        onClose={() => setConversionOpen(false)}
        onSaved={carregar}
      />

      <MainHeader>
        <Title subtitle="Conecte a conta de anúncios da Meta para acompanhar de qual campanha vem cada atendimento.">
          Integrações de anúncios
        </Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<SwapHorizOutlinedIcon />}
            onClick={() => setConversionOpen(true)}
          >
            Conversões
          </Button>
          <Button
            variant="contained"
            color="primary"
            onClick={() => setConnectOpen(true)}
          >
            Conectar Meta
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Conta de anúncios</TableCell>
              <TableCell>Empresa no CRM</TableCell>
              <TableCell>Moeda</TableCell>
              <TableCell>Acesso</TableCell>
              <TableCell>Conversões</TableCell>
              <TableCell align="center">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {accounts.map((conta) => {
              const v = validade(conta.credential?.expiresAt);
              return (
                <TableRow key={conta.id} hover>
                  <TableCell>
                    <div>{conta.name || "—"}</div>
                    <div className={classes.conta}>{conta.adAccountId}</div>
                  </TableCell>
                  <TableCell>{conta.companyName || conta.companyId}</TableCell>
                  <TableCell>{conta.currency || "—"}</TableCell>
                  <TableCell>
                    <Tag color={v.alerta ? "#D14343" : "#3FA45B"}>
                      {v.texto}
                    </Tag>
                    {conta.credential?.label && (
                      <div className={classes.muted}>
                        {conta.credential.label}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {(() => {
                      const proprio = Boolean(conversionConfig?.active);
                      const c = conversoesTag(conta.conversions, proprio);
                      const faltando = conta.conversions?.missing || [];
                      return (
                        <Tooltip
                          title={
                            proprio
                              ? `As conversões vão para o dataset ${conversionConfig.datasetId}`
                              : conta.conversions?.ready
                              ? "Vendas fechadas no Kanban são devolvidas à Meta"
                              : faltando.length
                              ? `Falta autorizar: ${faltando.join(", ")}`
                              : "Não deu para conferir as permissões deste token"
                          }
                        >
                          <span>
                            <Tag color={c.cor}>{c.texto}</Tag>
                          </span>
                        </Tooltip>
                      );
                    })()}
                  </TableCell>
                  <TableCell align="center">
                    <Tooltip title="Desvincular esta conta">
                      <IconButton
                        size="small"
                        aria-label="Desvincular conta de anúncios"
                        onClick={() => {
                          setRemovendo(conta);
                          setConfirmOpen(true);
                        }}
                      >
                        <LinkOffIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              );
            })}

            {loading && <TableRowSkeleton columns={COLUMNS} />}

            {!loading && accounts.length === 0 && (
              <EmptyState
                colSpan={COLUMNS}
                icon={<TrendingUpOutlinedIcon />}
                title="Nenhuma conta conectada"
                description="Conecte a conta de anúncios da Meta para cruzar o gasto das campanhas com os atendimentos que elas geraram."
              />
            )}
          </TableBody>
        </Table>

        {!loading && accounts.length > 0 && user.super && (
          <Typography className={classes.muted} style={{ padding: 12 }}>
            Como super-admin você vê as contas de todas as empresas.
          </Typography>
        )}
      </Paper>
    </MainContainer>
  );
};

export default MetaAds;
