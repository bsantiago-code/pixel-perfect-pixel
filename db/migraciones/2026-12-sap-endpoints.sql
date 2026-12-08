-- =====================================================================================
-- Migración: Endpoints de los servicios SAP                              (MySQL 8.4)
--
-- Qué hace:
--   configuracion → URL base de SAP y la ruta de cada servicio OData (PreAlta, Anticipo en efectivo KG, Anticipo con
--                   tarjetas KZ, Anticipo proveedor). Hoy apuntan al QAS; para producción basta cambiar `sap_url_base`.
--   Las credenciales (usuario y contraseña de SAP) NO van a la base: salen de SAP_USUARIO / SAP_PASSWORD en el .env.
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no pisa los valores ya guardados.
--
-- Ejecución:
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-12-sap-endpoints.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

INSERT INTO configuracion (clave, valor) VALUES
  ('sap_url_base', '"https://eccqas02.cklass.proatech.mx:44300/sap/opu/odata/sap"'),
  ('sap_ep_prealta', '"ZOD_PORTAL_VG_SRV/EPreAltaSet"'),
  ('sap_ep_anticipo_efectivo', '"ZOD_PVG_ANTICIPO_SRV/EAnticipoSet"'),
  ('sap_ep_anticipo_tarjetas', '"ZOD_PVG_ANTICIPO_SRV/EAnticipoSet"'),
  ('sap_ep_anticipo_proveedor', '"ZOD_PVG_ANTICIPO_PROV_SRV/EAnticipo_ProvSet"')
ON DUPLICATE KEY UPDATE clave = clave;

-- Verificación rápida:
--   SELECT clave, valor FROM configuracion WHERE clave = 'sap_url_base' OR clave LIKE 'sap_ep_%';
