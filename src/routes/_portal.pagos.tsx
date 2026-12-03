import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Undo2,
} from "lucide-react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { lista, useApiMutation, useHistorialPagos, usePagosPendientes } from "@/lib/queries";
import {
  fmtFechaIso,
  fmtMoney,
  hoyLocal,
  moverSemanas,
  type DepositoHotel,
  type GrupoPago,
} from "@/lib/store";
import { generarTxtPagos, gruposAPagos, LAYOUT_PAGOS_TXT } from "@/lib/pagos-txt";
import { showErrorDialog } from "@/components/ErrorDialog";
import { Paginacion, usePaginacion } from "@/components/portal/Paginacion";
import { DateField, Modal } from "./_portal.solicitar";

export const Route = createFileRoute("/_portal/pagos")({
  head: () => ({ meta: [{ title: "Pagos pendientes — CKL" }] }),
  component: PagosPendientes,
});

const DIA_CORTO = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const diaCorto = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${DIA_CORTO[new Date(y, m - 1, d).getDay()]} ${fmtFechaIso(iso)}`;
};
const noches = (n: number) => `${n} noche${n === 1 ? "" : "s"}`;

function PagosPendientes() {
  const { hasPerm } = useAuth();
  const permitido = hasPerm("pagos_pendientes");
  const [vista, setVista] = useState<"pendientes" | "historial">("pendientes");

  if (!permitido) {
    return <div className="ckl-card p-8 text-center text-sm">Sin permiso para acceder.</div>;
  }

  return (
    <div className="space-y-5">
      <div
        className="rounded-md border p-3 text-sm"
        style={{ background: "#DBEAFE", color: "#1D4ED8" }}
      >
        El hotel se le deposita al usuario. Cada corte junta los folios autorizados cuyo hospedaje
        empieza la semana siguiente, más los que quedaron atrasados, agrupados por persona con el
        total a depositar. Al depositar, marca el pago con su fecha y referencia.
      </div>

      <div className="flex gap-1 border-b" role="tablist">
        {(
          [
            ["pendientes", "Pendientes del corte"],
            ["historial", "Historial de depósitos"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={vista === k}
            onClick={() => setVista(k)}
            className="-mb-px border-b-2 px-3 py-2 text-sm font-medium"
            style={{
              borderColor: vista === k ? "var(--color-primary)" : "transparent",
              color: vista === k ? "var(--color-primary)" : undefined,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {vista === "pendientes" ? <Pendientes /> : <Historial />}
    </div>
  );
}

// ───────── Pendientes del corte ─────────
function Pendientes() {
  const { hasPerm } = useAuth();
  const [fechaCorte, setFechaCorte] = useState<string | null>(null); // null = corte de hoy
  const { data, isLoading } = usePagosPendientes(fechaCorte);
  const grupos = lista(data?.grupos);
  const { visibles, paginacion } = usePaginacion(grupos);
  const [pagar, setPagar] = useState<GrupoPago | null>(null);

  const hoteles = grupos.reduce((a, g) => a + g.estancias.length, 0);
  const atrasados = grupos.reduce((a, g) => a + g.estancias.filter((e) => e.atrasado).length, 0);
  const sinCuenta = grupos.filter((g) => !g.clabe).length;
  const esCorteActual = !!data && data.corte <= data.hoy && data.hoy < data.semana_fin;

  const mover = (semanas: number) => data && setFechaCorte(moverSemanas(data.corte, semanas));

  // TXT de pago masivo del corte: una línea por persona con CLABE válida. El formato (layout) es provisional y vive
  // en LAYOUT_PAGOS_TXT (src/lib/pagos-txt.ts). Quien no tiene CLABE válida no frena el archivo: se avisa quién quedó fuera.
  const exportarTxt = () => {
    if (!data) return;
    const r = generarTxtPagos(gruposAPagos(grupos, data.corte), LAYOUT_PAGOS_TXT);
    const fuera = r.omitidos.map((o) => `${o.beneficiario} (${o.motivo})`).join("; ");
    if (!r.lineas) {
      showErrorDialog(
        r.omitidos.length
          ? `No se generó el TXT: ninguna persona del corte tiene CLABE válida. ${fuera}.`
          : "No hay pagos en este corte.",
      );
      return;
    }
    const url = URL.createObjectURL(new Blob([r.contenido], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pagos_hotel_corte_${data.corte}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`TXT descargado: ${r.lineas} depósito${r.lineas === 1 ? "" : "s"} por ${fmtMoney(r.total)}.`);
    if (r.omitidos.length) {
      toast.warning(`No se incluyó a ${r.omitidos.length} persona${r.omitidos.length === 1 ? "" : "s"}: ${fuera}.`, {
        duration: 15000,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="ckl-card flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex items-center gap-2">
          <button className="ckl-btn-ghost" onClick={() => mover(-1)} aria-label="Corte anterior">
            <ChevronLeft size={16} />
          </button>
          <div>
            <div className="text-sm font-semibold">
              {data ? `Corte del ${diaCorto(data.corte)}` : "Cargando corte…"}
              {esCorteActual && (
                <span
                  className="ckl-badge ml-2"
                  style={{ background: "#DCFCE7", color: "#166534" }}
                >
                  Corte actual
                </span>
              )}
            </div>
            {data && (
              <div className="text-xs text-muted-foreground">
                Hospedajes del {diaCorto(data.semana_inicio)} al {diaCorto(data.semana_fin)} · Día
                de depósito: {data.dia_deposito}
                {data.pagos_desde > "1900-01-01" &&
                  ` · Se paga por depósito desde el ${fmtFechaIso(data.pagos_desde)}`}
              </div>
            )}
          </div>
          <button className="ckl-btn-ghost" onClick={() => mover(1)} aria-label="Corte siguiente">
            <ChevronRight size={16} />
          </button>
          {fechaCorte && !esCorteActual && (
            <button className="ckl-btn-outline" onClick={() => setFechaCorte(null)}>
              Ir al corte actual
            </button>
          )}
        </div>
        <div className="flex flex-col items-end gap-0.5">
          <button className="ckl-btn-outline" onClick={exportarTxt} disabled={!grupos.length}>
            <Download size={14} /> Exportar TXT
          </button>
          {LAYOUT_PAGOS_TXT.provisional && (
            <span className="text-[10px] text-muted-foreground">Layout provisional: se ajustará al formato del banco.</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Total a depositar" valor={fmtMoney(data?.total ?? 0)} fuerte />
        <Tile label="Personas" valor={String(grupos.length)} />
        <Tile label="Hoteles" valor={String(hoteles)} />
        <Tile label="Atrasados" valor={String(atrasados)} alerta={atrasados > 0} />
      </div>

      {sinCuenta > 0 && (
        <div
          className="flex items-start gap-2 rounded-md border p-3 text-sm"
          style={{ background: "#FEF3C7", color: "#92400E", borderColor: "#F59E0B" }}
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            {sinCuenta} persona(s) sin cuenta bancaria registrada.{" "}
            {hasPerm("gestionar_usuarios") ? (
              <Link to="/usuarios" className="font-semibold underline">
                Captúrala en Usuarios.
              </Link>
            ) : (
              "Pide al administrador que la capture en Usuarios."
            )}
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="ckl-card p-6 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : grupos.length === 0 ? (
        <div className="ckl-card p-6 text-center text-sm text-muted-foreground">
          No hay hoteles por pagar en este corte.
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {visibles.map((g) => (
              <TarjetaPersona key={g.user_id} g={g} onPagar={() => setPagar(g)} />
            ))}
          </div>
          <Paginacion {...paginacion} />
        </>
      )}

      {pagar && data && (
        <MarcarPagado grupo={pagar} corte={data.corte} onClose={() => setPagar(null)} />
      )}
    </div>
  );
}

function Tile({
  label,
  valor,
  fuerte,
  alerta,
}: {
  label: string;
  valor: string;
  fuerte?: boolean;
  alerta?: boolean;
}) {
  return (
    <div className="ckl-card p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div
        className={fuerte ? "text-xl font-bold" : "text-lg font-semibold"}
        style={{ color: fuerte ? "var(--color-primary)" : alerta ? "#B45309" : undefined }}
      >
        {valor}
      </div>
    </div>
  );
}

const copiar = async (texto: string) => {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success("CLABE copiada.");
  } catch {
    showErrorDialog("No se pudo copiar la CLABE. Selecciónala y cópiala a mano.");
  }
};

function TarjetaPersona({ g, onPagar }: { g: GrupoPago; onPagar: () => void }) {
  return (
    <div className="ckl-card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 font-semibold">
            {g.usuario}
            {g.atrasado && (
              <span className="ckl-badge" style={{ background: "#FEF3C7", color: "#B45309" }}>
                Incluye atrasados
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground">{g.correo}</div>
          <div className="mt-1 text-xs">
            {g.clabe ? (
              <span className="inline-flex flex-wrap items-center gap-1">
                <span className="font-medium">{g.banco}</span>
                <span className="font-mono">{g.clabe}</span>
                <button
                  className="rounded p-1 hover:bg-secondary"
                  onClick={() => copiar(g.clabe!)}
                  aria-label={`Copiar CLABE de ${g.usuario}`}
                  title="Copiar CLABE"
                >
                  <Copy size={12} />
                </button>
              </span>
            ) : (
              <span style={{ color: "#B45309" }}>Sin cuenta bancaria registrada</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              A depositar
            </div>
            <div className="text-lg font-bold" style={{ color: "var(--color-primary)" }}>
              {fmtMoney(g.total)}
            </div>
          </div>
          <button className="ckl-btn-primary" onClick={onPagar}>
            <CheckCircle2 size={14} /> Marcar pagado
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-secondary/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Folio</th>
              <th className="px-3 py-2">Hotel</th>
              <th className="px-3 py-2">Estancia</th>
              <th className="px-3 py-2">Tarifa</th>
              <th className="px-3 py-2 text-right">Monto</th>
            </tr>
          </thead>
          <tbody>
            {g.estancias.map((e) => (
              <tr key={e.estancia_id} className="border-t">
                <td className="px-3 py-2 font-medium">
                  {e.folio}
                  {e.atrasado && (
                    <span
                      className="ckl-badge ml-1"
                      style={{ background: "#FEF3C7", color: "#B45309" }}
                    >
                      Atrasado
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <div>{e.hotel}</div>
                  <div className="text-xs text-muted-foreground">
                    {e.destino}
                    {e.tipo_habitacion === "doble" ? " · Habitación doble" : ""}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {fmtFechaIso(e.fecha_inicio)} – {fmtFechaIso(e.fecha_fin)}
                  <div className="text-xs text-muted-foreground">{noches(e.noches)}</div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{fmtMoney(e.tarifa)} / noche</td>
                <td className="px-3 py-2 text-right font-medium">{fmtMoney(e.monto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MarcarPagado({
  grupo,
  corte,
  onClose,
}: {
  grupo: GrupoPago;
  corte: string;
  onClose: () => void;
}) {
  const [elegidas, setElegidas] = useState<Set<string>>(
    () => new Set(grupo.estancias.map((e) => e.estancia_id)),
  );
  const [fechaPago, setFechaPago] = useState(hoyLocal());
  const [referencia, setReferencia] = useState("");
  const [notas, setNotas] = useState("");
  const total = grupo.estancias
    .filter((e) => elegidas.has(e.estancia_id))
    .reduce((a, e) => a + e.monto, 0);

  const guardar = useApiMutation(
    () =>
      api.post("/pagos-hotel", {
        estancias: [...elegidas],
        corte,
        fecha_pago: fechaPago,
        referencia,
        notas,
      }),
    {
      onSuccess: () => {
        toast.success(`Depósito a ${grupo.usuario} registrado.`);
        onClose();
      },
    },
  );

  const enviar = () => {
    if (!elegidas.size) return showErrorDialog("Elige al menos un hotel a pagar.");
    if (!fechaPago) return showErrorDialog("Captura la fecha de pago.");
    if (!referencia.trim()) return showErrorDialog("Captura la referencia del depósito.");
    guardar.mutate();
  };

  const alternar = (id: string) =>
    setElegidas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Modal onClose={onClose}>
      <h3 className="text-base font-semibold">Marcar pagado</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {grupo.usuario}
        {grupo.clabe ? ` · ${grupo.banco} ${grupo.clabe}` : " · sin cuenta bancaria registrada"}
      </p>

      <fieldset className="mt-4 space-y-2">
        <legend className="ckl-label">Hoteles incluidos en el depósito</legend>
        {grupo.estancias.map((e) => (
          <label key={e.estancia_id} className="flex items-start gap-2 rounded border p-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={elegidas.has(e.estancia_id)}
              onChange={() => alternar(e.estancia_id)}
            />
            <span className="flex-1">
              <span className="font-medium">{e.folio}</span> · {e.hotel}
              <span className="block text-xs text-muted-foreground">
                {fmtFechaIso(e.fecha_inicio)} – {fmtFechaIso(e.fecha_fin)} · {noches(e.noches)}
              </span>
            </span>
            <span className="font-medium">{fmtMoney(e.monto)}</span>
          </label>
        ))}
      </fieldset>

      <div className="mt-4 grid gap-3">
        <div>
          <label className="ckl-label">Fecha de pago</label>
          <DateField value={fechaPago} onChange={setFechaPago} />
        </div>
        <div>
          <label className="ckl-label" htmlFor="ref-deposito">
            Referencia del depósito
          </label>
          <input
            id="ref-deposito"
            className="ckl-input"
            value={referencia}
            maxLength={100}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Folio o referencia de la transferencia"
          />
        </div>
        <div>
          <label className="ckl-label" htmlFor="notas-deposito">
            Notas (opcional)
          </label>
          <textarea
            id="notas-deposito"
            className="ckl-input"
            rows={2}
            maxLength={500}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
          />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="text-sm">
          Total: <span className="font-bold">{fmtMoney(total)}</span>
        </div>
        <div className="flex gap-2">
          <button className="ckl-btn-outline" onClick={onClose}>
            Cancelar
          </button>
          <button className="ckl-btn-primary" onClick={enviar} disabled={guardar.isPending}>
            Registrar pago
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ───────── Historial de depósitos ─────────
function Historial() {
  const hoy = hoyLocal();
  const [desde, setDesde] = useState(moverSemanas(hoy, -12));
  const [hasta, setHasta] = useState(hoy);
  const [abierto, setAbierto] = useState<string | null>(null);
  const { data, isLoading } = useHistorialPagos({ desde, hasta });
  const depositos = lista(data);
  const { visibles, paginacion } = usePaginacion(depositos);
  const total = useMemo(() => depositos.reduce((a, d) => a + d.total, 0), [depositos]);

  const deshacer = useApiMutation((id: string) => api.del(`/pagos-hotel/depositos/${id}`), {
    onSuccess: () => toast.success("Depósito eliminado: sus hoteles regresaron a pendientes."),
  });
  const confirmarDeshacer = (d: DepositoHotel) => {
    if (
      !confirm(
        `¿Deshacer el depósito a ${d.usuario} (${fmtMoney(d.total)}, ref. ${d.referencia})? Sus hoteles regresarán a pendientes.`,
      )
    )
      return;
    deshacer.mutate(d.deposito_id);
  };

  const exportar = () => {
    const filas = depositos.flatMap((d) =>
      d.estancias.map((e) => ({
        "Fecha de pago": fmtFechaIso(d.fecha_pago),
        Corte: fmtFechaIso(d.corte),
        Usuario: d.usuario,
        Referencia: d.referencia,
        Folio: e.folio,
        Sociedad: e.empresa,
        Hotel: e.hotel,
        Destino: e.destino,
        Entrada: fmtFechaIso(e.fecha_inicio),
        Salida: fmtFechaIso(e.fecha_fin),
        Noches: e.noches,
        "Tarifa por noche": e.tarifa,
        Monto: e.monto,
        Registró: d.pagado_por,
        Notas: d.notas,
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), "Depósitos");
    XLSX.writeFile(wb, `depositos_hotel_${desde}_${hasta}.xlsx`);
    toast.success("Excel descargado.");
  };

  return (
    <div className="space-y-4">
      <div className="ckl-card flex flex-wrap items-end justify-between gap-3 p-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="ckl-label">Pagados desde</label>
            <DateField value={desde} onChange={setDesde} max={hasta} />
          </div>
          <div>
            <label className="ckl-label">Hasta</label>
            <DateField value={hasta} onChange={setHasta} min={desde} />
          </div>
          <div className="pb-2 text-sm">
            {depositos.length} depósito(s) ·{" "}
            <span className="font-semibold">{fmtMoney(total)}</span>
          </div>
        </div>
        <button className="ckl-btn-outline" onClick={exportar} disabled={!depositos.length}>
          <Download size={14} /> Exportar Excel
        </button>
      </div>

      {isLoading ? (
        <div className="ckl-card p-6 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : depositos.length === 0 ? (
        <div className="ckl-card p-6 text-center text-sm text-muted-foreground">
          No hay depósitos registrados en esas fechas.
        </div>
      ) : (
        <>
          <ul className="space-y-2">
            {visibles.map((d) => (
              <li key={d.deposito_id} className="ckl-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setAbierto(abierto === d.deposito_id ? null : d.deposito_id)}
                    aria-expanded={abierto === d.deposito_id}
                  >
                    <div className="font-semibold">{d.usuario}</div>
                    <div className="text-xs text-muted-foreground">
                      Pagado el {fmtFechaIso(d.fecha_pago)} · Ref. {d.referencia} · Corte{" "}
                      {fmtFechaIso(d.corte)} · {d.estancias.length} hotel(es) · registró{" "}
                      {d.pagado_por || "—"}
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{fmtMoney(d.total)}</span>
                    <button
                      className="ckl-btn-ghost"
                      onClick={() => confirmarDeshacer(d)}
                      title="Deshacer un depósito capturado por error"
                    >
                      <Undo2 size={14} /> Deshacer
                    </button>
                  </div>
                </div>
                {abierto === d.deposito_id && (
                  <div className="border-t px-3 py-2 text-sm">
                    {d.notas && (
                      <p className="mb-2 text-xs text-muted-foreground">Notas: {d.notas}</p>
                    )}
                    <ul className="space-y-1">
                      {d.estancias.map((e) => (
                        <li key={e.estancia_id} className="flex flex-wrap justify-between gap-2">
                          <span>
                            <span className="font-medium">{e.folio}</span> · {e.hotel} ·{" "}
                            {fmtFechaIso(e.fecha_inicio)} – {fmtFechaIso(e.fecha_fin)} (
                            {noches(e.noches)} × {fmtMoney(e.tarifa)})
                          </span>
                          <span className="font-medium">{fmtMoney(e.monto)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Paginacion {...paginacion} />
        </>
      )}
    </div>
  );
}
