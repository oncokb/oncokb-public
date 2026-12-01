# MCP gateway benchmark (layer D)

The suite runs the Java 8 gateway with the dev profile and OncoKB core with MCP enabled against the v7.1 public demo dump. Docker Compose starts two MySQL instances under `oncokb-mcp-gw`. Java and the Python runner run on the host. The launcher serves the enterprise WAR through webapp-runner's bundled Tomcat with the NIO2 connector for Java 8 compatibility on macOS. All endpoints bind to loopback. The fixture uses disposable local tokens and needs no OncoKB credentials.

## Run locally

Install a Java 8 JDK, Maven, Docker Compose v2, ripgrep, lsof, and uv. Check out core at `3ea5d8fa61faa326a8d9485c83bebde3f343e1ff` (includes oncokb/oncokb#4283). Run these commands from the gateway checkout.

```sh
export JAVA_HOME=$(/usr/libexec/java_home -v 1.8) # macOS
export PATH="$JAVA_HOME/bin:$PATH"
CORE_SOURCE=/path/to/oncokb scripts/mcp-gateway-e2e/run.sh
```

The launcher builds core from an archive of the checkout's HEAD into a temporary directory. Set `CORE_MAVEN` to override its Maven executable, `CORE_WAR` and `CORE_RUNNER_JAR` to reuse an enterprise build, or `GATEWAY_JAR` to reuse a dev build. The core checkout supplies the demo dump in either case.

The default ports are `CORE_DB_PORT=43306`, `GATEWAY_DB_PORT=43307`, `CORE_PORT=48080`, `UPSTREAM_PORT=48081`, and `GATEWAY_PORT=49095`. Run one instance of this benchmark per Docker daemon at a time. Before the port check, the launcher removes any containers and volumes a crashed run left under the project name. The fixture seed replaces its own rows, so it also succeeds on a reused database. The launcher exits before building if any of these ports already has a listener and names the port. The launcher stops its JVMs, deletes its Compose volumes, and removes the MySQL image if it pulled it.

Set `MCP_E2E_STARTUP_TIMEOUT` to override the 900-second readiness deadline for each JVM. Reports and service logs go to `target/mcp-gateway-e2e` or `MCP_E2E_REPORT_DIR`. CI runs with a pinned public core ref and retains the reports for seven days.

## Coverage

The official MCP SDK initializes, discovers tools, and annotates BRAF V600E through the gateway using an API-user token. Service-account tokens receive HTTP 403 without reaching core or recording usage. Each MCP user must use their own OncoKB account and API token. Raw requests exercise denied credentials, notifications, validation errors, and the request limit. A local upstream relay forwards ordinary traffic to core and provides deterministic header, disconnect, and timeout probes.

The runner polls asynchronous `token_stats` writes and compares the totals by fixture user and resource for each case, including a protocol-successful uncurated annotation. The suite requires exactly one persisted unit under `POST /api/v1/mcp#<tool>` for each successful call and zero for the negative cases. The key follows the existing method-and-path format. Each case ends with a successful barrier call from a dedicated fixture user and waits up to 10 seconds for that user's write. The launcher runs the gateway's usage writer with one thread, so writes commit in request order and the barrier write lands after any write the case queued. The case passes only when the delta equals its expected writes plus the barrier.
