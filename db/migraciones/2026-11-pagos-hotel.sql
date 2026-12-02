-- =====================================================================================
-- Migración: Pagos pendientes de hotel (Finanzas)                                 (MySQL 8.x)
--
-- Regla acordada (nov 2026): el hotel ya NO se paga con tarjeta corporativa; se le DEPOSITA al usuario.
-- Finanzas paga los viernes ("Día de depósito" de Configuración). El corte es automático: en cada corte
-- entran las estancias de folios autorizados (Cerrado) cuyo hospedaje empieza en la semana siguiente
-- (sábado a viernes) y, como "Atrasado", las que ya empezaron y siguen sin pagar. Se deposita uno por
-- persona (todas sus estancias del corte) y Finanzas registra fecha de pago y referencia.
--
-- Qué hace:
--   1. usuarios           → columnas banco y clabe (la CLABE se guarda CIFRADA por la API, AES-256-GCM).
--   2. pagos_hotel        → tabla nueva: un renglón por estancia pagada; deposito_id agrupa el depósito.
--   3. v_pagos_hotel      → vista: cada estancia de hotel con su monto (tarifa × noches) y su pago, si existe.
--   4. triggers           → trg_pagos_hotel_bi (valida y toma folio/usuario/monto de la estancia),
--                           trg_pagos_hotel_ai / _ad (bitácora).
--   5. sp_revertir_autorizaciones → ya no revierte un folio cuyo hotel ya se pagó.
--   6. roles.permisos     → "pagos_pendientes": true para administrador y finanzas, solo si aún no tienen
--                           la clave (no pisa lo que el administrador haya definido en Permisos).
--   7. configuracion      → "pagos_hotel_desde": fecha de arranque (por omisión, hoy), si aún no existe.
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no borra datos.
-- Úsalo en bases que ya existen (con `npm run db:setup` no hace falta: schema.sql ya lo incluye,
-- pero db:setup BORRA todo).
--
-- Ejecución:
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-11-pagos-hotel.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

-- 1. Datos bancarios del usuario (solo si faltan las columnas).
SET @falta = (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'banco');
SET @sql = IF(@falta,
  'ALTER TABLE usuarios ADD COLUMN banco VARCHAR(80) NULL COMMENT ''Banco para el depósito de viáticos/hotel'' AFTER departamento_id',
  'SELECT 1');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;

SET @falta = (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'clabe');
SET @sql = IF(@falta,
  'ALTER TABLE usuarios ADD COLUMN clabe VARCHAR(255) NULL COMMENT ''CLABE interbancaria CIFRADA (enc:v1:…, llave APP_SECRET); nunca en claro'' AFTER banco',
  'SELECT 1');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;

-- 2. Pagos de hotel.
CREATE TABLE IF NOT EXISTS pagos_hotel (
  id            VARCHAR(40)   NOT NULL,
  deposito_id   VARCHAR(40)   NOT NULL COMMENT 'Agrupa las estancias pagadas en un mismo depósito',
  estancia_id   VARCHAR(40)   NOT NULL COMMENT 'destino_hoteles.id',
  solicitud_id  VARCHAR(10)   NOT NULL COMMENT 'Folio de la solicitud (solicitudes.folio); lo pone el trigger',
  user_id       VARCHAR(40)   NOT NULL COMMENT 'A quién se le depositó (el solicitante); lo pone el trigger',
  noches        INT           NOT NULL DEFAULT 0 COMMENT 'Fotografía al pagar',
  tarifa        DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT 'Tarifa por noche al pagar',
  monto         DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT 'tarifa × noches; lo calcula el trigger',
  corte         DATE          NOT NULL COMMENT 'Fecha del corte en que se pagó',
  fecha_pago    DATE          NOT NULL,
  referencia    VARCHAR(100)  NOT NULL COMMENT 'Referencia / folio del depósito bancario',
  notas         VARCHAR(500)  NULL,
  pagado_por    VARCHAR(40)   NOT NULL,
  pagado_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_pagos_hotel_estancia (estancia_id),
  KEY ix_pagos_hotel_deposito (deposito_id),
  KEY ix_pagos_hotel_solicitud (solicitud_id),
  KEY ix_pagos_hotel_fecha (fecha_pago),
  CONSTRAINT fk_pagos_hotel_estancia  FOREIGN KEY (estancia_id)  REFERENCES destino_hoteles (id) ON DELETE RESTRICT,
  CONSTRAINT fk_pagos_hotel_solicitud FOREIGN KEY (solicitud_id) REFERENCES solicitudes (folio) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_pagos_hotel_usuario   FOREIGN KEY (user_id)      REFERENCES usuarios (id) ON DELETE RESTRICT
) ENGINE=InnoDB COMMENT='Depósitos al usuario por su hospedaje (módulo Pagos pendientes, Finanzas)';

-- 3. Vista: cada estancia de hotel con su monto y su pago.
CREATE OR REPLACE VIEW v_pagos_hotel AS
  SELECT h.id AS estancia_id, s.id AS solicitud_uid, s.folio, s.user_id, u.nombre AS usuario, u.correo,
         s.empresa, so.sociedad_sap, dep.nombre AS departamento, s.estatus,
         d.estado AS destino, COALESCE(ho.nombre, 'Sin hotel de catálogo') AS hotel, ho.ciudad,
         h.tipo_habitacion, h.manual, h.fecha_inicio, h.fecha_fin,
         DATEDIFF(h.fecha_fin, h.fecha_inicio) AS noches, h.monto AS tarifa,
         ROUND(h.monto * DATEDIFF(h.fecha_fin, h.fecha_inicio), 2) AS monto,
         p.id AS pago_id, p.deposito_id, p.corte, p.fecha_pago, p.referencia, p.notas AS pago_notas,
         p.monto AS monto_pagado, p.pagado_por, p.pagado_at
    FROM destino_hoteles h
    JOIN solicitud_destinos d ON d.id = h.destino_id
    JOIN solicitudes s        ON s.folio = d.solicitud_id
    JOIN usuarios u           ON u.id = s.user_id
    LEFT JOIN sociedades so   ON so.nombre = s.empresa
    LEFT JOIN departamentos dep ON dep.id = s.departamento_id
    LEFT JOIN hoteles ho      ON ho.id = h.hotel_id
    LEFT JOIN pagos_hotel p   ON p.estancia_id = h.id;

DELIMITER $$

-- 4. Triggers.
DROP TRIGGER IF EXISTS trg_pagos_hotel_bi$$
CREATE TRIGGER trg_pagos_hotel_bi BEFORE INSERT ON pagos_hotel FOR EACH ROW
BEGIN
  DECLARE v_folio VARCHAR(10);
  DECLARE v_user VARCHAR(40);
  DECLARE v_estatus VARCHAR(20);
  DECLARE v_tarifa DECIMAL(12,2);
  DECLARE v_noches INT;

  SELECT s.folio, s.user_id, s.estatus, h.monto, DATEDIFF(h.fecha_fin, h.fecha_inicio)
    INTO v_folio, v_user, v_estatus, v_tarifa, v_noches
    FROM destino_hoteles h
    JOIN solicitud_destinos d ON d.id = h.destino_id
    JOIN solicitudes s ON s.folio = d.solicitud_id
   WHERE h.id = NEW.estancia_id;

  IF v_folio IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La estancia de hotel ya no existe.';
  END IF;
  IF v_estatus <> 'Cerrado' THEN
    SET @ckl_msg = CONCAT('El folio ', v_folio, ' no está autorizado: no se puede pagar su hotel.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = @ckl_msg;
  END IF;
  IF EXISTS (SELECT 1 FROM pagos_hotel WHERE estancia_id = NEW.estancia_id) THEN
    SET @ckl_msg = CONCAT('El hotel del folio ', v_folio, ' ya se había pagado.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = @ckl_msg;
  END IF;
  IF v_tarifa * v_noches <= 0 THEN
    SET @ckl_msg = CONCAT('El hotel del folio ', v_folio, ' no tiene monto a pagar.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = @ckl_msg;
  END IF;

  -- El folio, el beneficiario y el monto salen de la estancia: la API no los manda.
  SET NEW.solicitud_id = v_folio,
      NEW.user_id = v_user,
      NEW.tarifa = v_tarifa,
      NEW.noches = v_noches,
      NEW.monto = ROUND(v_tarifa * v_noches, 2);
END$$

DROP TRIGGER IF EXISTS trg_pagos_hotel_ai$$
CREATE TRIGGER trg_pagos_hotel_ai AFTER INSERT ON pagos_hotel FOR EACH ROW
BEGIN
  CALL sp_registrar_log('pago_hotel_registrado', 'solicitud', NEW.solicitud_id, @ckl_usuario_id,
    JSON_OBJECT('folio', NEW.solicitud_id, 'estancia_id', NEW.estancia_id, 'deposito_id', NEW.deposito_id,
                'usuario', (SELECT nombre FROM usuarios WHERE id = NEW.user_id), 'monto', NEW.monto,
                'corte', NEW.corte, 'fecha_pago', NEW.fecha_pago, 'referencia', NEW.referencia));
END$$

DROP TRIGGER IF EXISTS trg_pagos_hotel_ad$$
CREATE TRIGGER trg_pagos_hotel_ad AFTER DELETE ON pagos_hotel FOR EACH ROW
BEGIN
  CALL sp_registrar_log('pago_hotel_eliminado', 'solicitud', OLD.solicitud_id, @ckl_usuario_id,
    JSON_OBJECT('folio', OLD.solicitud_id, 'estancia_id', OLD.estancia_id, 'deposito_id', OLD.deposito_id,
                'usuario', (SELECT nombre FROM usuarios WHERE id = OLD.user_id), 'monto', OLD.monto,
                'fecha_pago', OLD.fecha_pago, 'referencia', OLD.referencia));
END$$

-- 5. Revertir autorizaciones: no si el hotel del folio ya se depositó (el usuario podría editarlo después).
DROP PROCEDURE IF EXISTS sp_revertir_autorizaciones$$
CREATE PROCEDURE sp_revertir_autorizaciones(IN p_solicitud_id VARCHAR(40), IN p_admin_id VARCHAR(40))
BEGIN
  DECLARE v_es_admin INT DEFAULT 0;
  DECLARE v_folio VARCHAR(10);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  SELECT COUNT(*) INTO v_es_admin
    FROM usuarios u JOIN roles r ON r.id = u.rol_id
   WHERE u.id = p_admin_id AND u.activo = 1 AND r.nombre = 'administrador';
  IF v_es_admin = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Solo un administrador puede revertir autorizaciones.';
  END IF;

  SELECT folio INTO v_folio FROM solicitudes WHERE id = p_solicitud_id;
  IF v_folio IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La solicitud no existe.';
  END IF;

  IF EXISTS (SELECT 1 FROM pagos_hotel WHERE solicitud_id = v_folio) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'No se puede revertir: el hotel de este folio ya se le depositó al usuario (Pagos pendientes).';
  END IF;

  START TRANSACTION;
  DELETE FROM autorizaciones WHERE solicitud_id = v_folio;
  UPDATE solicitudes
     SET estatus = 'Abierto', jefe_status = 'Pendiente',
         finanzas_status = IF(finanzas_status = 'N/A', 'N/A', 'Pendiente'), nota_rechazo = NULL
   WHERE id = p_solicitud_id;
  CALL sp_registrar_log('autorizaciones_revertidas', 'solicitud', p_solicitud_id, p_admin_id,
                        JSON_OBJECT('folio', v_folio));
  COMMIT;
END$$

DELIMITER ;

-- 6. Permiso nuevo (solo donde falta la clave).
UPDATE roles
   SET permisos = JSON_SET(permisos, '$.pagos_pendientes', CAST('true' AS JSON))
 WHERE nombre IN ('administrador', 'finanzas')
   AND JSON_EXTRACT(permisos, '$.pagos_pendientes') IS NULL;

-- 7. Fecha de arranque: solo los hospedajes que empiezan en esta fecha o después se pagan por depósito (los
--    anteriores se pagaron con tarjeta corporativa, con la regla anterior). Por omisión, el día en que se corre
--    esta migración; el administrador la cambia en Configuración → "Pagos de hotel por depósito desde".
INSERT IGNORE INTO configuracion (clave, valor)
VALUES ('pagos_hotel_desde', JSON_QUOTE(DATE_FORMAT(CURDATE(), '%Y-%m-%d')));

-- Verificación rápida:
--   DESCRIBE pagos_hotel;
--   SHOW COLUMNS FROM usuarios LIKE 'clabe';
--   SELECT nombre, JSON_EXTRACT(permisos, '$.pagos_pendientes') AS pagos_pendientes FROM roles;
--   SELECT folio, usuario, hotel, fecha_inicio, noches, tarifa, monto, pago_id FROM v_pagos_hotel;
