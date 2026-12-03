#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../.."
: "${CORE_SOURCE:?Set CORE_SOURCE to an OncoKB core git checkout}"
CORE_SOURCE=$(cd "$CORE_SOURCE" && pwd)
export CORE_SOURCE
# Core under test: oncokb/oncokb#4288 (gateway shared secret). CI pins the same commit.
CORE_REF=${CORE_REF:-0769c55d820214c0149c34b11c0faa38f01e416b}
core_head=$(git -C "$CORE_SOURCE" rev-parse HEAD)
if [[ "$core_head" != "$CORE_REF" ]]; then
    echo "Warning: CORE_SOURCE HEAD is $core_head, expected $CORE_REF." >&2
fi
export CORE_DB_PORT=${CORE_DB_PORT:-43306} GATEWAY_DB_PORT=${GATEWAY_DB_PORT:-43307}
export CORE_PORT=${CORE_PORT:-48080} UPSTREAM_PORT=${UPSTREAM_PORT:-48081}
export GATEWAY_PORT=${GATEWAY_PORT:-49095}
compose=(docker compose --project-name oncokb-mcp-gw -f "$here/compose.yml")
# A crashed run can leave this project's containers and volumes behind.
"${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
for name in CORE_DB_PORT GATEWAY_DB_PORT CORE_PORT UPSTREAM_PORT GATEWAY_PORT; do
    if lsof -nP -iTCP:"${!name}" -sTCP:LISTEN >/dev/null 2>&1; then
        echo "$name ${!name} is already in use:" >&2
        lsof -nP -iTCP:"${!name}" -sTCP:LISTEN >&2 || true
        exit 1
    fi
done
report=${MCP_E2E_REPORT_DIR:-"$PWD/target/mcp-gateway-e2e"}
mkdir -p "$report"
report=$(cd "$report" && pwd)
scratch=$(mktemp -d)
# Test-only gateway->core secret: fresh per run, 64 hex characters, never written to disk.
MCP_GATEWAY_SECRET=$(openssl rand -hex 32)
export MCP_GATEWAY_SECRET
core_pid=
gateway_pid=
stack_started=
remove_image=
startup_timeout=${MCP_E2E_STARTUP_TIMEOUT:-900}

cleanup() {
    status=$?
    trap - EXIT
    for pid in "$gateway_pid" "$core_pid"; do
        if [[ -n "$pid" ]]; then
            kill "$pid" 2>/dev/null || true
            wait "$pid" 2>/dev/null || true
        fi
    done
    if [[ -n "$stack_started" ]]; then
        "${compose[@]}" logs --no-color >"$report/compose.log" 2>&1 || true
        "${compose[@]}" down -v --remove-orphans || status=1
    fi
    if [[ -n "$remove_image" ]] && docker image inspect mysql:8.0.36 >/dev/null 2>&1; then
        docker image rm mysql:8.0.36 || status=1
    fi
    rm -rf "$scratch"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

wait_for() {
    local pid=$1 url=$2 expected=$3
    local deadline=$((SECONDS + startup_timeout))
    while (( SECONDS < deadline )); do
        kill -0 "$pid" 2>/dev/null || break
        if curl -sS --max-time 2 --write-out '\n%{http_code}\n' "$url" 2>/dev/null | rg -i "$expected" >/dev/null; then
            return
        fi
        sleep 1
    done
    echo "Readiness probe failed for $url. See $report for logs." >&2
    return 1
}

if [[ -z ${CORE_WAR:-} || -z ${CORE_RUNNER_JAR:-} ]]; then
    mkdir "$scratch/core"
    git -C "$CORE_SOURCE" archive HEAD | tar -x -C "$scratch/core"
    core_maven=${CORE_MAVEN:-mvn}
    "$core_maven" -B -ntp -f "$scratch/core/pom.xml" -Penterprise -DskipTests package >"$report/core-build.log" 2>&1
    wars=("$scratch/core/web/target/"*.war)
    CORE_WAR=${wars[0]}
    CORE_RUNNER_JAR="$scratch/core/web/target/dependency/webapp-runner.jar"
fi
if [[ -z ${GATEWAY_JAR:-} ]]; then
    # Select only the jar this build wrote, never a stale one left in target/.
    touch "$scratch/gateway-build-start"
    sleep 1
    ./mvnw -B -ntp -Pdev -DskipTests package >"$report/gateway-build.log" 2>&1
    jars=()
    while IFS= read -r jar; do jars+=("$jar"); done < <(find target -maxdepth 1 -name '*.jar' -newer "$scratch/gateway-build-start")
    if (( ${#jars[@]} != 1 )); then
        echo "Expected one freshly built gateway jar in target/, found ${#jars[@]}: ${jars[*]:-none}" >&2
        exit 1
    fi
    GATEWAY_JAR=${jars[0]}
fi
for artifact in "$CORE_WAR" "$CORE_RUNNER_JAR" "$GATEWAY_JAR"; do
    [[ -f "$artifact" ]] || { echo "Missing artifact $artifact" >&2; exit 1; }
done
if ! docker image inspect mysql:8.0.36 >/dev/null 2>&1; then
    remove_image=1
fi
javac -proc:none -cp "$CORE_RUNNER_JAR" -d "$scratch" "$here/CoreTomcat.java"
stack_started=1
"${compose[@]}" up -d --wait --wait-timeout 180
java -Xmx768m '-Dtomcat.util.scan.StandardJarScanFilter.jarsToSkip=*' -Dmcp.enabled=true "-Dmcp.gateway_secret=$MCP_GATEWAY_SECRET" -Dredis.enable=false \
    -Djdbc.driverClassName=com.mysql.jdbc.Driver \
    "-Djdbc.url=jdbc:mysql://127.0.0.1:$CORE_DB_PORT/oncokb_v7_1_demo?useUnicode=yes&characterEncoding=UTF-8&useSSL=false&allowPublicKeyRetrieval=true" \
    -Djdbc.username=root -Djdbc.password=root \
    -cp "$scratch:$CORE_RUNNER_JAR" CoreTomcat "$scratch/tomcat" "$CORE_PORT" "$CORE_WAR" >"$report/core.log" 2>&1 &
core_pid=$!
wait_for "$core_pid" "http://127.0.0.1:$CORE_PORT/api/v1/annotate/mutations/byProteinChange?hugoSymbol=BRAF&alteration=V600E" '"dataVersion"[[:space:]]*:[[:space:]]*"v7[.]1"'

# One usage writer thread commits writes in request order. The test's usage barrier relies on it.
# The usage list is production-like and leaves out MCP: MCP tool calls are metered regardless.
# The raised rate limit keeps fast runs clear of 429; no case exercises the limiter.
APPLICATION_MCPGATEWAYSECRET=$MCP_GATEWAY_SECRET java -Xmx768m -jar "$GATEWAY_JAR" \
    --spring.profiles.active=dev --spring.devtools.restart.enabled=false \
    --server.address=127.0.0.1 "--server.port=$GATEWAY_PORT" \
    "--spring.datasource.url=jdbc:mysql://127.0.0.1:$GATEWAY_DB_PORT/oncokb_public?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC" \
    --spring.jpa.show-sql=false "--application.api-proxy-url=http://127.0.0.1:$UPSTREAM_PORT" \
    --application.token-usage-check=/api/v1/utils,/api/v1/annotate --application.mcp-read-timeout-ms=5000 \
    --application.rate-limit.capacity=1000 \
    --application.token-stats.executor.core-pool-size=1 --application.token-stats.executor.max-pool-size=1 >"$report/gateway.log" 2>&1 &
gateway_pid=$!
wait_for "$gateway_pid" "http://127.0.0.1:$GATEWAY_PORT/api/v1/mcp" '^401$'
# Dev starts Liquibase asynchronously. Wait for the tables and its schema lock.
for (( attempt=0; attempt<120; attempt++ )); do
    if "${compose[@]}" exec -T gateway-db mysql -N -uroot -proot oncokb_public \
        -e "SELECT (COUNT(*) = 1) AND NOT (SELECT LOCKED FROM DATABASECHANGELOGLOCK WHERE ID = 1)
            FROM token WHERE id = 4; SELECT 1 FROM token_stats LIMIT 0;" \
        2>"$report/gateway-schema.log" | rg -qx 1; then
        break
    fi
    sleep 1
done
if (( attempt == 120 )); then
    echo "Gateway schema did not become ready. See $report/gateway-schema.log." >&2
    exit 1
fi
"${compose[@]}" exec -T gateway-db mysql -uroot -proot oncokb_public <"$here/seed.sql"
PYTHONDONTWRITEBYTECODE=1 uv run --isolated --python 3.12 --with-requirements "$here/requirements.lock" \
    pytest -p no:cacheprovider -q -rx --tb=short --durations=0 --junitxml="$report/junit.xml" "$here/test_gateway.py" \
    2>&1 | tee "$report/pytest.log"
