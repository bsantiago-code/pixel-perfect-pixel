-- =====================================================================================
-- Migración: Desactivación lógica de usuarios (soft delete)                       (MySQL 8.4)
--
-- Qué hace:
--   trg_usuarios_bd → impide DELETE sobre `usuarios` (se conserva el historial); la baja es activo = 0.
--   trg_usuarios_au → se recrea con el trigger vigente de db/schema.sql: además de sincronizar nombre y
--   departamento, al desactivar cierra las sesiones y registra usuario_desactivado / usuario_reactivado.
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no borra datos.
-- Úsalo en bases que ya existen (con `npm run db:setup` no hace falta: schema.sql ya lo incluye,
-- pero db:setup BORRA todo). Debe correrse DESPUÉS de las migraciones del modelo por folio y de presupuestos.
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

DROP TRIGGER IF EXISTS trg_usuarios_bd;
DROP TRIGGER IF EXISTS trg_usuarios_au;
DELIMITER $$

-- Usuarios: desactivación lógica (soft delete). Un usuario NUNCA se borra: el historial (solicitudes,
-- autorizaciones, notas, validaciones, bitácora) depende de su fila. Para dar de baja se pone activo = 0.
CREATE TRIGGER trg_usuarios_bd BEFORE DELETE ON usuarios FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
    'Los usuarios no se eliminan para conservar el historial; desactívalo (activo = 0) en su lugar.';
END$$

-- Usuarios: autorizaciones.user_nombre siempre es el nombre vigente del usuario (se propaga al renombrar).
-- Al asignarle departamento a quien no tenía, sus folios sin departamento pasan a ese departamento
-- (para que cuenten en su presupuesto). Un cambio de departamento NO mueve los folios ya registrados.
-- Al desactivar a un usuario (activo = 0) se cierra su sesión de inmediato; desactivar/reactivar queda en la bitácora.
CREATE TRIGGER trg_usuarios_au AFTER UPDATE ON usuarios FOR EACH ROW
BEGIN
  IF OLD.activo <> NEW.activo THEN
    IF NEW.activo = 0 THEN
      DELETE FROM sesiones WHERE user_id = NEW.id;
    END IF;
    CALL sp_registrar_log(IF(NEW.activo = 0, 'usuario_desactivado', 'usuario_reactivado'), 'usuario', NEW.id, @ckl_usuario_id,
      JSON_OBJECT('nombre', NEW.nombre, 'correo', NEW.correo));
  END IF;
  IF NOT (NEW.nombre <=> OLD.nombre) THEN
    UPDATE autorizaciones SET user_nombre = NEW.nombre WHERE user_id = NEW.id;
  END IF;
  IF OLD.departamento_id IS NULL AND NEW.departamento_id IS NOT NULL THEN
    UPDATE solicitudes SET departamento_id = NEW.departamento_id
     WHERE user_id = NEW.id AND departamento_id IS NULL;
  END IF;
  IF NOT (OLD.departamento_id <=> NEW.departamento_id) THEN
    CALL sp_registrar_log('usuario_departamento', 'usuario', NEW.id, @ckl_usuario_id,
      JSON_OBJECT('usuario', NEW.nombre,
                  'antes', (SELECT nombre FROM departamentos WHERE id = OLD.departamento_id),
                  'despues', (SELECT nombre FROM departamentos WHERE id = NEW.departamento_id)));
  END IF;
END$$

DELIMITER ;
