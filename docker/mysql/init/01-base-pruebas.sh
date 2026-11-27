#!/bin/bash
# Se ejecuta solo la primera vez que se crea el volumen.
# Crea la base separada para pruebas automáticas (los datos de prueba no se mezclan con los reales).
set -e
mysql -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME_TEST\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON \`$DB_NAME_TEST\`.* TO '$MYSQL_USER'@'%';
FLUSH PRIVILEGES;
SQL
