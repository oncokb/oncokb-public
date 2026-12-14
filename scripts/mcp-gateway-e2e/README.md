# MCP gateway benchmark (layer D)

The suite runs the Java 8 gateway with the dev profile and OncoKB core with MCP enabled against the v7.1 public demo dump. Docker Compose starts two MySQL instances under `oncokb-mcp-gw`. Java and the Python runner run on the host. The launcher serves the enterprise WAR through webapp-runner's bundled Tomcat with the NIO2 connector for Java 8 compatibility on macOS. All endpoints bind to loopback. The fixture uses disposable local tokens and needs no OncoKB credentials.

## Run locally

### Prerequisites

The launcher checks these before it builds anything and exits with a message naming what is missing.

- `CORE_SOURCE`: a git checkout of OncoKB core. The suite targets `0769c55d820214c0149c34b11c0faa38f01e416b`, the head of oncokb/oncokb#4288 (MCP safety, stacked on #4283). The launcher builds core from it and mounts its `api_test/mysql_dumps/oncokb_v7_1_demo.sql.gz` demo dump. It warns when the checkout's HEAD differs; set `CORE_REF` to silence that for another commit. Until the stack merges, the commit lives on the fork:

  ```sh
  git clone https://github.com/ForisKuang/oncokb.git ~/oncokb
  git -C ~/oncokb checkout 0769c55d820214c0149c34b11c0faa38f01e416b
  ```

- A Java 8 JDK: `java -version` must report `1.8` and `javac` must be on `PATH`. On macOS, `export JAVA_HOME=$(/usr/libexec/java_home -v 1.8)` works only when a Java 8 JDK is installed. If it reports none, install a Zulu or Temurin 8 JDK (the arm64 build on Apple Silicon), for example `brew install --cask zulu@8` or the `.tar.gz` from azul.com or adoptium.net, then point `JAVA_HOME` at its `Contents/Home` and put `$JAVA_HOME/bin` first on `PATH`.
- Maven for the core build: `mvn` on `PATH`, or `CORE_MAVEN` set to a Maven executable. It is not needed when `CORE_WAR` and `CORE_RUNNER_JAR` point at a prebuilt core. The gateway builds with its own `./mvnw`.
- Docker with Compose v2, running (Docker Desktop on macOS).
- `curl`, `lsof`, `openssl`, ripgrep (`rg`), and `uv`. `uv` is only needed when the suite runs.

Run these commands from the gateway checkout.

```sh
export JAVA_HOME=$(/usr/libexec/java_home -v 1.8) # macOS; or the Contents/Home of a Zulu/Temurin 8 JDK
export PATH="$JAVA_HOME/bin:$PATH"
CORE_SOURCE=~/oncokb scripts/mcp-gateway-e2e/run.sh
```

The launcher builds core from an archive of the checkout's HEAD into a temporary directory. Set `CORE_MAVEN` to override its Maven executable, `CORE_WAR` and `CORE_RUNNER_JAR` to reuse an enterprise build, or `GATEWAY_JAR` to reuse a dev build. The core checkout supplies the demo dump in either case.

The default ports are `CORE_DB_PORT=43306`, `GATEWAY_DB_PORT=43307`, `CORE_PORT=48080`, `UPSTREAM_PORT=48081`, and `GATEWAY_PORT=49095`. Run one instance of this benchmark per Docker daemon at a time. Before the port check, the launcher removes any containers and volumes a crashed run left under the project name. The fixture seed replaces its own rows, so it also succeeds on a reused database. The launcher exits before building if any of these ports already has a listener and names the port. Unless the stack is kept running, the launcher then stops its JVMs, deletes its Compose volumes, and removes the MySQL image if it pulled it.

Each run generates a fresh random 64-character gateway secret with `openssl rand -hex 32`. Core receives it as `mcp.gateway_secret` and the gateway as `APPLICATION_MCPGATEWAYSECRET`; it is never written to disk. The gateway runs with the production-like usage list `/api/v1/utils,/api/v1/annotate`, which leaves out MCP, and a rate-limit capacity of 1000 so fast runs never see 429. When it builds the gateway, the launcher uses only the jar that build wrote and fails if it cannot tell which one that is.

Set `MCP_E2E_DB_TIMEOUT` to override the 900-second deadline for both MySQL containers to pass their healthchecks; the launcher prints a progress line every 30 seconds while it waits. The healthchecks have a 15-minute `start_period`, so a slow first import is not marked unhealthy early. Set `MCP_E2E_STARTUP_TIMEOUT` to override the 900-second readiness deadline for each JVM. Before the suite, the launcher makes one direct MCP tool call to core so the first gateway call does not hit a cold JVM. The gateway's MCP read timeout is a test-only 5 seconds, which the slow-upstream case exceeds on purpose; on a host that is swapping, a slow core can also exceed it and fail a case with HTTP 504. Set `MCP_E2E_MCP_READ_TIMEOUT_MS` (for example `15000`) to raise it; the slow-upstream probe then waits twice as long. Reports and service logs go to `target/mcp-gateway-e2e` or `MCP_E2E_REPORT_DIR`. CI runs with a pinned public core ref and retains the reports for seven days.

### Slow database startup

Core's database imports the demo dump on first start. With enough memory this takes about a minute, but on a host that is swapping it can take 5 to 10 minutes; one 16 GB Mac with an 8 GB Docker VM took about 6 minutes for the gateway database and 8 for core's. If the databases miss `MCP_E2E_DB_TIMEOUT`, the launcher prints each container's health status and its last 20 log lines, then tears down. Slow initialization usually means Docker is short on memory: close other applications, raise Docker's memory limit, or raise `MCP_E2E_DB_TIMEOUT`.

## Keep the stack running

Set `MCP_E2E_KEEP=1` to leave core, the gateway, and both databases running after the suite passes, so an MCP client can use the gateway. Add `MCP_E2E_SKIP_TESTS=1` to start the stack without running the suite. If the suite fails, the launcher tears everything down as usual.

```sh
MCP_E2E_KEEP=1 CORE_SOURCE=~/oncokb scripts/mcp-gateway-e2e/run.sh
MCP_E2E_KEEP=1 MCP_E2E_SKIP_TESTS=1 CORE_SOURCE=~/oncokb scripts/mcp-gateway-e2e/run.sh
```

The suite's gateway proxies through a relay that exits with pytest, so the launcher then restarts the gateway against core directly. The kept gateway uses the dev profile's own rate limit and usage-writer pool and the default MCP read timeout. The raised rate-limit capacity of 1000, the single usage-writer thread behind the usage barrier, and the 5-second read timeout are test-only. The kept gateway still meters each MCP tool call under `POST /api/v1/mcp#<tool>`.

When the stack is up, the launcher prints the gateway MCP URL, `http://localhost:49095/api/v1/mcp` with the default ports, and the test-only API token of the fixture user `mcp-e2e-api` (`ROLE_API`) from `seed.sql`. Each run's gateway secret is never printed. To use the gateway from Claude Code:

```sh
claude mcp add --transport http oncokb-local http://localhost:49095/api/v1/mcp \
  --header "Authorization: Bearer deadbeef-0000-4000-8000-000000009101"
```

To use MCP Inspector, run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL, and add the header `Authorization: Bearer deadbeef-0000-4000-8000-000000009101`.

Core serves the v7.1 demo dump, which curates only BRAF, ROS1, and TP53. Other genes return valid but uncurated annotations.

Stop everything with the command the launcher prints:

```sh
scripts/mcp-gateway-e2e/run.sh --down # or MCP_E2E_DOWN=1 scripts/mcp-gateway-e2e/run.sh
```

It stops only the core and gateway JVMs this launcher started, using the process ids it recorded in `keep-running.state` in the report directory, and removes the `oncokb-mcp-gw` Compose containers and volumes, the temporary build directory, and the MySQL image if the launcher pulled it. Pass the same `MCP_E2E_REPORT_DIR` to `--down` if you set one. A new run refuses to start while a kept stack is still up.

## Coverage

The official MCP SDK initializes, discovers tools, and annotates BRAF V600E through the gateway using an API-user token. Service-account tokens receive HTTP 403 without reaching core or recording usage. Each MCP user must use their own OncoKB account and API token. Raw requests exercise denied credentials, notifications, validation errors, and the request limit. A local upstream relay forwards ordinary traffic to core, keeping repeated headers, and provides deterministic header, disconnect, and timeout probes.

The gateway authenticates itself to core with `X-OncoKB-Gateway-Token`. The header probe shows the gateway sends exactly one copy carrying the configured secret, and a client-supplied token is replaced rather than forwarded. A tool call that sends a forged token through the gateway still succeeds and is counted once. Direct calls to core's `/api/v1/mcp` get HTTP 403 when the token is missing, wrong, empty, repeated, comma-joined, or a prefix of the secret. The same direct call with the secret succeeds and records no usage. The gateway's HTTP 503 response when it has no secret needs a second gateway and is covered by `McpGatewayTest` instead.

The runner polls asynchronous `token_stats` writes and compares the totals by fixture user and resource for each case, including a protocol-successful uncurated annotation. MCP is not on the usage list, so the counts also prove MCP metering does not depend on it. The suite requires exactly one persisted unit under `POST /api/v1/mcp#<tool>` for each successful call and zero for the negative cases. The key follows the existing method-and-path format. Each case ends with a successful barrier call from a dedicated fixture user and waits up to 10 seconds for that user's write. The launcher runs the gateway's usage writer with one thread, so writes commit in request order and the barrier write lands after any write the case queued. The case passes only when the delta equals its expected writes plus the barrier.

The suite collects 26 cases from 15 test functions: 17 gateway cases from before the shared secret, plus 2 gateway token-replacement cases, 6 direct-core 403 cases, and 1 direct-core control.
