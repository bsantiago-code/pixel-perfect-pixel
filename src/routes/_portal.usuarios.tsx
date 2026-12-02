import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Edit2, Plus, UserCog } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import {
  lista,
  useApiMutation,
  useCuentaBancaria,
  useDepartamentos,
  useRoles,
  useUsuarios,
  type CuentaBancaria,
} from "@/lib/queries";
import { showErrorDialog } from "@/components/ErrorDialog";
import { Paginacion, usePaginacion } from "@/components/portal/Paginacion";
import { validarClabe, type Departamento, type Role, type User } from "@/lib/store";
import { Modal } from "./_portal.solicitar";

export const Route = createFileRoute("/_portal/usuarios")({
  head: () => ({ meta: [{ title: "Usuarios — CKL" }] }),
  component: Usuarios,
});

const ROLE_COLORS: Record<string, { bg: string; fg: string }> = {
  administrador: { bg: "#FEE9EA", fg: "#E30613" },
  finanzas: { bg: "#DBEAFE", fg: "#1D4ED8" },
  compras_corporativas: { bg: "#EDE9FE", fg: "#6D28D9" },
  jefe_inmediato: { bg: "#D8F3DC", fg: "#2D6A4F" },
  gestor_vuelos: { bg: "#FEF3C7", fg: "#B45309" },
  usuario: { bg: "#F1F3F5", fg: "#555" },
};

const ADMIN_LOCK_MSG = "Solo un administrador puede modificar cuentas de administrador.";

function Usuarios() {
  const { role: myRole, hasPerm } = useAuth();
  const { data: usersData } = useUsuarios();
  const { data: rolesData } = useRoles();
  const { data: deptosData } = useDepartamentos();
  const users = lista(usersData);
  const roles = lista(rolesData);
  const departamentos = lista(deptosData);
  const [edit, setEdit] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const { visibles: paginaUsuarios, paginacion } = usePaginacion(users);

  // La cuenta bancaria (banco + CLABE cifrada) se guarda con su propio endpoint, después del usuario.
  // `cuenta` = null cuando no cambió.
  type Guardado = { u: User; cuenta: CuentaBancaria | null };
  const crear = useApiMutation(async ({ u, cuenta }: Guardado) => {
    const nuevo = await api.post<User>("/usuarios", u);
    if (cuenta) await api.put(`/usuarios/${nuevo.id}/cuenta`, cuenta);
  }, {
    onSuccess: () => {
      toast.success("Usuario creado.");
      setEdit(null);
      setCreating(false);
    },
  });
  const actualizar = useApiMutation(async ({ u, cuenta }: Guardado) => {
    await api.put(`/usuarios/${u.id}`, u);
    if (cuenta) await api.put(`/usuarios/${u.id}/cuenta`, cuenta);
  }, {
    onSuccess: () => {
      toast.success("Usuario actualizado.");
      setEdit(null);
      setCreating(false);
    },
  });
  const cambiarActivo = useApiMutation((u: User) => api.put(`/usuarios/${u.id}`, { ...u, activo: !u.activo, password: "" }));

  if (!hasPerm("gestionar_usuarios")) {
    return <div className="ckl-card p-8 text-center text-sm">Sin permiso para acceder.</div>;
  }

  const roleName = (id: number) => roles.find((r) => r.id === id)?.nombre ?? "—";
  const jefe = (id: string | null) => users.find((u) => u.id === id)?.nombre ?? "—";
  const depto = (id: number | null | undefined) => departamentos.find((d) => d.id === id)?.nombre ?? "—";

  const soyAdmin = myRole?.nombre === "administrador";
  const canModify = (u: User) => soyAdmin || roleName(u.rol_id) !== "administrador";

  const toggleActive = (u: User) => {
    if (!canModify(u)) return showErrorDialog(ADMIN_LOCK_MSG);
    cambiarActivo.mutate(u);
  };

  const openEdit = (u: User) => {
    if (!canModify(u)) return showErrorDialog(ADMIN_LOCK_MSG);
    setCreating(false);
    setEdit(u);
  };

  const save = (u: User, cuenta: CuentaBancaria | null) => {
    if (roleName(u.rol_id) === "administrador" && !soyAdmin) {
      showErrorDialog("Solo un administrador puede asignar el rol de administrador.");
      return;
    }
    if (cuenta?.clabe) {
      const err = validarClabe(cuenta.clabe);
      if (err) return showErrorDialog(err);
      if (!cuenta.banco.trim()) return showErrorDialog("Captura el banco de la CLABE.");
    }
    if (creating) {
      if (!u.password) {
        showErrorDialog("Captura una contraseña para el nuevo usuario.");
        return;
      }
      crear.mutate({ u, cuenta });
    } else {
      actualizar.mutate({ u, cuenta });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button onClick={() => { setCreating(true); setEdit({ id: "", nombre: "", correo: "", password: "", rfc: "", rol_id: 1, empresa: "WATA GROUP", jefe_id: null, activo: true, initials: "", departamento_id: null }); }} className="ckl-btn-primary">
          <Plus size={14} /> Nuevo usuario
        </button>
      </div>

      <div className="ckl-card overflow-hidden">
        {/* Móvil (< 768 px): tarjetas apiladas en lugar de tabla de 7 columnas. */}
        <ul className="divide-y md:hidden">
          {paginaUsuarios.map((u) => {
            const rc = ROLE_COLORS[roleName(u.rol_id)] ?? ROLE_COLORS.usuario;
            const locked = !canModify(u);
            return (
              <li key={u.id} className="flex items-start gap-3 p-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ background: "var(--color-primary)" }}>{u.initials}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{u.nombre}</span>
                    <span className="ckl-badge" style={{ background: rc.bg, color: rc.fg }}>{roleName(u.rol_id)}</span>
                  </div>
                  <div className="mt-0.5 break-all text-xs text-muted-foreground">{u.correo}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{u.empresa}</div>
                  <div className="text-xs text-muted-foreground">Jefe: {jefe(u.jefe_id)}</div>
                  {u.autorizado_viajar === false && (
                    <div className="mt-1 text-xs font-semibold" style={{ color: "#B45309" }}>No Autorizado para Viajar</div>
                  )}
                  <div className="text-xs text-muted-foreground">Departamento: {depto(u.departamento_id)}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <button
                    onClick={() => toggleActive(u)}
                    disabled={locked}
                    aria-label={u.activo ? "Desactivar usuario" : "Activar usuario"}
                    className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    style={{ background: u.activo ? "var(--color-primary)" : "#ccc" }}
                  >
                    <span className="inline-block h-4 w-4 transform rounded-full bg-white transition-transform" style={{ transform: u.activo ? "translateX(18px)" : "translateX(2px)" }} />
                  </button>
                  <button
                    onClick={() => openEdit(u)}
                    disabled={locked}
                    aria-label="Editar usuario"
                    className="rounded p-1.5 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    <Edit2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left text-xs text-muted-foreground">
              <tr><th className="p-3">Nombre</th><th className="p-3">Correo</th><th className="p-3">Rol</th><th className="p-3">Empresa</th><th className="p-3">Jefe</th><th className="p-3">Departamento</th><th className="p-3">Viaje</th><th className="p-3">Activo</th><th className="p-3"></th></tr>
            </thead>
            <tbody>
              {paginaUsuarios.map((u) => {
                const rc = ROLE_COLORS[roleName(u.rol_id)] ?? ROLE_COLORS.usuario;
                const locked = !canModify(u);
                return (
                  <tr key={u.id} className="border-t">
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold text-white" style={{ background: "var(--color-primary)" }}>{u.initials}</div>
                        <span>{u.nombre}</span>
                      </div>
                    </td>
                    <td className="p-3 text-xs">{u.correo}</td>
                    <td className="p-3"><span className="ckl-badge" style={{ background: rc.bg, color: rc.fg }}>{roleName(u.rol_id)}</span></td>
                    <td className="p-3 text-xs">{u.empresa}</td>
                    <td className="p-3 text-xs">{jefe(u.jefe_id)}</td>
                    <td className="p-3 text-xs">{depto(u.departamento_id)}</td>
                    <td className="p-3">
                      {u.autorizado_viajar === false ? (
                        <span className="ckl-badge" style={{ background: "#FEF3C7", color: "#B45309" }}>No autorizado</span>
                      ) : (
                        <span className="ckl-badge" style={{ background: "#D8F3DC", color: "#2D6A4F" }}>Autorizado</span>
                      )}
                    </td>
                    <td className="p-3">
                      <button
                        onClick={() => toggleActive(u)}
                        disabled={locked}
                        title={locked ? ADMIN_LOCK_MSG : undefined}
                        className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                        style={{ background: u.activo ? "var(--color-primary)" : "#ccc" }}
                      >
                        <span className="inline-block h-4 w-4 transform rounded-full bg-white transition-transform" style={{ transform: u.activo ? "translateX(18px)" : "translateX(2px)" }} />
                      </button>
                    </td>
                    <td className="p-3">
                      <button
                        onClick={() => openEdit(u)}
                        disabled={locked}
                        title={locked ? ADMIN_LOCK_MSG : undefined}
                        className="rounded p-1.5 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <Edit2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Paginacion {...paginacion} className="border-t px-3" />
      </div>

      {edit && <UserModal user={edit} roles={roles} users={users} departamentos={departamentos} onClose={() => { setEdit(null); setCreating(false); }} onSave={save} />}
    </div>
  );
}

function UserModal({ user, roles, users, departamentos, onClose, onSave }: { user: User; roles: Role[]; users: User[]; departamentos: Departamento[]; onClose: () => void; onSave: (u: User, cuenta: CuentaBancaria | null) => void }) {
  const [u, setU] = useState<User>(user);
  const set = (k: keyof User, v: any) => setU((x) => ({ ...x, [k]: v }));
  // Cuenta bancaria para el depósito del hotel (Pagos pendientes). Solo se envía si cambió.
  const { data: cuentaActual, isLoading: cargandoCuenta } = useCuentaBancaria(user.id || null);
  const [cuenta, setCuenta] = useState<CuentaBancaria | null>(null); // null = sin tocar
  const banco = cuenta?.banco ?? cuentaActual?.banco ?? "";
  const clabe = cuenta?.clabe ?? cuentaActual?.clabe ?? "";
  const setCampoCuenta = (k: keyof CuentaBancaria, v: string) =>
    setCuenta({ banco, clabe, [k]: v });
  return (
    <Modal onClose={onClose}>
      <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold"><UserCog size={18} /> {user.id ? "Editar usuario" : "Nuevo usuario"}</h3>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="ckl-label">Nombre</label><input className="ckl-input" value={u.nombre} onChange={(e) => { set("nombre", e.target.value); set("initials", e.target.value.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()); }} /></div>
        <div><label className="ckl-label">Correo</label><input className="ckl-input" value={u.correo} onChange={(e) => set("correo", e.target.value)} /></div>
        <div><label className="ckl-label">RFC</label><input className="ckl-input" value={u.rfc} onChange={(e) => set("rfc", e.target.value)} /></div>
        <div><label className="ckl-label">Contraseña</label><input className="ckl-input" value={u.password ?? ""} placeholder={user.id ? "Vacío = no cambiar" : ""} onChange={(e) => set("password", e.target.value)} /></div>
        <div>
          <label className="ckl-label">Rol</label>
          <select className="ckl-input" value={u.rol_id} onChange={(e) => set("rol_id", +e.target.value)}>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </div>
        <div>
          <label className="ckl-label">Empresa</label>
          <input className="ckl-input" value={u.empresa} onChange={(e) => set("empresa", e.target.value)} />
        </div>
        <div className="col-span-2">
          <label className="ckl-label">Departamento</label>
          <select className="ckl-input" value={u.departamento_id ?? ""} onChange={(e) => set("departamento_id", e.target.value ? +e.target.value : null)}>
            <option value="">— Sin departamento —</option>
            {/* Los inactivos solo aparecen si el usuario ya lo tenía asignado. */}
            {departamentos.filter((d) => d.activo || d.id === u.departamento_id).map((d) => <option key={d.id} value={d.id}>{d.nombre}{d.activo ? "" : " (inactivo)"}</option>)}
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">Sus viajes autorizados descuentan del presupuesto de este departamento.</p>
        </div>
        <div className="col-span-2">
          <label className="ckl-label">Jefe</label>
          <select className="ckl-input" value={u.jefe_id ?? ""} onChange={(e) => set("jefe_id", e.target.value || null)}>
            <option value="">— Sin jefe —</option>
            {users.filter((x) => x.activo && x.id !== u.id).map((j) => <option key={j.id} value={j.id}>{j.nombre}</option>)}
          </select>
        </div>
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={u.autorizado_viajar !== false} onChange={(e) => set("autorizado_viajar", e.target.checked)} />
          Autorizado para viajar
          <span className="text-xs text-muted-foreground">(desmarcado = “No Autorizado para Viajar”: no puede crear solicitudes)</span>
        </label>
        <div className="col-span-2 mt-1 border-t pt-3 text-sm font-semibold">Cuenta para depósitos</div>
        <div>
          <label className="ckl-label" htmlFor="u-banco">Banco</label>
          <input id="u-banco" className="ckl-input" maxLength={80} value={banco} disabled={cargandoCuenta} onChange={(e) => setCampoCuenta("banco", e.target.value)} />
        </div>
        <div>
          <label className="ckl-label" htmlFor="u-clabe">CLABE (18 dígitos)</label>
          <input id="u-clabe" className="ckl-input font-mono" inputMode="numeric" maxLength={18} value={clabe} disabled={cargandoCuenta} onChange={(e) => setCampoCuenta("clabe", e.target.value.replace(/\D/g, ""))} />
        </div>
        <p className="col-span-2 text-[11px] text-muted-foreground">Finanzas la usa para depositarle el hotel. Se guarda cifrada y solo la ven Usuarios y Pagos pendientes.</p>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="ckl-btn-ghost">Cancelar</button>
        <button onClick={() => onSave(u, cuenta)} className="ckl-btn-primary">Guardar</button>
      </div>
    </Modal>
  );
}
