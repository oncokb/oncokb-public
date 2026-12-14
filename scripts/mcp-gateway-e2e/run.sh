#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../.."
# Core under test: oncokb/oncokb#4288 (gateway shared secret). CI pins the same commit.
CORE_REF=${CORE_REF:-0769c55d820214c0149c34b11c0faa38f01e416b}
export CORE_DB_PORT=${CORE_DB_PORT:-43306} GATEWAY_DB_PORT=${GATEWAY_DB_PORT:-43307}
export CORE_PORT=${CORE_PORT:-48080} UPSTREAM_PORT=${UPSTREAM_PORT:-48081}
export GATEWAY_PORT=${GATEWAY_PORT:-49095}
compose=(docker compose --project-name oncokb-mcp-gw -f "$here/compose.yml")
report=${MCP_E2E_REPORT_DIR:-"$PWD/target/mcp-gateway-e2e"}
# Written only in keep-running mode: what --down must stop and delete.
state_file="$report/keep-running.state"
# Fixture personal API token (user 9101, ROLE_API) from seed.sql. Test-only; never a real credential.
api_token=deadbeef-0000-4000-8000-000000009101
keep=${MCP_E2E_KEEP:-}
skip_tests=${MCP_E2E_SKIP_TESTS:-}
down=${MCP_E2E_DOWN:-}
for arg in "$@"; do
    case "$arg" in
        --down) down=1 ;;
        *) echo "Unknown argument: $arg (supported: --down)" >&2; exit 2 ;;
    esac
done

fail() {
    printf '%s\n' "$@" >&2
    exit 1
}

# Reads one key from the keep-running state file.
state() {
    local key value
    while IFS='=' read -r key value; do
        if [[ "$key" == "$1" ]]; then
            printf '%s' "$value"
            return
        fi
    done <"$state_file"
}

# Succeeds when pid is alive and its command line contains marker, so a reused pid is never killed.
owned_pid() {
    [[ -n "$1" && -n "$2" ]] && ps -p "$1" -o command= 2>/dev/null | grep -qF -- "$2"
}

stop_pid() {
    local pid=$1 marker=$2
    owned_pid "$pid" "$marker" || return 0
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 60); do
        owned_pid "$pid" "$marker" || return 0
        sleep 1
    done
    kill -9 "$pid" 2>/dev/null || true
}

if [[ -n "$down" ]]; then
    if [[ -f "$state_file" ]]; then
        stop_pid "$(state gateway_pid)" "$(state gateway_marker)"
        stop_pid "$(state core_pid)" CoreTomcat
        CORE_SOURCE=${CORE_SOURCE:-$(state core_source)}
        kept_scratch=$(state scratch)
        remove_kept_image=$(state remove_image)
    else
        echo "No keep-running state at $state_file; removing containers only."
        kept_scratch=
        remove_kept_image=
    fi
    # Compose interpolates CORE_SOURCE even for down; the path itself is not used.
    export CORE_SOURCE=${CORE_SOURCE:-/nonexistent}
    "${compose[@]}" down -v --remove-orphans
    if [[ -n "$remove_kept_image" ]] && docker image inspect mysql:8.0.36 >/dev/null 2>&1; then
        docker image rm mysql:8.0.36
    fi
    if [[ -n "$kept_scratch" && -d "$kept_scratch" ]]; then
        rm -rf "$kept_scratch"
    fi
    rm -f "$state_file"
    echo "Stopped the MCP gateway e2e stack."
    exit 0
fi

# Cheap prerequisite checks, before anything is built or started.
if [[ -z ${CORE_SOURCE:-} ]]; then
    fail "CORE_SOURCE is not set." \
        "Point it at a git checkout of OncoKB core (oncokb/oncokb) at the head of oncokb/oncokb#4288," \
        "commit $CORE_REF. For example:" \
        "  git clone https://github.com/ForisKuang/oncokb.git ~/oncokb && git -C ~/oncokb checkout $CORE_REF" \
        "  CORE_SOURCE=~/oncokb scripts/mcp-gateway-e2e/run.sh" \
        "See scripts/mcp-gateway-e2e/README.md."
fi
[[ -d "$CORE_SOURCE" ]] || fail "CORE_SOURCE=$CORE_SOURCE is not a directory."
CORE_SOURCE=$(cd "$CORE_SOURCE" && pwd)
export CORE_SOURCE
core_head=$(git -C "$CORE_SOURCE" rev-parse HEAD 2>/dev/null) ||
    fail "CORE_SOURCE=$CORE_SOURCE is not a git checkout of OncoKB core."
if [[ "$core_head" != "$CORE_REF" ]]; then
    echo "Warning: CORE_SOURCE HEAD is $core_head, expected $CORE_REF." >&2
fi
if [[ -n "$skip_tests" && -z "$keep" ]]; then
    fail "MCP_E2E_SKIP_TESTS=1 only makes sense with MCP_E2E_KEEP=1."
fi
java_help=(
    "Set JAVA_HOME to a Java 8 JDK and put \$JAVA_HOME/bin first on PATH, for example:"
    "  export JAVA_HOME=\$(/usr/libexec/java_home -v 1.8)   # macOS, if a Java 8 JDK is installed"
    "  export PATH=\"\$JAVA_HOME/bin:\$PATH\""
    "On Apple Silicon without one, install a Zulu or Temurin 8 JDK for arm64. See the README."
)
command -v java >/dev/null 2>&1 || fail "java is not on PATH." "${java_help[@]}"
java_version=$(java -version 2>&1 | head -n 1 || true)
[[ "$java_version" == *'version "1.8.'* ]] || fail "java must be Java 8 (1.8); found: $java_version" "${java_help[@]}"
command -v javac >/dev/null 2>&1 || fail "javac is not on PATH; a Java 8 JDK (not a JRE) is required." "${java_help[@]}"
core_maven=${CORE_MAVEN:-mvn}
if [[ -z ${CORE_WAR:-} || -z ${CORE_RUNNER_JAR:-} ]] && ! command -v "$core_maven" >/dev/null 2>&1; then
    fail "Maven ($core_maven) was not found; it builds OncoKB core." \
        "Put mvn on PATH, set CORE_MAVEN to a Maven executable, or set CORE_WAR and CORE_RUNNER_JAR to a prebuilt core."
fi
tools="docker curl lsof openssl rg"
[[ -n "$skip_tests" ]] || tools="$tools uv"
for tool in $tools; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is not on PATH. See scripts/mcp-gateway-e2e/README.md."
done
docker info >/dev/null 2>&1 || fail "Docker is not running. Start Docker (Docker Desktop on macOS) and retry."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 (docker compose) is required."
db_timeout=${MCP_E2E_DB_TIMEOUT:-900}
[[ "$db_timeout" =~ ^[1-9][0-9]*$ ]] || fail "MCP_E2E_DB_TIMEOUT must be a positive number of seconds; got '$db_timeout'."
# Test-only gateway MCP read timeout. The suite's slow-upstream probe waits twice this long.
export MCP_E2E_MCP_READ_TIMEOUT_MS=${MCP_E2E_MCP_READ_TIMEOUT_MS:-5000}
[[ "$MCP_E2E_MCP_READ_TIMEOUT_MS" =~ ^[1-9][0-9]*$ ]] ||
    fail "MCP_E2E_MCP_READ_TIMEOUT_MS must be a positive number of milliseconds; got '$MCP_E2E_MCP_READ_TIMEOUT_MS'."

if [[ -f "$state_file" ]]; then
    if owned_pid "$(state core_pid)" CoreTomcat || owned_pid "$(state gateway_pid)" "$(state gateway_marker)"; then
        fail "A kept-running stack from an earlier run is still up. Stop it first with:" \
            "  $here/run.sh --down"
    fi
    rm -f "$state_file"
fi
# A crashed run can leave this project's containers and volumes behind.
"${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
for name in CORE_DB_PORT GATEWAY_DB_PORT CORE_PORT UPSTREAM_PORT GATEWAY_PORT; do
    if lsof -nP -iTCP:"${!name}" -sTCP:LISTEN >/dev/null 2>&1; then
        echo "$name ${!name} is already in use:" >&2
        lsof -nP -iTCP:"${!name}" -sTCP:LISTEN >&2 || true
        exit 1
    fi
done
mkdir -p "$report"
report=$(cd "$report" && pwd)
state_file="$report/keep-running.state"
scratch=$(mktemp -d)
# Test-only gateway->core secret: fresh per run, 64 hex characters, never written to disk.
MCP_GATEWAY_SECRET=$(openssl rand -hex 32)
export MCP_GATEWAY_SECRET
core_pid=
gateway_pid=
stack_started=
remove_image=
kept=
startup_timeout=${MCP_E2E_STARTUP_TIMEOUT:-900}
progress_pid=

cleanup() {
    status=$?
    trap - EXIT
    stop_progress
    if [[ -n "$kept" ]]; then
        exit "$status"
    fi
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
if [[ -n "$keep" ]]; then
    # Kept JVMs inherit this, so closing the terminal does not stop them.
    trap '' HUP
fi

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

# Kills pid and its descendants. The progress loop can be blocked in a docker call when Docker
# is overloaded; killing only the loop would leave wait stuck behind that call.
kill_tree() {
    local child
    for child in $(pgrep -P "$1" 2>/dev/null); do
        kill_tree "$child"
    done
    kill -9 "$1" 2>/dev/null || true
}

stop_progress() {
    if [[ -n "$progress_pid" ]]; then
        kill_tree "$progress_pid"
        wait "$progress_pid" 2>/dev/null || true
        progress_pid=
    fi
}

# One line per database container: service name and health status.
db_status() {
    local id
    for id in $("${compose[@]}" ps -aq core-db gateway-db 2>/dev/null); do
        docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}: {{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null
    done
}

# Starts both databases and waits up to MCP_E2E_DB_TIMEOUT seconds for their healthchecks.
start_databases() {
    local started=$SECONDS
    echo "Starting MySQL for core and the gateway; the demo dump import can take several minutes (timeout ${db_timeout}s)."
    (
        while sleep 30; do
            echo "Still waiting for databases ($((SECONDS - started))s): $(db_status | paste -sd ',' - | sed 's/,/, /g')"
        done
    ) &
    progress_pid=$!
    local status=0
    "${compose[@]}" up -d --wait --wait-timeout "$db_timeout" || status=$?
    stop_progress
    if (( status == 0 )); then
        echo "Databases healthy after $((SECONDS - started))s."
        return
    fi
    {
        echo "Databases did not become healthy within ${db_timeout}s (MCP_E2E_DB_TIMEOUT)."
        local service
        for service in core-db gateway-db; do
            echo "--- $service: $(db_status | rg "^$service: " | sed "s/^$service: //" || true)"
            "${compose[@]}" logs --no-color --tail 20 "$service" 2>&1 || true
        done
        echo "Slow MySQL initialization usually means Docker is short on memory or the host is swapping."
        echo "Close other applications or raise Docker's memory limit, or set MCP_E2E_DB_TIMEOUT higher, and retry."
    } >&2
    return "$status"
}

# Starts the gateway. "test" proxies through the pytest relay on UPSTREAM_PORT with the
# test-only settings; "keep" proxies straight to core with the profile's defaults.
start_gateway() {
    local mode=$1 log=$report/gateway.log
    if [[ "$mode" == test ]]; then
        # One usage writer thread commits writes in request order. The test's usage barrier relies on it.
        # The usage list is production-like and leaves out MCP: MCP tool calls are metered regardless.
        # The raised rate limit keeps fast runs clear of 429; no case exercises the limiter.
        APPLICATION_MCPGATEWAYSECRET=$MCP_GATEWAY_SECRET java -Xmx768m -jar "$GATEWAY_JAR" \
            --spring.profiles.active=dev --spring.devtools.restart.enabled=false \
            --server.address=127.0.0.1 "--server.port=$GATEWAY_PORT" \
            "--spring.datasource.url=jdbc:mysql://127.0.0.1:$GATEWAY_DB_PORT/oncokb_public?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC" \
            --spring.jpa.show-sql=false "--application.api-proxy-url=http://127.0.0.1:$UPSTREAM_PORT" \
            --application.token-usage-check=/api/v1/utils,/api/v1/annotate "--application.mcp-read-timeout-ms=$MCP_E2E_MCP_READ_TIMEOUT_MS" \
            --application.rate-limit.capacity=1000 \
            --application.token-stats.executor.core-pool-size=1 --application.token-stats.executor.max-pool-size=1 \
            </dev/null >"$log" 2>&1 &
    else
        log=$report/gateway-kept.log
        APPLICATION_MCPGATEWAYSECRET=$MCP_GATEWAY_SECRET java -Xmx768m -jar "$GATEWAY_JAR" \
            --spring.profiles.active=dev --spring.devtools.restart.enabled=false \
            --server.address=127.0.0.1 "--server.port=$GATEWAY_PORT" \
            "--spring.datasource.url=jdbc:mysql://127.0.0.1:$GATEWAY_DB_PORT/oncokb_public?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC" \
            --spring.jpa.show-sql=false "--application.api-proxy-url=http://127.0.0.1:$CORE_PORT" \
            --application.token-usage-check=/api/v1/utils,/api/v1/annotate \
            </dev/null >"$log" 2>&1 &
    fi
    gateway_pid=$!
    wait_for "$gateway_pid" "http://127.0.0.1:$GATEWAY_PORT/api/v1/mcp" '^401$'
}

if [[ -z ${CORE_WAR:-} || -z ${CORE_RUNNER_JAR:-} ]]; then
    mkdir "$scratch/core"
    git -C "$CORE_SOURCE" archive HEAD | tar -x -C "$scratch/core"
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
GATEWAY_JAR=$(cd "$(dirname "$GATEWAY_JAR")" && pwd)/$(basename "$GATEWAY_JAR")
if ! docker image inspect mysql:8.0.36 >/dev/null 2>&1; then
    remove_image=1
fi
javac -proc:none -cp "$CORE_RUNNER_JAR" -d "$scratch" "$here/CoreTomcat.java"
stack_started=1
start_databases
java -Xmx768m '-Dtomcat.util.scan.StandardJarScanFilter.jarsToSkip=*' -Dmcp.enabled=true "-Dmcp.gateway_secret=$MCP_GATEWAY_SECRET" -Dredis.enable=false \
    -Djdbc.driverClassName=com.mysql.jdbc.Driver \
    "-Djdbc.url=jdbc:mysql://127.0.0.1:$CORE_DB_PORT/oncokb_v7_1_demo?useUnicode=yes&characterEncoding=UTF-8&useSSL=false&allowPublicKeyRetrieval=true" \
    -Djdbc.username=root -Djdbc.password=root \
    -cp "$scratch:$CORE_RUNNER_JAR" CoreTomcat "$scratch/tomcat" "$CORE_PORT" "$CORE_WAR" </dev/null >"$report/core.log" 2>&1 &
core_pid=$!
wait_for "$core_pid" "http://127.0.0.1:$CORE_PORT/api/v1/annotate/mutations/byProteinChange?hugoSymbol=BRAF&alteration=V600E" '"dataVersion"[[:space:]]*:[[:space:]]*"v7[.]1"'
# Warm core's MCP path with one direct tool call, so a cold first call cannot outlast the gateway's
# read timeout. Direct core calls are not metered. The secret goes through stdin, never argv.
printf 'X-OncoKB-Gateway-Token: %s\n' "$MCP_GATEWAY_SECRET" |
    curl -sS --max-time 300 -o /dev/null --write-out 'Core MCP warm-up: HTTP %{http_code} in %{time_total}s\n' \
        -H @- -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
        -H 'MCP-Protocol-Version: 2025-11-25' \
        --data '{"jsonrpc":"2.0","id":"warm-up","method":"tools/call","params":{"name":"annotate_mutations_byProteinChange","arguments":{"hugoSymbol":"BRAF","alteration":"V600E","tumorType":"Melanoma"}}}' \
        "http://127.0.0.1:$CORE_PORT/api/v1/mcp" || echo "Core MCP warm-up failed; continuing." >&2

if [[ -n "$skip_tests" ]]; then
    start_gateway keep
else
    start_gateway test
fi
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
if [[ -z "$skip_tests" ]]; then
    PYTHONDONTWRITEBYTECODE=1 uv run --isolated --python 3.12 --with-requirements "$here/requirements.lock" \
        pytest -p no:cacheprovider -q -rx --tb=short --durations=0 --junitxml="$report/junit.xml" "$here/test_gateway.py" \
        2>&1 | tee "$report/pytest.log"
fi
[[ -n "$keep" ]] || exit 0

if [[ -z "$skip_tests" ]]; then
    # The test gateway proxies through the pytest relay, which has exited. Restart it against core.
    kill "$gateway_pid" 2>/dev/null || true
    wait "$gateway_pid" 2>/dev/null || true
    start_gateway keep
fi
{
    echo "core_pid=$core_pid"
    echo "gateway_pid=$gateway_pid"
    echo "gateway_marker=$GATEWAY_JAR"
    echo "scratch=$scratch"
    echo "remove_image=$remove_image"
    echo "core_source=$CORE_SOURCE"
} >"$state_file"
kept=1
url="http://localhost:$GATEWAY_PORT/api/v1/mcp"
if [[ -n ${MCP_E2E_REPORT_DIR:-} ]]; then
    stop_cmd="MCP_E2E_REPORT_DIR=$report $here/run.sh --down"
else
    stop_cmd="$here/run.sh --down"
fi
cat <<EOF

The MCP gateway stack is running (core pid $core_pid, gateway pid $gateway_pid, Compose project oncokb-mcp-gw).
Demo data is the OncoKB v7.1 demo dump: only BRAF, ROS1 and TP53 are curated.

  Gateway MCP URL:  $url
  API token:        $api_token   (test-only fixture user mcp-e2e-api, ROLE_API)

Add it to Claude Code:
  claude mcp add --transport http oncokb-local $url --header "Authorization: Bearer $api_token"

Or open MCP Inspector (npx @modelcontextprotocol/inspector), choose Streamable HTTP, enter the URL,
and add the header "Authorization: Bearer $api_token".

Logs: $report (core.log, gateway-kept.log)

Stop everything later with:
  $stop_cmd
EOF
