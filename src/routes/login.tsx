import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Eye, EyeOff, ArrowLeft } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { showErrorDialog } from "@/components/ErrorDialog";
import { api, ApiError, reportApiError } from "@/lib/api";
import { CARATULA_EXTENSIONES, CARATULA_MAX_BYTES, validarClabe } from "@/lib/clabe";
import { lista, useApiMutation, useSociedadesPublicas } from "@/lib/queries";
import { evaluarContrasena, PASSWORD_MIN_LENGTH } from "@/lib/store";
import cklassLogo from "@/cklass-logo.png";
import imagenInicio from "@/imagen-inicio.png";

const MOSTRAR_DEMO = import.meta.env.DEV || import.meta.env.VITE_MOSTRAR_DEMO === "true";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Iniciar sesión — Portal de Viáticos CKL" },
      { name: "description", content: "Acceso al portal corporativo de viáticos Grupo Cklass." },
    ],
  }),
  component: LoginPage,
});


function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "prealta" | "recuperar">("login");
  const [identifier, setIdentifier] = useState("");
  const [pass, setPass] = useState("");
  const [showPass, setShowPass] = useState(false);

  useEffect(() => {
    if (user) navigate({ to: "/dashboard" });
  }, [user, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (await login(identifier, pass)) {
        toast.success(`Bienvenido`);
        navigate({ to: "/dashboard" });
      } else {
        setPass("");
        showErrorDialog("Credenciales incorrectas.");
      }
    } catch (err) {
      setPass("");
      reportApiError(err);
    }
  };

  return (
    <div className="flex min-h-screen" style={{ background: "#F2F2F2" }}>
      {/* LEFT: login form */}
      <div className="flex w-full flex-col items-center justify-center px-6 py-10 lg:w-[480px]" style={{ background: "#F2F2F2" }}>
        <div className="w-full max-w-md rounded-lg bg-white p-9" style={{ border: "1px solid #DDDDDD" }}>
          <div className="mb-6 flex justify-center">
            <img src={cklassLogo} alt="Cklass" className="h-12 w-auto" />
          </div>
          {mode === "login" ? (
            <>
              <h2 className="text-center text-xl font-semibold">Inicia sesión en tu cuenta</h2>
              <p className="mt-1 text-center text-sm" style={{ color: "#444444" }}>
                Ingresa con tu RFC o usuario.
              </p>
              <form className="mt-6 space-y-4" onSubmit={handleLogin}>
                <div>
                  <label className="ckl-label">RFC / Usuario</label>
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    placeholder="RFC / Usuario"
                    className="ckl-input"
                    style={{ borderColor: "#E30613", borderWidth: 1.5 }}
                  />
                </div>
                <div>
                  <label className="ckl-label">Contraseña</label>
                  <div className="relative">
                    <input
                      type={showPass ? "text" : "password"}
                      value={pass}
                      onChange={(e) => setPass(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="ckl-input pr-10"
                    />
                    <button type="button" onClick={() => setShowPass((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground">
                      {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <div className="text-right">
                  <button
                    type="button"
                    onClick={() => setMode("recuperar")}
                    className="text-xs"
                    style={{ color: "#444444" }}
                  >
                    ¿Olvidaste la contraseña?
                  </button>
                </div>
                <button type="submit" className="ckl-btn-primary w-full justify-center">Iniciar sesión</button>
              </form>
              <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                <div className="flex-1 border-t" /> o <div className="flex-1 border-t" />
              </div>
              <div className="space-y-2">
                <button onClick={() => setMode("prealta")} className="ckl-btn-ghost w-full justify-center">Pre-Registro</button>
              </div>
              {/* Cuentas de demostración: solo en desarrollo o si el build se hizo con VITE_MOSTRAR_DEMO=true (QAS). */}
              {MOSTRAR_DEMO && (
                <div className="mt-6 space-y-1 rounded-md border bg-muted px-3 py-2 text-[11px] text-muted-foreground">
                  <div className="mb-1 font-semibold text-foreground">Demo (correo o RFC, misma contraseña):</div>
                  <div>Admin: admin@cklass.com · PEAL800101AB1 · Admin123!</div>
                  <div>Usuario: usuario@cklass.com · TOMM900312EF3 · User123!</div>
                  <div>Usuario 2: usuario2@cklass.com · MECA880215MN8 · User223!</div>
                  <div>Usuario 3: usuario3@cklass.com · RASO910822PQ4 · User323!</div>
                  <div>Jefe: jefe@cklass.com · ALAJ750505CD2 · Jefe123!</div>
                  <div>Finanzas: finanzas@cklass.com · VEGAL850620GH4 · Fin123!</div>
                  <div>Compras: compras@cklass.com · RADI870415KL7 · Compras123!</div>
                </div>
              )}
            </>
          ) : mode === "prealta" ? (
            <PreAltaForm onBack={() => setMode("login")} />
          ) : (
            <RecuperarForm onBack={() => setMode("login")} />
          )}
        </div>
      </div>

      {/* RIGHT: branding */}
      <div className="relative hidden flex-1 overflow-hidden lg:flex" style={{ background: "#F2F2F2" }}>
        <img src={imagenInicio} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-white/70" />
        <div className="relative z-10 flex w-full flex-col justify-between p-12">
          <div>
            <img src={cklassLogo} alt="Cklass" className="h-10 w-auto" />
          </div>
          <div className="max-w-lg">
            <h1 className="text-4xl font-bold leading-tight" style={{ color: "#111111" }}>
              Portal de Viáticos
            </h1>
            <p className="mt-3 text-sm" style={{ color: "#333333" }}>
              Gestión integral de solicitudes y comprobaciones.
            </p>
          </div>
          <p className="text-xs" style={{ color: "#555555" }}>
            © {new Date().getFullYear()} Grupo Cklass. Todos los derechos reservados.
          </p>
        </div>
      </div>
    </div>
  );
}

function PreAltaForm({ onBack }: { onBack: () => void }) {
  const { data: socData } = useSociedadesPublicas();
  const sociedades = lista(socData);
  const [f, setF] = useState({
    nombre: "", correo: "", rfc: "", banco: "", cuenta: "", clabe: "",
    sociedad: "", password: "", confirm: "", codigo: "",
  });
  const [codigoEnviadoA, setCodigoEnviadoA] = useState("");
  const enviarCodigo = useApiMutation(
    () => api.post("/prealtas/verificar-correo", { correo: f.correo.trim() }),
    {
      onSuccess: () => {
        setCodigoEnviadoA(f.correo.trim().toLowerCase());
        toast.success(`Enviamos un código de 6 dígitos a ${f.correo.trim()}. Vence en 10 minutos.`);
      },
    },
  );
  const [caratula, setCaratula] = useState<File | null>(null);
  const set = (k: string, v: string) => setF((s) => ({ ...s, [k]: v }));
  const sociedadSel = f.sociedad || sociedades[0]?.nombre || "";
  const clabe = validarClabe(f.clabe);
  // Con CLABE válida de un banco del catálogo, el banco se toma de ella (no se captura).
  const bancoDeClabe = clabe.ok ? clabe.banco : null;
  const enviar = useApiMutation(
    () => {
      const fd = new FormData();
      const { confirm: _c, ...resto } = f;
      for (const [k, v] of Object.entries({ ...resto, banco: bancoDeClabe ?? f.banco, sociedad: sociedadSel })) {
        fd.append(k, v);
      }
      fd.append("caratula", caratula!);
      return api.post("/prealtas", fd);
    },
    {
      onSuccess: () => {
        toast.success("Tu cuenta fue creada. Ya puedes iniciar sesión; no podrás crear solicitudes hasta que tu jefe inmediato te habilite.");
        onBack();
      },
    },
  );

  const elegirCaratula = (archivo: File | null) => {
    if (!archivo) return setCaratula(null);
    const ext = archivo.name.split(".").pop()?.toLowerCase() ?? "";
    if (!(CARATULA_EXTENSIONES as readonly string[]).includes(ext)) {
      showErrorDialog("La carátula debe ser un archivo PDF, JPG o PNG.");
      return setCaratula(null);
    }
    if (archivo.size > CARATULA_MAX_BYTES) {
      showErrorDialog("La carátula no debe pesar más de 5 MB.");
      return setCaratula(null);
    }
    setCaratula(archivo);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.nombre || !f.correo || !f.rfc || !f.password) {
      showErrorDialog("Completa los campos obligatorios (nombre, correo, RFC y contraseña).");
      return;
    }
    const reglas = evaluarContrasena(f.password, { correo: f.correo, nombre: f.nombre });
    if (!reglas.longitud) {
      showErrorDialog(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
      return;
    }
    if (!reglas.noComun) {
      showErrorDialog("La contraseña es demasiado común o fácil de adivinar.");
      return;
    }
    if (!/^\d{6}$/.test(f.codigo.trim())) {
      showErrorDialog("Verifica tu correo: pulsa “Enviar código” y captura el código de 6 dígitos que recibas.");
      return;
    }
    if (!clabe.ok) {
      showErrorDialog(clabe.error);
      return;
    }
    if (!bancoDeClabe && !f.banco.trim()) {
      showErrorDialog("Captura el nombre de tu banco.");
      return;
    }
    if (!caratula) {
      showErrorDialog("Adjunta la carátula de tu Estado de Cuenta (PDF, JPG o PNG) para validar tu CLABE.");
      return;
    }
    if (f.password !== f.confirm) {
      showErrorDialog("Las contraseñas no coinciden.");
      return;
    }
    enviar.mutate();
  };

  return (
    <form onSubmit={submit}>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} /> Regresar
      </button>
      <h2 className="text-lg font-semibold">Pre-Registro de cuenta</h2>
      <p className="mt-1 text-xs text-muted-foreground">Tu cuenta se crea de inmediato y podrás entrar al portal, pero quedará como “No Autorizado para Viajar”: no podrás crear solicitudes hasta que tu jefe inmediato te habilite. Finanzas recibirá un aviso y le asignará tu jefe.</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {([
          ["nombre", "Nombre *"], ["correo", "Correo *"], ["rfc", "RFC *"],
        ] as const).map(([k, l]) => (
          <div key={k}>
            <label className="ckl-label">{l}</label>
            <input className="ckl-input" value={f[k]} onChange={(e) => set(k, e.target.value)} />
          </div>
        ))}
        <div className="col-span-2">
          <label className="ckl-label">Código de verificación del correo *</label>
          <div className="flex gap-2">
            <input
              className="ckl-input font-mono tracking-widest"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="6 dígitos"
              value={f.codigo}
              onChange={(e) => set("codigo", e.target.value.replace(/\D/g, ""))}
            />
            <button
              type="button"
              className="ckl-btn-outline shrink-0"
              disabled={enviarCodigo.isPending || !f.correo.trim()}
              onClick={() => enviarCodigo.mutate()}
            >
              {enviarCodigo.isPending ? "Enviando…" : codigoEnviadoA ? "Reenviar código" : "Enviar código"}
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Confirma que el correo es tuyo: te enviamos un código para capturarlo aquí.
          </p>
        </div>
        <div className="col-span-2 mt-1 border-t pt-3">
          <p className="text-sm font-semibold">Validación bancaria</p>
          <p className="text-xs text-muted-foreground">
            Tus viáticos se depositan a esta cuenta. Adjunta la carátula de tu Estado de Cuenta para validarla.
          </p>
        </div>
        <div className="col-span-2">
          <label className="ckl-label">CLABE interbancaria *</label>
          <input
            className="ckl-input font-mono tracking-wider"
            inputMode="numeric"
            autoComplete="off"
            maxLength={22}
            placeholder="18 dígitos"
            value={f.clabe}
            onChange={(e) => set("clabe", e.target.value)}
          />
          {f.clabe.trim() !== "" && (
            <p className={`mt-1 text-xs ${clabe.ok ? "text-green-700" : "text-destructive"}`}>
              {clabe.ok ? `CLABE válida${clabe.banco ? ` · ${clabe.banco}` : ""}` : clabe.error}
            </p>
          )}
        </div>
        <div>
          <label className="ckl-label">Banco *</label>
          <input
            className="ckl-input"
            value={bancoDeClabe ?? f.banco}
            readOnly={!!bancoDeClabe}
            placeholder={clabe.ok ? "Nombre del banco" : "Se llena con la CLABE"}
            onChange={(e) => set("banco", e.target.value)}
          />
        </div>
        <div>
          <label className="ckl-label">No. Cuenta</label>
          <input className="ckl-input" inputMode="numeric" value={f.cuenta} onChange={(e) => set("cuenta", e.target.value)} />
        </div>
        <div className="col-span-2">
          <label className="ckl-label">Carátula del Estado de Cuenta *</label>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            className="ckl-input file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium"
            onChange={(e) => elegirCaratula(e.target.files?.[0] ?? null)}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            PDF, JPG o PNG, máximo 5 MB. Debe verse tu nombre y la CLABE completa.
          </p>
        </div>
        <div className="col-span-2">
          <label className="ckl-label">Sociedad</label>
          <select className="ckl-input" value={sociedadSel} onChange={(e) => set("sociedad", e.target.value)}>
            {sociedades.map((s) => <option key={s.nombre} value={s.nombre}>{s.nombre}</option>)}
          </select>
        </div>
        <div>
          <label className="ckl-label">Contraseña *</label>
          <input type="password" className="ckl-input" value={f.password} onChange={(e) => set("password", e.target.value)} />
        </div>
        <div>
          <label className="ckl-label">Confirmar *</label>
          <input type="password" className="ckl-input" value={f.confirm} onChange={(e) => set("confirm", e.target.value)} />
        </div>
      </div>
      <button type="submit" disabled={enviar.isPending} className="ckl-btn-primary mt-5 w-full justify-center">
        {enviar.isPending ? "Enviando…" : "Crear mi cuenta"}
      </button>
    </form>
  );
}

function RecuperarForm({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<"solicitar" | "codigo">("solicitar");
  const [identifier, setIdentifier] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [code, setCode] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");

  const solicitar = useApiMutation(
    () => api.post<{ code: string; correo: string }>("/auth/reset/solicitar", { identifier }),
    {
      silencioso: true,
      onSuccess: (r) => {
        setDemoCode(r.code);
        toast.success(`Código enviado a ${r.correo}`);
        setStep("codigo");
      },
    },
  );
  const confirmar = useApiMutation(
    () => api.post("/auth/reset/confirmar", { identifier, code, nueva: newPass }),
    {
      onSuccess: () => {
        toast.success("Contraseña actualizada. Ya puedes iniciar sesión.");
        onBack();
      },
    },
  );

  const handleSolicitar = (e: React.FormEvent) => {
    e.preventDefault();
    solicitar.mutate(undefined, {
      onError: (err) => {
        if (err instanceof ApiError && err.status === 404) {
          showErrorDialog("No encontramos una cuenta activa con ese RFC/usuario.");
        } else {
          reportApiError(err);
        }
      },
    });
  };

  const handleCambiar = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass.length < 6) {
      showErrorDialog("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (newPass !== confirmPass) {
      showErrorDialog("Las contraseñas no coinciden.");
      return;
    }
    confirmar.mutate();
  };

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} /> Regresar
      </button>
      <h2 className="text-lg font-semibold">Recuperar contraseña</h2>

      {step === "solicitar" ? (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Ingresa tu RFC o usuario y te enviaremos por correo un código de un solo uso para
            restablecer tu contraseña.
          </p>
          <form className="mt-4 space-y-4" onSubmit={handleSolicitar}>
            <div>
              <label className="ckl-label">RFC / Usuario</label>
              <input
                className="ckl-input"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                placeholder="RFC / Usuario"
              />
            </div>
            <button type="submit" className="ckl-btn-primary w-full justify-center">
              Enviar código
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Ingresa el código de un solo uso y define tu nueva contraseña.
          </p>
          <div className="mt-3 rounded-md border bg-muted px-3 py-2 text-[11px] text-muted-foreground">
            <b>Modo demo:</b> no hay un servicio de correo conectado, así que tu código es{" "}
            <b>{demoCode}</b> (válido 10 minutos, un solo uso).
          </div>
          <form className="mt-4 space-y-4" onSubmit={handleCambiar}>
            <div>
              <label className="ckl-label">Código</label>
              <input
                className="ckl-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                placeholder="123456"
                maxLength={6}
              />
            </div>
            <div>
              <label className="ckl-label">Nueva contraseña</label>
              <input
                type="password"
                className="ckl-input"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="ckl-label">Confirmar contraseña</label>
              <input
                type="password"
                className="ckl-input"
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="ckl-btn-primary w-full justify-center">
              Cambiar contraseña
            </button>
          </form>
        </>
      )}
    </div>
  );
}
