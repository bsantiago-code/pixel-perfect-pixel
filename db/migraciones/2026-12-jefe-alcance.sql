-- =====================================================================================
-- Migración: Alcance del Jefe Inmediato en la autorización                       (MySQL 8.4)
--
-- Qué hace:
--   sp_autorizar_solicitud → se recrea igual que en db/schema.sql. Ahora el paso "jefe" solo lo
--   puede autorizar o rechazar el jefe directo del solicitante (usuarios.jefe_id) o un rol con
--   `ver_todo` (p. ej. administrador). Antes lo impedía únicamente la API (exigirAlcance); con
--   esto la regla queda también en la base de datos.
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no borra datos.
-- Úsalo en bases que ya existen (con `npm run db:setup` no hace falta: schema.sql ya lo incluye,
-- pero db:setup BORRA todo).
--
-- Ejecución:
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-12-jefe-alcance.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

DROP PROCEDURE IF EXISTS sp_autorizar_solicitud;
DELIMITER $$
-- Autoriza o rechaza el paso que le corresponda al usuario (jefe o finanzas).
-- p_decision: 'autorizado' | 'rechazado'. Reglas de estatus.tsx:
--   · nadie autoriza ni rechaza su propia solicitud;
--   · paso jefe: permiso autorizar_lte5000 y jefe_status = Pendiente (sin importar el monto), y solo lo da
--     el jefe directo del solicitante (usuarios.jefe_id) o un rol con ver_todo (p. ej. administrador);
--   · paso finanzas: permiso autorizar_gt5000, monto > umbral_finanzas, jefe ya autorizó;
--   · la solicitud pasa a Cerrado al completar los pasos requeridos; el rechazo exige nota.
CREATE PROCEDURE sp_autorizar_solicitud(
  IN p_solicitud_id VARCHAR(40), IN p_user_id VARCHAR(40),
  IN p_decision VARCHAR(12), IN p_nota TEXT)
BEGIN
  DECLARE v_existe INT DEFAULT 0;
  DECLARE v_owner VARCHAR(40);
  DECLARE v_estatus VARCHAR(12);
  DECLARE v_jefe VARCHAR(12);
  DECLARE v_fin VARCHAR(12);
  DECLARE v_monto DECIMAL(12,2);
  DECLARE v_folio VARCHAR(10);
  DECLARE v_lte TINYINT(1) DEFAULT 0;
  DECLARE v_gt TINYINT(1) DEFAULT 0;
  DECLARE v_todo TINYINT(1) DEFAULT 0;
  DECLARE v_jefe_dueno VARCHAR(40) DEFAULT NULL;
  DECLARE v_umbral DECIMAL(12,2) DEFAULT 5000;
  DECLARE v_bloquear TINYINT(1) DEFAULT 0;
  DECLARE v_paso VARCHAR(20) DEFAULT NULL;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_decision NOT IN ('autorizado', 'rechazado') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La decisión debe ser "autorizado" o "rechazado".';
  END IF;

  START TRANSACTION;

  SELECT COUNT(*) INTO v_existe FROM solicitudes WHERE id = p_solicitud_id;
  IF v_existe = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La solicitud no existe.';
  END IF;

  SELECT user_id, estatus, jefe_status, finanzas_status, monto_total, folio
    INTO v_owner, v_estatus, v_jefe, v_fin, v_monto, v_folio
    FROM solicitudes WHERE id = p_solicitud_id FOR UPDATE;

  SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.permisos, '$.autorizar_lte5000')) = 'true', 0),
         COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.permisos, '$.autorizar_gt5000')) = 'true', 0),
         COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.permisos, '$.ver_todo')) = 'true', 0)
    INTO v_lte, v_gt, v_todo
    FROM usuarios u JOIN roles r ON r.id = u.rol_id
   WHERE u.id = p_user_id AND u.activo = 1;

  SELECT jefe_id INTO v_jefe_dueno FROM usuarios WHERE id = v_owner;

  SELECT COALESCE(CAST(JSON_UNQUOTE(valor) AS DECIMAL(12,2)), 5000) INTO v_umbral
    FROM configuracion WHERE clave = 'umbral_finanzas';

  IF v_estatus <> 'Abierto' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La solicitud ya no está abierta.';
  END IF;
  IF v_owner = p_user_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Nadie puede autorizar ni rechazar su propia solicitud.';
  END IF;

  IF v_lte = 1 AND v_jefe = 'Pendiente' THEN
    SET v_paso = 'jefe';
  ELSEIF v_gt = 1 AND v_monto > v_umbral AND v_jefe = 'Autorizado' AND v_fin = 'Pendiente' THEN
    SET v_paso = 'finanzas';
  END IF;
  IF v_paso IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No tienes un paso de autorización pendiente en esta solicitud.';
  END IF;
  -- Alcance: el paso "jefe" solo lo da el jefe directo del solicitante (o un rol con ver_todo).
  IF v_paso = 'jefe' AND v_todo = 0 AND (v_jefe_dueno IS NULL OR v_jefe_dueno <> p_user_id) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Solo el jefe inmediato del solicitante (o un administrador) puede autorizar o rechazar este paso.';
  END IF;

  IF p_decision = 'rechazado' AND (p_nota IS NULL OR TRIM(p_nota) = '') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Captura el motivo del rechazo.';
  END IF;

  -- Bloqueo por monto manual de hotel (parámetro bloquear_folio_monto_hotel).
  IF p_decision = 'autorizado' THEN
    SELECT COALESCE(JSON_UNQUOTE(valor) = 'true', 0) INTO v_bloquear
      FROM configuracion WHERE clave = 'bloquear_folio_monto_hotel';
    IF v_bloquear = 1 AND EXISTS (SELECT 1 FROM revisiones_monto
                                   WHERE solicitud_id = p_solicitud_id AND vigente = 1
                                     AND estado IN ('pendiente', 'rechazado')) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Bloqueado: el monto manual de hotel está pendiente o rechazado por Compras.';
    END IF;
  END IF;

  INSERT INTO autorizaciones (id, solicitud_id, rol_autorizador, user_id, status, fecha, nota)
  VALUES (CONCAT('a_', SUBSTRING(REPLACE(UUID(), '-', ''), 1, 10)), p_solicitud_id,
          IF(v_paso = 'jefe', 'jefe_inmediato', 'finanzas'), p_user_id, p_decision, CURDATE(),
          COALESCE(IF(p_decision = 'rechazado', p_nota, ''), ''));

  IF p_decision = 'rechazado' THEN
    UPDATE solicitudes
       SET estatus = 'Rechazado', nota_rechazo = p_nota,
           jefe_status = IF(v_paso = 'jefe', 'Rechazado', jefe_status),
           finanzas_status = IF(v_paso = 'finanzas', 'Rechazado', finanzas_status)
     WHERE id = p_solicitud_id;
  ELSEIF v_paso = 'jefe' THEN
    UPDATE solicitudes
       SET jefe_status = 'Autorizado',
           estatus = IF(finanzas_status = 'N/A', 'Cerrado', estatus)
     WHERE id = p_solicitud_id;
  ELSE
    UPDATE solicitudes SET finanzas_status = 'Autorizado', estatus = 'Cerrado' WHERE id = p_solicitud_id;
  END IF;

  COMMIT;
  SELECT * FROM solicitudes WHERE id = p_solicitud_id;
END$$
DELIMITER ;

-- Verificación rápida:
--   SHOW CREATE PROCEDURE sp_autorizar_solicitud;
