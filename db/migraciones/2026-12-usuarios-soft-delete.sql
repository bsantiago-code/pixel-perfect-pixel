-- =====================================================================================
-- Migración: Desactivación lógica de usuarios (soft delete)                      (MySQL 8.4)
--
-- Qué hace:
--   trg_usuarios_bd → impide DELETE sobre `usuarios` (se conserva el historial); se da de baja con activo = 0.
--   trg_usuarios_au → al desactivar cierra sus sesiones y registra usuario_desactivado / usuario_reactivado.
-- Es IDEMPOTENTE y no toca datos.
--
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-12-usuarios-soft-delete.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

DROP TRIGGER IF EXISTS trg_usuarios_bd;
DROP TRIGGER IF EXISTS trg_usuarios_au;
DELIMITER $$

CREATE TRIGGER trg_usuarios_bd BEFORE DELETE ON usuarios FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT =
    'Los usuarios no se eliminan para conservar el historial; desactívalo (activo = 0) en su lugar.';
END$$

CREATE TRIGGER trg_usuarios_au AFTER UPDATE ON usuarios FOR EACH ROW
BEGIN
  IF OLD.activo <> NEW.activo THEN
    IF NEW.activo = 0 THEN
      DELETE FROM sesiones WHERE user_id = NEW.id;
    END IF;
    CALL sp_registrar_log(IF(NEW.activo = 0, 'usuario_desactivado', 'usuario_reactivado'), 'usuario', NEW.id, NULL,
      JSON_OBJECT('nombre', NEW.nombre, 'correo', NEW.correo));
  END IF;
END$$

DELIMITER ;
