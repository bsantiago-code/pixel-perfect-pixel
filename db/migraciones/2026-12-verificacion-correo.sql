-- =====================================================================================
-- Migración: Verificación del correo en el Pre-Registro                           (MySQL 8.4)
--
-- Qué hace: crea la tabla verificaciones_correo (código de 6 dígitos enviado al correo antes de
-- crear la cuenta; solo se guarda la huella HMAC del código).
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no borra datos.
--
-- Ejecución:
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-12-verificacion-correo.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

CREATE TABLE IF NOT EXISTS verificaciones_correo (
  id          VARCHAR(40)  NOT NULL,
  correo      VARCHAR(150) NOT NULL COMMENT 'En minúsculas',
  code        VARCHAR(64)  NOT NULL COMMENT 'HMAC-SHA256 del código de 6 dígitos (el código en claro no se guarda)',
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  intentos    INT          NOT NULL DEFAULT 0,
  used        TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY ix_verif_correo (correo, used)
) ENGINE=InnoDB COMMENT='Códigos para verificar el correo en el Pre-Registro público';

SELECT 'Migración verificacion-correo aplicada' AS resultado;
