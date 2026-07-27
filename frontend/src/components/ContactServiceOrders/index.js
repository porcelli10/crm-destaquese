import React, { useCallback, useEffect, useState } from "react";

import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import Typography from "@material-ui/core/Typography";
import AddIcon from "@material-ui/icons/Add";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ServiceOrderModal from "../ServiceOrderModal";
import {
  statusLabel,
  statusColor,
  formatMoney,
  formatOrderNumber,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    padding: "6px 0",
    borderBottom: "1px solid #E5E2DA",
    cursor: "pointer",
  },
  number: {
    fontWeight: 700,
    fontSize: 12,
  },
  equipment: {
    fontSize: 11,
    color: "#888",
  },
  empty: {
    fontSize: 12,
    color: "#888",
    padding: "4px 0",
  },
}));

// Histórico de O.S. do contato, mostrado no drawer do atendimento.
const ContactServiceOrders = ({ contact, ticket }) => {
  const classes = useStyles();

  const [orders, setOrders] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(null);

  const fetchOrders = useCallback(async () => {
    if (!contact?.id) return;
    try {
      const { data } = await api.get("/service-orders", {
        params: { contactId: contact.id },
      });
      setOrders(data.serviceOrders || []);
    } catch (err) {
      toastError(err);
    }
  }, [contact]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const handleOpen = (id) => {
    setSelectedId(id);
    setModalOpen(true);
  };

  const handleClose = () => {
    setSelectedId(null);
    setModalOpen(false);
    fetchOrders();
  };

  return (
    <>
      <ServiceOrderModal
        open={modalOpen}
        onClose={handleClose}
        serviceOrderId={selectedId}
        initialData={{
          ticketId: ticket?.id,
          contactId: contact?.id,
          customerName: contact?.name || "",
          customerPhone: contact?.number || "",
        }}
        onSaved={fetchOrders}
      />

      {orders.length === 0 && (
        <Typography className={classes.empty}>
          Nenhuma O.S. para este cliente.
        </Typography>
      )}

      {orders.map((order) => (
        <div
          className={classes.row}
          key={order.id}
          onClick={() => handleOpen(order.id)}
        >
          <div>
            <div className={classes.number}>
              Nº {formatOrderNumber(order.number)} ·{" "}
              {formatMoney(order.totalValue)}
            </div>
            <div className={classes.equipment}>
              {[order.equipmentType, order.brand, order.model]
                .filter(Boolean)
                .join(" · ") || "Sem equipamento informado"}
            </div>
          </div>
          <Chip
            size="small"
            label={statusLabel(order.status)}
            style={{
              backgroundColor: statusColor(order.status),
              color: "#fff",
            }}
          />
        </div>
      ))}

      <Button
        size="small"
        color="primary"
        startIcon={<AddIcon />}
        onClick={() => handleOpen(null)}
        style={{ marginTop: 6 }}
      >
        Nova O.S.
      </Button>
    </>
  );
};

export default ContactServiceOrders;
