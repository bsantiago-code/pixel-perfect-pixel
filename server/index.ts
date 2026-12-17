import process from "node:process";

import cookieParser from "cookie-parser";
import express from "express";

import { getPool } from "./db.ts";
import { errorHandler, HttpError } from "./http.ts";
import { adminRouter } from "./routes/admin.ts";
import { authRouter } from "./routes/auth.ts";
import { comprobacionRouter } from "./routes/comprobacion.ts";
import { comprasRouter } from "./routes/compras.ts";
import { documentosRouter } from "./routes/documentos.ts";
import { compensacionesRouter } from "./routes/compensaciones.ts";
import { pagosRouter } from "./routes/pagos.ts";
import { preregistrosRouter } from "./routes/preregistros.ts";
import { presupuestosRouter } from "./routes/presupuestos.ts";
import { solicitudesRouter } from "./routes/solicitudes.ts";
import { iniciarProgramador } from "./services/alertas.ts";
import { cifrarSecretosPendientes, exigirLlave } from "./seguridad.ts";
import { validarConfigAlmacen } from "./storage/index.ts";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", async (_req, res) => {
  // Público: solo informa si la API y la base responden; nunca versión ni nombre de la base.
  try {
    await getPool().query("SELECT 1");
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// Rutas públicas (login, reset, pre-registro) y autenticadas.
app.use("/api", authRouter);
app.use("/api", adminRouter);
app.use("/api", solicitudesRouter);
app.use("/api", comprobacionRouter);
app.use("/api", comprasRouter);
app.use("/api", documentosRouter);
app.use("/api", compensacionesRouter);
app.use("/api", preregistrosRouter);
app.use("/api", presupuestosRouter);
app.use("/api", pagosRouter);

app.use("/api", () => {
  throw new HttpError(404, "Ruta no encontrada.");
});
app.use(errorHandler);

const port = Number(process.env.API_PORT || 3001);
exigirLlave();
try {
  console.log(validarConfigAlmacen());
} catch (e) {
  console.error((e as Error).message + " Ver .env.example y docs/almacenamiento-aws-s3.md.");
  process.exit(1);
}
cifrarSecretosPendientes()
  .catch((e) => {
    console.error("No se pudieron cifrar los secretos pendientes:", e);
    process.exit(1);
  })
  .then(() => {
    app.listen(port, "127.0.0.1", () => {
      console.log(`API Portal de Viáticos escuchando en http://127.0.0.1:${port}`);
      iniciarProgramador(); // alerta semanal a Tesorería (jueves 17:00, hora de México)
    });
  });
