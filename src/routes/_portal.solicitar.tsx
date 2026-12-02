import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  X,
  CheckCircle2,
  AlertTriangle,
  Calendar as CalendarIcon,
  Phone,
  Mail,
  MapPin,
} from "lucide-react";
import { format, parseISO, isValid } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { showErrorDialog } from "@/components/ErrorDialog";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ESTADOS_MX,
  fmtMoney,
  tarifaHotel,
  fmtTarifa,
  type TipoHabitacion,
  type Hotel,
} from "@/lib/store";
import { api } from "@/lib/api";
import {
  useCatalogos, useConfig, useSolicitudDetalle, useBloqueoNuevaSolicitud, useApiMutation,
  lista, CONFIG_DEFAULTS,
} from "@/lib/queries";

// Ids locales de filas nuevas (el servidor los conserva o regenera).
const uid = (p = "") => p + crypto.randomUUID();

export const Route = createFileRoute("/_portal/solicitar")({
  validateSearch: (search: Record<string, unknown>): { editId?: string } => {
    const editId = typeof search.editId === "string" ? search.editId : undefined;
    return editId ? { editId } : {};
  },
  head: () => ({ meta: [{ title: "Solicitar viáticos — CKL" }] }),
  component: Solicitar,
});

const TIPOS = ["Comercial", "Auditoría", "Visita a tiendas", "Capacitación", "Expos", "Visita a proveedores", "Otros"];
const MEDIOS_FORANEO = ["Avión", "Autobús", "Tren", "Otro"];
const MEDIOS_LOCAL = ["Uber", "Taxi", "Metro", "Combi", "Otro"];

type Row = { id: string; tipo: string; monto: number };
type OtroRow = { id: string; concepto: string; monto: number };

// Una estancia de hotel dentro de un destino. Puede haber varias si el
// viajero cambia de hotel a mitad del destino. hotel_id identifica el hotel
// del catálogo elegido, independiente de si el monto es manual o no — así al
// activar "Monto manual" no se pierde de vista qué hotel se había elegido.
type HotelStay = {
  id: string;
  fecha_inicio: string;
  fecha_fin: string;
  monto: number;
  manual: boolean;
  hotel_id: number;
  // Tipo de habitación elegido (ausente = sencilla). Fija la tarifa predeterminada.
  tipo_habitacion?: TipoHabitacion;
  // Por qué se cambió el monto respecto al predeterminado (obligatorio si es distinto).
  motivo_cambio?: string;
};

// Gastos de automóvil de un destino: la gasolina se paga directo con la tarjeta de la
// empresa; la caseta se deposita al viajero.
type Automovil = { gasolina: number; caseta: number };

type Destino = {
  id: string;
  estado: string;
  fecha_inicio: string;
  fecha_fin: string;
  hoteles: HotelStay[];
  foraneo: Row[];
  local: Row[];
  otros: OtroRow[]; // "Vales"
  automovil: Automovil;
};

function newHotelStay(fecha_inicio = ""): HotelStay {
  return { id: uid("h_"), fecha_inicio, fecha_fin: "", monto: 0, manual: false, hotel_id: 0 };
}

function newDestino(): Destino {
  return {
    id: uid("d_"), estado: "Jalisco",
    fecha_inicio: "", fecha_fin: "",
    hoteles: [newHotelStay()],
    foraneo: [], local: [], otros: [],
    automovil: { gasolina: 0, caseta: 0 },
  };
}

// Reconstruye un Destino que regresa la API, tolerando el esquema
// anterior (hotel_monto/hotel_manual de un solo hotel) para poder editar
// solicitudes creadas antes de que existiera el arreglo `hoteles`.
function normalizeDestino(raw: any): Destino {
  const hoteles: HotelStay[] =
    Array.isArray(raw.hoteles) && raw.hoteles.length
      ? raw.hoteles.map((h: any) => ({ ...h, hotel_id: h.hotel_id ?? 0 }))
      : [
          {
            id: uid("h_"),
            fecha_inicio: raw.fecha_inicio ?? "",
            fecha_fin: raw.fecha_fin ?? "",
            monto: raw.hotel_monto ?? 0,
            manual: raw.hotel_manual ?? false,
            hotel_id: 0,
          },
        ];
  return {
    id: raw.id ?? uid("d_"),
    estado: raw.estado ?? "Jalisco",
    fecha_inicio: raw.fecha_inicio ?? "",
    fecha_fin: raw.fecha_fin ?? "",
    hoteles,
    foraneo: raw.foraneo ?? [],
    local: raw.local ?? [],
    otros: raw.otros ?? [],
    automovil: {
      gasolina: Number(raw.automovil?.gasolina) || 0,
      caseta: Number(raw.automovil?.caseta) || 0,
    },
  };
}

function daysBetween(a: string, b: string) {
  if (!a || !b) return 0;
  const d1 = new Date(a), d2 = new Date(b);
  return Math.max(0, Math.floor((d2.getTime() - d1.getTime()) / 86400000) + 1);
}

// Noches de hotel = días del rango - 1 (entrada y salida el mismo día no genera noche).
function nightsBetween(a: string, b: string) {
  return Math.max(0, daysBetween(a, b) - 1);
}

function Solicitar() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { editId } = Route.useSearch();
  const { data: catalogos } = useCatalogos();
  const hoteles = lista(catalogos?.hoteles);
  const { data: configData } = useConfig();
  const config = configData ?? CONFIG_DEFAULTS;

  // Solo se puede editar la propia solicitud mientras esté Abierta y sin
  // ninguna autorización/rechazo registrado — mismo criterio que "canEdit" en Estatus.
  const {
    data: detalle,
    isLoading: cargandoDetalle,
    isError: errorDetalle,
  } = useSolicitudDetalle(editId);
  const editing = useMemo(() => {
    if (!editId || !detalle) return null;
    const found = detalle.solicitud;
    const puedeEditar =
      found.user_id === user?.id &&
      found.estatus === "Abierto" &&
      !detalle.autorizaciones.some((a) => a.solicitud_id === found.folio);
    return puedeEditar ? found : null;
  }, [editId, detalle, user?.id]);

  useEffect(() => {
    if (!editId || !user) return;
    if (errorDetalle || (!cargandoDetalle && !editing)) {
      showErrorDialog("Esa solicitud ya no se puede editar.");
      nav({ to: "/estatus" });
    }
  }, [editId, editing, cargandoDetalle, errorDetalle, user, nav]);

  // El folio real lo asigna el servidor al guardar. Una solicitud nueva (no edición) se
  // bloquea si el usuario tiene 2 o más folios autorizados sin comprobar por completo:
  // aplica aunque llegue por el menú lateral o por URL directa, no solo por el botón
  // "Nueva solicitud".
  const { data: bloqueoData } = useBloqueoNuevaSolicitud(!editId);
  const bloqueoMsg = bloqueoData?.mensaje ?? null;
  useEffect(() => {
    if (editId || !user || !bloqueoMsg) return;
    showErrorDialog(bloqueoMsg);
    nav({ to: bloqueoData?.motivo === "no_autorizado" ? "/dashboard" : "/comprobacion" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, user?.id, bloqueoMsg]);

  const [folio, setFolio] = useState<string | null>(null);
  const today = new Date().toLocaleDateString("es-MX");
  const todayIso = new Date().toISOString().slice(0, 10);
  // Origen = estado (los 32 de ESTADOS_MX), igual que los destinos. Sin valor por omisión: el usuario lo elige.
  const [origenSel, setOrigen] = useState<string | null>(null);
  const origen = origenSel ?? "";
  // Al editar una solicitud antigua cuyo origen es una ciudad del catálogo anterior, se conserva como opción.
  const origenesDisponibles =
    origen && !ESTADOS_MX.includes(origen) ? [origen, ...ESTADOS_MX] : ESTADOS_MX;
  const [tipo, setTipo] = useState(TIPOS[0]);
  const [personas, setPersonasCount] = useState(1);
  // Un input por viajero (en vez de un solo texto libre) para que capturar
  // varios nombres no dependa de que el usuario use un separador consistente.
  const [nombresArr, setNombresArr] = useState<string[]>(() => [editId ? "" : (user?.nombre ?? "")]);
  // El usuario puede llegar después del primer render: se precarga su nombre si sigue vacío.
  useEffect(() => {
    if (editId || !user?.nombre) return;
    setNombresArr((arr) => (arr.length === 1 && !arr[0] ? [user.nombre] : arr));
  }, [editId, user?.nombre]);
  const setPersonas = (n: number) => {
    const count = Math.max(1, n);
    setPersonasCount(count);
    setNombresArr((arr) => {
      const next = arr.slice(0, count);
      while (next.length < count) next.push("");
      return next;
    });
  };
  const [motivo, setMotivo] = useState("");
  const [destinos, setDestinos] = useState<Destino[]>(() => [newDestino()]);
  const [showModal, setShowModal] = useState(false);

  // La solicitud a editar llega de forma asíncrona: se vuelca al formulario una sola vez.
  const [cargado, setCargado] = useState(false);
  useEffect(() => {
    if (!editing || !detalle || cargado) return;
    setCargado(true);
    setFolio(editing.folio);
    setOrigen(editing.origen);
    setTipo(editing.tipo_viaje);
    setPersonasCount(editing.personas_count);
    const partes = (editing.personas_nombres ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    setNombresArr(Array.from({ length: editing.personas_count }, (_, i) => partes[i] ?? ""));
    setMotivo(editing.motivo);
    setDestinos(detalle.destinos.length ? detalle.destinos.map(normalizeDestino) : [newDestino()]);
  }, [editing, detalle, cargado]);

  const updateD = (id: string, patch: Partial<Destino>) =>
    setDestinos((arr) => arr.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  const totals = useMemo(() => {
    let foraneo = 0,
      avion = 0,
      local = 0,
      otros = 0,
      gasolina = 0,
      caseta = 0,
      hotel = 0,
      diasTot = 0;
    for (const d of destinos) {
      for (const h of d.hoteles) {
        // El monto (venga del catálogo o sea manual) siempre es la tarifa por
        // noche: se multiplica por las noches de esa estancia.
        const tarifa = Number(h.monto) || 0;
        hotel += tarifa * nightsBetween(h.fecha_inicio, h.fecha_fin);
      }
      foraneo += d.foraneo.reduce((a, r) => a + (Number(r.monto) || 0), 0);
      avion += d.foraneo
        .filter((r) => r.tipo === "Avión")
        .reduce((a, r) => a + (Number(r.monto) || 0), 0);
      local += d.local.reduce((a, r) => a + (Number(r.monto) || 0), 0);
      otros += d.otros.reduce((a, r) => a + (Number(r.monto) || 0), 0);
      gasolina += Number(d.automovil.gasolina) || 0;
      caseta += Number(d.automovil.caseta) || 0;
      diasTot += daysBetween(d.fecha_inicio, d.fecha_fin);
    }
    const comida = diasTot * config.monto_comida_diario * personas;
    const automovil = gasolina + caseta;
    const total = comida + foraneo + local + otros + hotel + automovil;
    // Avión y Gasolina se pagan directo con la tarjeta corporativa: no se depositan al viajero.
    // El hotel SÍ se le deposita (Finanzas lo paga en el corte semanal, módulo Pagos pendientes) y
    // la caseta también: ambos quedan dentro del total a depositar.
    const pagoDirecto = avion + gasolina;
    const deposito = total - pagoDirecto;
    return {
      comida, foraneo, local, otros, hotel, avion, gasolina, caseta, automovil,
      total, pagoDirecto, deposito, diasTot,
    };
  }, [destinos, personas, config.monto_comida_diario]);

  const requiresFin = totals.total > config.umbral_finanzas;

  const guardarMut = useApiMutation(
    (body: unknown) =>
      editing
        ? api.put<{ folio: string }>(`/solicitudes/${editing.id}`, body)
        : api.post<{ folio: string }>("/solicitudes", body),
    {
      onSuccess: (res) => {
        setFolio(res.folio);
        toast.success(
          editing ? `Solicitud ${res.folio} actualizada.` : `Solicitud ${res.folio} registrada.`,
        );
        setShowModal(true);
      },
    },
  );

  const guardar = () => {
    if (guardarMut.isPending) return;
    if (!editing && bloqueoMsg) return showErrorDialog(bloqueoMsg);
    if (!origen) return showErrorDialog("Selecciona el estado de origen del viaje.");
    if (!motivo.trim()) return showErrorDialog("Captura el motivo del viaje.");
    for (let i = 0; i < destinos.length; i++) {
      const d = destinos[i];
      if (!d.fecha_inicio || !d.fecha_fin) return showErrorDialog(`Captura las fechas del destino ${i + 1}.`);
      if (d.fecha_inicio < todayIso) {
        return showErrorDialog(`La fecha de inicio del destino ${i + 1} no puede ser anterior a hoy.`);
      }
      if (d.fecha_fin < d.fecha_inicio) {
        return showErrorDialog(
          `La fecha fin del destino ${i + 1} no puede ser anterior a su fecha de inicio.`,
        );
      }
      if (i > 0 && d.fecha_inicio < destinos[i - 1].fecha_fin) {
        return showErrorDialog(`Las fechas del destino ${i + 1} se empalman con el destino ${i}.`);
      }
      for (let hi = 0; hi < d.hoteles.length; hi++) {
        const h = d.hoteles[hi];
        if (!h.monto) continue;
        if (!h.fecha_inicio || !h.fecha_fin) {
          return showErrorDialog(`Captura las fechas del hotel ${hi + 1} en el destino ${i + 1}.`);
        }
        if (h.fecha_fin < h.fecha_inicio) {
          return showErrorDialog(`El check-out del hotel ${hi + 1} (destino ${i + 1}) no puede ser anterior al check-in.`);
        }
        if (hi > 0 && h.fecha_inicio < d.hoteles[hi - 1].fecha_fin) {
          return showErrorDialog(`Las fechas del hotel ${hi + 1} se empalman con el hotel ${hi} (destino ${i + 1}).`);
        }
      }
      for (let hi = 0; hi < d.hoteles.length; hi++) {
        const h = d.hoteles[hi];
        const predeterminado = tarifaHotel(hoteles.find((x) => x.id === h.hotel_id), h.tipo_habitacion);
        if (h.manual && h.monto > 0 && h.monto !== predeterminado && !h.motivo_cambio?.trim()) {
          return showErrorDialog(
            `Captura el motivo del cambio de monto del hotel ${hi + 1} en el destino ${i + 1}.`,
          );
        }
      }
      // Un destino con al menos una noche requiere hotel, se haya tocado o no la
      // sección — y si ya se está cobrando hotel, ninguna estancia puede quedar
      // sin seleccionar (ni al inicio, en medio o al final). En conjunto deben
      // cubrir exactamente todo el rango del destino, sin huecos.
      const requiereHotel = nightsBetween(d.fecha_inicio, d.fecha_fin) > 0;
      const algunHotelUsado = d.hoteles.some((h) => h.monto > 0);
      if (requiereHotel || algunHotelUsado) {
        const fmtFecha = (iso: string) => format(parseISO(iso), "dd/MM/yyyy");
        for (let hi = 0; hi < d.hoteles.length; hi++) {
          if (!(d.hoteles[hi].monto > 0)) {
            return showErrorDialog(
              requiereHotel && !algunHotelUsado
                ? `Selecciona un hotel para el destino ${i + 1} (el viaje incluye noche(s) de hospedaje).`
                : `Falta seleccionar el hotel de la estancia ${hi + 1} en el destino ${i + 1}, o elimina esa fila si no la vas a usar.`,
            );
          }
        }
        if (d.hoteles[0].fecha_inicio !== d.fecha_inicio) {
          return showErrorDialog(
            `El primer hotel del destino ${i + 1} debe iniciar el ${fmtFecha(d.fecha_inicio)} (inicio del destino).`,
          );
        }
        for (let k = 1; k < d.hoteles.length; k++) {
          if (d.hoteles[k].fecha_inicio !== d.hoteles[k - 1].fecha_fin) {
            return showErrorDialog(
              `Hay un hueco entre las fechas de los hoteles del destino ${i + 1}. Cúbrelo o ajusta las fechas.`,
            );
          }
        }
        const ultimoHotel = d.hoteles[d.hoteles.length - 1];
        if (ultimoHotel.fecha_fin !== d.fecha_fin) {
          return showErrorDialog(
            `El último hotel del destino ${i + 1} debe terminar el ${fmtFecha(d.fecha_fin)} (fin del destino).`,
          );
        }
      }
    }
    const nombres = nombresArr.map((n) => n.trim()).filter(Boolean).join(", ");
    // El motivo solo se conserva en las estancias con monto manual distinto al predeterminado.
    const destinosGuardar = destinos.map((d) => ({
      ...d,
      hoteles: d.hoteles.map((h) => {
        const predeterminado = tarifaHotel(hoteles.find((x) => x.id === h.hotel_id), h.tipo_habitacion);
        const cambia = h.manual && h.monto > 0 && h.monto !== predeterminado;
        return { ...h, motivo_cambio: cambia ? h.motivo_cambio?.trim() || undefined : undefined };
      }),
    }));
    guardarMut.mutate({
      origen,
      tipo_viaje: tipo,
      motivo,
      personas_count: personas,
      personas_nombres: nombres,
      destinos: destinosGuardar,
    });
  };

  const esMartes = new Date().getDay() === 2;

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-24">
      {!esMartes && (
        <div
          className="flex items-center gap-2 rounded-md border px-4 py-3 text-sm"
          style={{
            background: "var(--color-warning-soft)",
            color: "var(--color-warning)",
            borderColor: "var(--color-warning)",
          }}
        >
          <AlertTriangle size={16} className="shrink-0" />
          <span>
            <b>Hoy no es martes.</b> Recuerda que las solicitudes preferentemente se capturan los
            martes.
          </span>
        </div>
      )}

      {/* General */}
      <section className="ckl-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {editing ? "Editar solicitud" : "Datos generales"}
          </h2>
          <span
            className="ckl-badge"
            style={{ background: "var(--color-primary-soft)", color: "var(--color-primary)" }}
          >
            {folio ? `Folio ${folio}` : "Folio: se asigna al guardar"}
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Fecha"><input className="ckl-input" value={today} readOnly /></Field>
          <Field label="Empresa"><input className="ckl-input" value={user?.empresa ?? ""} readOnly /></Field>
          <Field label="Origen">
            <select className="ckl-input" value={origen} onChange={(e) => setOrigen(e.target.value)}>
              <option value="">— Selecciona —</option>
              {origenesDisponibles.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Tipo de viaje">
            <select className="ckl-input" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {TIPOS.map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="No. de personas">
            <input
              type="number"
              min={1}
              className="ckl-input"
              value={personas}
              onChange={(e) => setPersonas(+e.target.value)}
              onWheel={(e) => e.currentTarget.blur()}
            />
          </Field>
          <Field
            label={personas > 1 ? "Nombres de viajeros" : "Nombre del viajero"}
            className={personas > 1 ? "md:col-span-2" : ""}
          >
            <div className="space-y-2">
              {nombresArr.map((n, i) => (
                <input
                  key={i}
                  className="ckl-input"
                  value={n}
                  onChange={(e) =>
                    setNombresArr((arr) => arr.map((x, idx) => (idx === i ? e.target.value : x)))
                  }
                  placeholder={personas > 1 ? `Viajero ${i + 1}` : "Nombre completo"}
                />
              ))}
            </div>
          </Field>
          <Field label="Motivo" className="md:col-span-3">
            <textarea className="ckl-input min-h-[72px]" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Describe el objetivo del viaje..." />
          </Field>
        </div>
      </section>

      {/* Destinos */}
      <section className="ckl-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Destinos y desglose</h2>
          <button onClick={() => setDestinos((d) => [...d, newDestino()])} className="ckl-btn-outline">
            <Plus size={14} /> Agregar destino
          </button>
        </div>
        <div className="space-y-4">
          {destinos.map((d, idx) => (
            <DestinoBlock
              key={d.id} idx={idx} d={d} hoteles={hoteles}
              minStart={idx === 0 ? todayIso : destinos[idx - 1].fecha_fin || todayIso}
              onChange={(p) => updateD(d.id, p)}
              onRemove={destinos.length > 1 ? () => setDestinos((arr) => arr.filter((x) => x.id !== d.id)) : undefined}
            />
          ))}
        </div>
      </section>

      {/* Totals bar */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-white p-4 shadow-[0_-4px_24px_rgba(0,0,0,0.06)] md:-mx-6">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          <Tot label="Comida" v={totals.comida} />
          <Tot label="Trans. foráneo" v={totals.foraneo} />
          <Tot label="Trans. local" v={totals.local} />
          <Tot label="Vales" v={totals.otros} />
          <Tot label="Hotel" v={totals.hotel} />
          <div title="Gasolina + Caseta">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Automóvil</div>
            <div className="text-sm font-semibold">{fmtMoney(totals.automovil)}</div>
          </div>
          <div title="Avión + Gasolina: se pagan directo con la tarjeta corporativa y no se depositan al viajero">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Pago directo empresa</div>
            <div className="text-xl font-bold" style={{ color: "#228B22" }}>{fmtMoney(totals.pagoDirecto)}</div>
            <div className="text-[10px] text-muted-foreground">Avión + Gasolina</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Total a depositar</div>
            <div className="text-xl font-bold" style={{ color: "var(--color-primary)" }}>{fmtMoney(totals.deposito)}</div>
          </div>
        </div>
        <div className="mx-auto mt-3 flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <span className="ckl-badge" style={{ background: requiresFin ? "#FEF3C7" : "#DCFCE7", color: requiresFin ? "#D97706" : "#16A34A" }}>
            {requiresFin ? "Requiere aprobación: Jefe Inmediato + Finanzas" : "Requiere aprobación: Jefe Inmediato"}
          </span>
          <div className="flex gap-2">
            <button onClick={() => nav({ to: "/estatus" })} className="ckl-btn-outline">Cancelar</button>
            <button onClick={guardar} className="ckl-btn-primary">
              {editing ? "Guardar cambios" : "Guardar solicitud"}
            </button>
          </div>
        </div>
      </div>

      {showModal && (
        <Modal>
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full" style={{ background: "#D8F3DC", color: "#2D6A4F" }}>
              <CheckCircle2 size={32} />
            </div>
            <h3 className="mt-4 text-lg font-semibold">
              {editing ? "¡Solicitud actualizada!" : "¡Solicitud registrada!"}
            </h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {editing
                ? "Los cambios se guardaron correctamente."
                : "Sus viáticos se depositarán el siguiente viernes después de su solicitud, una vez autorizados."}
            </p>
            <button onClick={() => nav({ to: "/estatus" })} className="ckl-btn-primary mt-5">Ver mis solicitudes</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Field({ label, children, className = "" }: any) {
  return (
    <div className={className}>
      <label className="ckl-label">{label}</label>
      {children}
    </div>
  );
}

function Tot({ label, v }: { label: string; v: number }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold">{fmtMoney(v)}</div>
    </div>
  );
}

// Selector de fecha propio: siempre se muestra/edita en dd/mm/aaaa sin importar
// el navegador (los <input type="date"> nativos usan el formato/locale del
// navegador — en Safari puede no ser dd/mm/aaaa). value/onChange usan el mismo
// formato ISO (yyyy-mm-dd) que ya maneja el resto de las validaciones.
export function DateField({
  value,
  onChange,
  min,
  max,
  disabled,
  className = "",
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseISO(value) : undefined;
  const minDate = min ? parseISO(min) : undefined;
  const maxDate = max ? parseISO(max) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={`ckl-input flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
        >
          <span className={selected && isValid(selected) ? "" : "text-muted-foreground"}>
            {selected && isValid(selected) ? format(selected, "dd/MM/yyyy") : "dd/mm/aaaa"}
          </span>
          <CalendarIcon size={14} className="shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={es}
          selected={selected}
          defaultMonth={selected ?? minDate ?? maxDate}
          onSelect={(d) => {
            if (!d) return;
            onChange(format(d, "yyyy-MM-dd"));
            setOpen(false);
          }}
          disabled={(d) => (minDate ? d < minDate : false) || (maxDate ? d > maxDate : false)}
        />
      </PopoverContent>
    </Popover>
  );
}

function DestinoBlock({
  idx,
  d,
  hoteles,
  minStart,
  onChange,
  onRemove,
}: {
  idx: number;
  d: Destino;
  hoteles: Hotel[];
  minStart: string;
  onChange: (p: Partial<Destino>) => void;
  onRemove?: () => void;
}) {
  const filteredHotels = hoteles.filter((h) => h.estado === d.estado && h.activo);
  // Destinos disponibles: los 32 estados de México (ESTADOS_MX) + cualquier estado de un hotel activo
  // del catálogo que no venga escrito igual (para no perder ninguno). En los estados sin hoteles con
  // convenio, el hospedaje se captura con "Monto manual por noche" (y pasa a revisión de Compras).
  const estadosDisponibles = [
    ...new Set([...ESTADOS_MX, ...hoteles.filter((h) => h.activo && h.estado).map((h) => h.estado)]),
  ];
  const days = daysBetween(d.fecha_inicio, d.fecha_fin);

  const updateHotel = (hid: string, patch: Partial<HotelStay>) =>
    onChange({ hoteles: d.hoteles.map((h) => (h.id === hid ? { ...h, ...patch } : h)) });

  const addHotel = () => {
    const last = d.hoteles[d.hoteles.length - 1];
    onChange({ hoteles: [...d.hoteles, newHotelStay(last?.fecha_fin || d.fecha_inicio)] });
  };

  const removeHotel = (hid: string) => onChange({ hoteles: d.hoteles.filter((h) => h.id !== hid) });

  return (
    <div className="rounded-[10px] border bg-secondary p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="ckl-badge" style={{ background: "var(--color-primary)", color: "white" }}>Destino {idx + 1}</span>
        <select
          className="ckl-input max-w-[180px]"
          value={d.estado}
          onChange={(e) =>
            onChange({
              estado: e.target.value,
              hoteles: d.hoteles.map((h) => ({ ...h, monto: 0, hotel_id: 0, tipo_habitacion: "sencilla" as const })),
            })
          }
        >
          {estadosDisponibles.map((s) => <option key={s}>{s}</option>)}
        </select>
        <DateField
          className="max-w-[150px]"
          value={d.fecha_inicio}
          min={minStart}
          onChange={(v) => {
            if (v < minStart) {
              showErrorDialog(
                idx === 0
                  ? "La fecha de inicio no puede ser anterior a hoy."
                  : `La fecha de inicio no puede ser anterior a la fecha fin del destino ${idx}.`,
              );
              return;
            }
            const patch: Partial<Destino> = { fecha_inicio: v };
            if (d.fecha_fin && d.fecha_fin < v) patch.fecha_fin = "";
            onChange(patch);
          }}
        />
        <DateField
          className="max-w-[150px]"
          value={d.fecha_fin}
          min={d.fecha_inicio || minStart}
          onChange={(v) => {
            if (d.fecha_inicio && v < d.fecha_inicio) {
              showErrorDialog("La fecha fin no puede ser anterior a la fecha de inicio.");
              return;
            }
            onChange({ fecha_fin: v });
          }}
        />
        <span className="text-xs text-muted-foreground">{days} día(s)</span>
        {onRemove && (
          <button onClick={onRemove} className="ml-auto rounded p-1.5 text-muted-foreground hover:text-foreground"><X size={16} /></button>
        )}
      </div>

      {/* Hoteles */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-semibold">Hoteles</span>
          <button onClick={addHotel} className="ckl-btn-ghost"><Plus size={12} /> Agregar Hotel</button>
        </div>
        {(!d.fecha_inicio || !d.fecha_fin) && (
          <p className="mb-2 text-[11px]" style={{ color: "var(--color-warning)" }}>
            Selecciona primero las fechas del destino para habilitar las fechas de hotel.
          </p>
        )}
        <div className="space-y-3">
          {d.hoteles.map((h, hi) => {
            const hMin = hi === 0 ? d.fecha_inicio : d.hoteles[hi - 1].fecha_fin || d.fecha_inicio;
            const hNights = nightsBetween(h.fecha_inicio, h.fecha_fin);
            return (
              <div key={h.id} className="rounded-lg border bg-white p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Hotel:</span>
                  <div className="min-w-[200px] flex-1">
                    <select
                      className="ckl-input"
                      value={`${h.hotel_id}:${h.tipo_habitacion ?? "sencilla"}`}
                      onChange={(e) => {
                        // El valor es "id:tipo" (sencilla / doble)
                        const [idTxt, tipoTxt] = e.target.value.split(":");
                        const hotel_id = +idTxt;
                        const tipo_habitacion: TipoHabitacion = tipoTxt === "doble" ? "doble" : "sencilla";
                        const chosen = filteredHotels.find((ho) => ho.id === hotel_id);
                        updateHotel(h.id, {
                          hotel_id,
                          tipo_habitacion,
                          monto: h.manual ? h.monto : tarifaHotel(chosen, tipo_habitacion),
                        });
                      }}
                    >
                      <option value="0:sencilla">— Seleccionar —</option>
                      {filteredHotels.flatMap((ho) =>
                        ho.tarifa_doble && ho.tarifa_doble > 0
                          ? [
                              <option key={`${ho.id}:s`} value={`${ho.id}:sencilla`}>
                                {ho.nombre} — Sencilla {fmtTarifa(ho.tarifa_base)}
                              </option>,
                              <option key={`${ho.id}:d`} value={`${ho.id}:doble`}>
                                {ho.nombre} — Doble {fmtTarifa(ho.tarifa_doble)}
                              </option>,
                            ]
                          : [
                              <option key={ho.id} value={`${ho.id}:sencilla`}>
                                {ho.nombre} — {fmtTarifa(ho.tarifa_base)}
                              </option>,
                            ],
                      )}
                    </select>
                    {filteredHotels.length === 0 && (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        No hay hoteles con convenio en {d.estado}. Activa “Monto manual por noche” y
                        captura la tarifa y el motivo; Compras revisará el monto.
                      </p>
                    )}
                    <FichaHotel hotel={filteredHotels.find((ho) => ho.id === h.hotel_id)} />
                  </div>
                  <DateField
                    className="max-w-[150px]"
                    value={h.fecha_inicio}
                    min={hMin}
                    max={d.fecha_fin}
                    disabled={!d.fecha_inicio || !d.fecha_fin}
                    onChange={(v) => {
                      if (hMin && v < hMin) {
                        showErrorDialog(
                          hi === 0
                            ? "El check-in no puede ser anterior al inicio del destino."
                            : `El check-in no puede ser anterior al check-out del hotel ${hi}.`,
                        );
                        return;
                      }
                      const patch: Partial<HotelStay> = { fecha_inicio: v };
                      if (h.fecha_fin && h.fecha_fin < v) patch.fecha_fin = "";
                      updateHotel(h.id, patch);
                    }}
                  />
                  <DateField
                    className="max-w-[150px]"
                    value={h.fecha_fin}
                    min={h.fecha_inicio || hMin}
                    max={d.fecha_fin}
                    disabled={!d.fecha_inicio || !d.fecha_fin}
                    onChange={(v) => {
                      if (h.fecha_inicio && v < h.fecha_inicio) {
                        showErrorDialog("El check-out no puede ser anterior al check-in.");
                        return;
                      }
                      updateHotel(h.id, { fecha_fin: v });
                    }}
                  />
                  {d.hoteles.length > 1 && (
                    <button
                      onClick={() => removeHotel(h.id)}
                      className="rounded p-1.5 text-muted-foreground hover:text-foreground"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={h.manual}
                      onChange={(e) => updateHotel(h.id, { manual: e.target.checked })}
                    />
                    Monto manual por noche
                  </label>
                  {h.manual && (
                    <input
                      type="number"
                      className="ckl-input max-w-[140px]"
                      value={h.monto}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => updateHotel(h.id, { monto: +e.target.value })}
                      onWheel={(e) => e.currentTarget.blur()}
                      placeholder="Monto por noche"
                    />
                  )}
                  {/* Si el monto es distinto al predeterminado se pide el motivo del cambio
                      (le llega a Compras junto con el aviso de revisión). */}
                  {h.manual &&
                    h.monto > 0 &&
                    h.monto !== tarifaHotel(filteredHotels.find((x) => x.id === h.hotel_id), h.tipo_habitacion) && (
                      <input
                        className="ckl-input min-w-[220px] flex-1"
                        value={h.motivo_cambio ?? ""}
                        onChange={(e) => updateHotel(h.id, { motivo_cambio: e.target.value })}
                        placeholder="Motivo del cambio de monto (obligatorio)"
                        maxLength={200}
                        aria-label="Motivo del cambio de monto"
                      />
                    )}
                </div>
                {h.monto > 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {h.tipo_habitacion === "doble" ? "Habitación doble · " : ""}
                    {hNights} noche(s) × {fmtTarifa(h.monto)} = <b>{fmtMoney(hNights * h.monto)}</b>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <RowsSection title="Transporte foráneo" medios={MEDIOS_FORANEO} rows={d.foraneo} onChange={(rs) => onChange({ foraneo: rs })} />
      <RowsSection title="Transporte local" medios={MEDIOS_LOCAL} rows={d.local} onChange={(rs) => onChange({ local: rs })} />
      <OtrosSection rows={d.otros} onChange={(rs) => onChange({ otros: rs })} />
      <AutomovilSection
        value={d.automovil}
        onChange={(automovil) => onChange({ automovil })}
      />
    </div>
  );
}

function RowsSection({ title, medios, rows, onChange }: { title: string; medios: string[]; rows: Row[]; onChange: (r: Row[]) => void }) {
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-[11px] text-muted-foreground">(Poner el monto total del viático)</span>
        </div>
        <button onClick={() => onChange([...rows, { id: uid("r_"), tipo: medios[0], monto: 0 }])} className="ckl-btn-ghost"><Plus size={12} /> Agregar</button>
      </div>
      {rows.length === 0 && <p className="text-xs text-muted-foreground">Sin entradas.</p>}
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="flex gap-2">
            <select className="ckl-input max-w-[160px]" value={r.tipo} onChange={(e) => onChange(rows.map((x) => x.id === r.id ? { ...x, tipo: e.target.value } : x))}>
              {medios.map((m) => <option key={m}>{m}</option>)}
            </select>
            <input
              type="number"
              placeholder="Monto"
              className="ckl-input"
              value={r.monto}
              onFocus={(e) => e.target.select()}
              onChange={(e) => onChange(rows.map((x) => x.id === r.id ? { ...x, monto: +e.target.value } : x))}
              onWheel={(e) => e.currentTarget.blur()}
            />
            <button onClick={() => onChange(rows.filter((x) => x.id !== r.id))} className="ckl-btn-ghost"><X size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

// Gastos de automóvil del destino: Gasolina (pago directo empresa) y Caseta (se deposita).
function AutomovilSection({
  value,
  onChange,
}: {
  value: Automovil;
  onChange: (v: Automovil) => void;
}) {
  const campo = (
    label: string,
    nota: string,
    clave: keyof Automovil,
  ) => (
    <div className="min-w-[180px] flex-1">
      <label className="ckl-label">
        {label} <span className="font-normal text-muted-foreground">({nota})</span>
      </label>
      <input
        type="number"
        min={0}
        className="ckl-input"
        placeholder="Monto"
        value={value[clave]}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange({ ...value, [clave]: +e.target.value })}
        onWheel={(e) => e.currentTarget.blur()}
      />
    </div>
  );
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold">Automóvil</span>
        <span className="text-xs text-muted-foreground">
          Suma: <b>{fmtMoney((Number(value.gasolina) || 0) + (Number(value.caseta) || 0))}</b>
        </span>
      </div>
      <div className="flex flex-wrap gap-3">
        {campo("Gasolina", "pago directo empresa", "gasolina")}
        {campo("Caseta", "se deposita", "caseta")}
      </div>
    </div>
  );
}

function OtrosSection({ rows, onChange }: { rows: OtroRow[]; onChange: (r: OtroRow[]) => void }) {
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">Vales</span>
          <span className="text-[11px] text-muted-foreground">(Poner el monto total del viático)</span>
        </div>
        <button onClick={() => onChange([...rows, { id: uid("o_"), concepto: "", monto: 0 }])} className="ckl-btn-ghost"><Plus size={12} /> Agregar</button>
      </div>
      {rows.length === 0 && <p className="text-xs text-muted-foreground">Sin entradas.</p>}
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="flex gap-2">
            <input placeholder="Concepto" className="ckl-input" value={r.concepto} onChange={(e) => onChange(rows.map((x) => x.id === r.id ? { ...x, concepto: e.target.value } : x))} />
            <input
              type="number"
              placeholder="Monto"
              className="ckl-input max-w-[160px]"
              value={r.monto}
              onFocus={(e) => e.target.select()}
              onChange={(e) => onChange(rows.map((x) => x.id === r.id ? { ...x, monto: +e.target.value } : x))}
              onWheel={(e) => e.currentTarget.blur()}
            />
            <button onClick={() => onChange(rows.filter((x) => x.id !== r.id))} className="ckl-btn-ghost"><X size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

// Ficha compacta del hotel elegido: datos de contacto de su convenio vigente para hacer la reservación
// (teléfono, correo y dirección). Solo aparece con un hotel seleccionado; sin datos lo indica en una línea.
function FichaHotel({ hotel }: { hotel?: Hotel }) {
  if (!hotel) return null;
  const { telefono, correo, direccion } = hotel;
  if (!telefono && !correo && !direccion) {
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">
        Este hotel no tiene datos de contacto registrados en su convenio.
      </p>
    );
  }
  const mapa = direccion
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hotel.nombre}, ${direccion}`)}`
    : null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-secondary/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
      {telefono && (
        // El enlace marca el primer número ("962 62 66060 al 64" → 9626266060); el texto se muestra completo.
        <a
          href={`tel:${telefono.split(/\s+al\s+|\/|,|;|\s+y\s+/i)[0].replace(/[^\d+]/g, "")}`}
          className="inline-flex items-center gap-1 hover:text-foreground"
        >
          <Phone size={12} /> {telefono}
        </a>
      )}
      {correo && (
        <a href={`mailto:${correo}`} className="inline-flex items-center gap-1 break-all hover:text-foreground">
          <Mail size={12} /> {correo}
        </a>
      )}
      {direccion && mapa && (
        <a
          href={mapa}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 hover:text-foreground"
          title="Ver en el mapa"
        >
          <MapPin size={12} /> {direccion}
        </a>
      )}
    </div>
  );
}

export function Modal({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="ckl-card relative max-h-[85vh] w-full max-w-md overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {onClose && (
          <button onClick={onClose} className="absolute right-3 top-3 rounded p-1 hover:bg-secondary"><X size={16} /></button>
        )}
        {children}
      </div>
    </div>
  );
}
