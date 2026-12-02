// Bandeja de Pre-Registros (Usuarios → Pre-Registros): el admin revisa la carátula del Estado de
// Cuenta, confirma la CLABE y aprueba (crea el usuario con la contraseña que eligió el empleado) o
// rechaza con motivo.
import { useState } from "react";
import { Check, ExternalLink, FileText, ShieldAlert, ShieldCheck, ShieldQuestion, X } from "lucide-react";
import { toast } from "sonner";

import { showErrorDialog } from "@/components/ErrorDialog";
import { Paginacion, usePaginacion } from "@/components/portal/Paginacion";
import { api } from "@/lib/api";
import { ETIQUETA_CLABE_EN_CARATULA } from "@/lib/clabe";
import { lista, useApiMutation, useCatalogos } from "@/lib/queries";
import type { PreRegistro, Role, User } from "@/lib/store";

const ESTATUS: Record<PreRegistro["status"], { label: string; bg: string; fg: string }> = {
  pendiente: { label: "Pendiente", bg: "#FEF3C7", fg: "#B45309" },
  aprobado: { label: "Aprobado", bg: "#D8F3DC", fg: "#2D6A4F" },
  rechazado: { label: "Rechazado", bg: "#FEE9EA", fg: "#E30613" },
};

const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" }) : "—";

/** CLABE en bloques (banco · plaza · cuenta · verificador) para compararla a ojo. */
const clabeBloques = (c: string) =>
  c.length === 18 ? `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6, 17)} ${c.slice(17)}` : c;

function BadgeCaratula({ v }: { v: PreRegistro["clabe_en_caratula"] }) {
  if (!v) return <span className="text-xs text-muted-foreground">Sin carátula</span>;
  const estilo = {
    coincide: { Icon: ShieldCheck, bg: "#D8F3DC", fg: "#2D6A4F" },
    no_encontrada: { Icon: ShieldAlert, bg: "#FEE9EA", fg: "#E30613" },
    no_verificable: { Icon: ShieldQuestion, bg: "#FEF3C7", fg: "#B45309" },
  }[v];
  return (
    <span className="ckl-badge inline-flex items-center gap-1" style={{ background: estilo.bg, color: estilo.fg }}>
      <estilo.Icon size={12} /> {ETIQUETA_CLABE_EN_CARATULA[v]}
    </span>
  );
}

export function PreRegistros({
  preRegistros,
  roles,
  users,
  soyAdmin,
}: {
  preRegistros: PreRegistro[];
  roles: Role[];
  users: User[];
  soyAdmin: boolean;
}) {
  const [revisar, setRevisar] = useState<PreRegistro | null>(null);
  const { visibles, paginacion } = usePaginacion(preRegistros);

  if (preRegistros.length === 0) {
    return <div className="ckl-card p-8 text-center text-sm text-muted-foreground">No hay Pre-Registros.</div>;
  }

  return (
    <>
      <div className="ckl-card overflow-hidden">
        <ul className="divide-y md:hidden">
          {visibles.map((p) => (
            <li key={p.id} className="space-y-1 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{p.nombre}</span>
                <span className="ckl-badge" style={{ background: ESTATUS[p.status].bg, color: ESTATUS[p.status].fg }}>
                  {ESTATUS[p.status].label}
                </span>
              </div>
              <div className="break-all text-xs text-muted-foreground">{p.correo}</div>
              <div className="font-mono text-xs">{clabeBloques(p.clabe)} · {p.banco}</div>
              <div className="flex items-center justify-between gap-2">
                <BadgeCaratula v={p.clabe_en_caratula} />
                <button onClick={() => setRevisar(p)} className="ckl-btn-outline px-3 py-1 text-xs">
                  {p.status === "pendiente" ? "Revisar" : "Ver"}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3">Nombre</th>
                <th className="p-3">Correo</th>
                <th className="p-3">Sociedad</th>
                <th className="p-3">CLABE</th>
                <th className="p-3">Carátula</th>
                <th className="p-3">Enviado</th>
                <th className="p-3">Estatus</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="p-3">{p.nombre}</td>
                  <td className="p-3 text-xs">{p.correo}</td>
                  <td className="p-3 text-xs">{p.sociedad || "—"}</td>
                  <td className="p-3">
                    <div className="font-mono text-xs">{clabeBloques(p.clabe) || "—"}</div>
                    <div className="text-xs text-muted-foreground">{p.banco}</div>
                  </td>
                  <td className="p-3"><BadgeCaratula v={p.clabe_en_caratula} /></td>
                  <td className="p-3 text-xs">{fecha(p.created_at)}</td>
                  <td className="p-3">
                    <span className="ckl-badge" style={{ background: ESTATUS[p.status].bg, color: ESTATUS[p.status].fg }}>
                      {ESTATUS[p.status].label}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <button onClick={() => setRevisar(p)} className="ckl-btn-outline px-3 py-1 text-xs">
                      {p.status === "pendiente" ? "Revisar" : "Ver"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacion {...paginacion} className="border-t px-3" />
      </div>

      {revisar && (
        <RevisarModal
          p={revisar}
          roles={roles}
          users={users}
          soyAdmin={soyAdmin}
          onClose={() => setRevisar(null)}
        />
      )}
    </>
  );
}

function RevisarModal({
  p,
  roles,
  users,
  soyAdmin,
  onClose,
}: {
  p: PreRegistro;
  roles: Role[];
  users: User[];
  soyAdmin: boolean;
  onClose: () => void;
}) {
  const { data: cat } = useCatalogos();
  const sociedades = lista(cat?.sociedades);
  const rolUsuario = roles.find((r) => r.nombre === "usuario") ?? roles[0];
  const [form, setForm] = useState({
    rfc: p.rfc,
    rol_id: rolUsuario?.id ?? 0,
    empresa: p.sociedad,
    jefe_id: "",
    initials: p.nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase(),
  });
  const [confirmada, setConfirmada] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const pendiente = p.status === "pendiente";
  const url = `/api/prealtas/${encodeURIComponent(p.id)}/caratula`;
  const esPdf = p.caratula_mime === "application/pdf";
  const empresaSel = form.empresa || sociedades[0]?.nombre || "";

  const aprobar = useApiMutation(
    () =>
      api.post(`/prealtas/${p.id}/aprobar`, {
        ...form,
        empresa: empresaSel,
        jefe_id: form.jefe_id || null,
        clabe_confirmada: confirmada,
      }),
    {
      onSuccess: () => {
        toast.success(`Usuario creado para ${p.nombre}.`);
        onClose();
      },
    },
  );
  const rechazar = useApiMutation(() => api.post(`/prealtas/${p.id}/rechazar`, { motivo }), {
    onSuccess: () => {
      toast.success("Pre-Registro rechazado.");
      onClose();
    },
  });

  const onAprobar = () => {
    if (!confirmada) return showErrorDialog("Confirma que la CLABE coincide con la carátula del Estado de Cuenta.");
    if (!form.rfc.trim()) return showErrorDialog("Captura el RFC del empleado.");
    if (roles.find((r) => r.id === form.rol_id)?.nombre === "administrador" && !soyAdmin) {
      return showErrorDialog("Solo un administrador puede asignar el rol de administrador.");
    }
    aprobar.mutate();
  };
  const onRechazar = () => {
    if (!motivo.trim()) return showErrorDialog("Escribe el motivo del rechazo.");
    rechazar.mutate();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="ckl-card relative grid max-h-[90vh] w-full max-w-5xl overflow-y-auto md:grid-cols-[3fr_2fr]"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 z-10 rounded bg-white/80 p-1 hover:bg-secondary">
          <X size={16} />
        </button>

        {/* Carátula */}
        <div className="flex min-h-[320px] flex-col border-b bg-secondary/40 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1 truncate">
              <FileText size={14} /> {p.caratula_nombre ?? "Sin carátula"}
            </span>
            {p.caratula_nombre && (
              <a href={url} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 hover:text-foreground">
                Abrir <ExternalLink size={12} />
              </a>
            )}
          </div>
          {p.caratula_nombre ? (
            esPdf ? (
              <iframe title="Carátula del Estado de Cuenta" src={url} className="h-[60vh] w-full flex-1 bg-white md:h-auto" />
            ) : (
              <div className="flex flex-1 items-start justify-center overflow-auto p-2">
                <img src={url} alt="Carátula del Estado de Cuenta" className="max-w-full" />
              </div>
            )
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              Este Pre-Registro se envió antes de que la carátula fuera obligatoria.
            </div>
          )}
        </div>

        {/* Datos y decisión */}
        <div className="space-y-4 p-5">
          <div>
            <h3 className="pr-6 text-lg font-semibold">{p.nombre}</h3>
            <div className="text-xs text-muted-foreground">{p.correo} · enviado {fecha(p.created_at)}</div>
          </div>

          <div className="rounded-md border p-3">
            <div className="ckl-label">CLABE capturada</div>
            <div className="font-mono text-base tracking-wider">{clabeBloques(p.clabe) || "—"}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {p.banco}{p.cuenta ? ` · Cuenta ${p.cuenta}` : ""}
            </div>
            <div className="mt-2"><BadgeCaratula v={p.clabe_en_caratula} /></div>
            {p.clabe_en_caratula === "no_encontrada" && (
              <p className="mt-2 text-xs text-destructive">
                La CLABE no aparece en el texto del PDF. Revisa la carátula con cuidado antes de aprobar.
              </p>
            )}
            {p.clabe_en_caratula === "no_verificable" && (
              <p className="mt-2 text-xs text-muted-foreground">
                Es una imagen o un PDF escaneado: compara la CLABE y el titular a ojo.
              </p>
            )}
          </div>

          {!pendiente ? (
            <div className="rounded-md bg-secondary p-3 text-sm">
              <span className="font-medium">{ESTATUS[p.status].label}</span> el {fecha(p.revisado_at)}
              {p.revisado_por && <> por {users.find((u) => u.id === p.revisado_por)?.nombre ?? p.revisado_por}</>}.
              {p.motivo_rechazo && <div className="mt-1 text-xs">Motivo: {p.motivo_rechazo}</div>}
            </div>
          ) : rechazando ? (
            <div className="space-y-2">
              <label className="ckl-label">Motivo del rechazo *</label>
              <textarea
                className="ckl-input min-h-[90px]"
                maxLength={500}
                value={motivo}
                placeholder="Ej. La carátula no corresponde al empleado o la CLABE no coincide."
                onChange={(e) => setMotivo(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <button onClick={() => setRechazando(false)} className="ckl-btn-ghost">Regresar</button>
                <button onClick={onRechazar} disabled={rechazar.isPending} className="ckl-btn-primary">
                  Rechazar Pre-Registro
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ckl-label">RFC *</label>
                  <input className="ckl-input uppercase" value={form.rfc} onChange={(e) => setForm({ ...form, rfc: e.target.value })} />
                </div>
                <div>
                  <label className="ckl-label">Iniciales</label>
                  <input className="ckl-input" maxLength={4} value={form.initials} onChange={(e) => setForm({ ...form, initials: e.target.value.toUpperCase() })} />
                </div>
                <div>
                  <label className="ckl-label">Rol</label>
                  <select className="ckl-input" value={form.rol_id} onChange={(e) => setForm({ ...form, rol_id: +e.target.value })}>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                  </select>
                </div>
                <div>
                  <label className="ckl-label">Sociedad</label>
                  <select className="ckl-input" value={empresaSel} onChange={(e) => setForm({ ...form, empresa: e.target.value })}>
                    {p.sociedad && !sociedades.some((s) => s.nombre === p.sociedad) && <option value={p.sociedad}>{p.sociedad}</option>}
                    {sociedades.map((s) => <option key={s.id} value={s.nombre}>{s.nombre}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="ckl-label">Jefe inmediato</label>
                  <select className="ckl-input" value={form.jefe_id} onChange={(e) => setForm({ ...form, jefe_id: e.target.value })}>
                    <option value="">— Sin jefe —</option>
                    {users.filter((u) => u.activo).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                  </select>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
                <input type="checkbox" className="mt-0.5" checked={confirmada} onChange={(e) => setConfirmada(e.target.checked)} />
                <span>
                  Confirmo que la carátula pertenece a <b>{p.nombre}</b> y que la CLABE coincide con la capturada.
                </span>
              </label>

              <div className="flex flex-wrap justify-end gap-2">
                <button onClick={() => setRechazando(true)} className="ckl-btn-outline">Rechazar</button>
                <button onClick={onAprobar} disabled={aprobar.isPending} className="ckl-btn-primary">
                  <Check size={14} /> Aprobar y crear usuario
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
