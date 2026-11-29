#!/bin/bash
set -eu
gsql -d postgres -U omm -v ON_ERROR_STOP=1 -v library_password="$APP_DB_PASSWORD" -f /library-init/schema.sql
