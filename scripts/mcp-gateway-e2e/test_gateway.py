import asyncio
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

import httpx
import pymysql
import pytest
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

PATH = "/api/v1/mcp"
VERSION = "2025-11-25"
TOOL = "annotate_mutations_byProteinChange"
RESOURCE = f"POST {PATH}#{TOOL}"
API = "deadbeef-0000-4000-8000-000000009101"
SERVICE = "deadbeef-0000-4000-8000-000000009102"
# Barrier calls use their own user so their write cannot stand in for a case write.
BARRIER = "deadbeef-0000-4000-8000-000000009103"
USER = "e39b49d3-708e-46ef-bd9f-2b5d4ad4033a"
WEBSITE = "585ee112-1ecb-47a1-b29e-7eac70e1f442"
ARGS = {"hugoSymbol": "BRAF", "alteration": "V600E", "tumorType": "Melanoma"}
CALL = {"name": TOOL, "arguments": ARGS}
HEADERS = {
    "Accept": "application/json, text/event-stream",
    "MCP-Protocol-Version": VERSION,
}
GATEWAY = f"http://127.0.0.1:{os.getenv('GATEWAY_PORT', '49095')}{PATH}"
CORE = f"http://127.0.0.1:{os.getenv('CORE_PORT', '48080')}"
REQUEST_LIMIT = 1048576
REQUEST_ID = "gateway-e2e"
BARRIER_USER = 9103
# Matches the positive-write window. A missing barrier write fails after it.
USAGE_TIMEOUT = 10
GATEWAY_TOKEN = "X-OncoKB-Gateway-Token"
# Random per run; run.sh gives the same value to core and the gateway.
SECRET = os.environ["MCP_GATEWAY_SECRET"]
FORGED = "forged-" + "0" * 40
# The gateway's MCP read timeout; run.sh passes the same value to the gateway.
READ_TIMEOUT = int(os.getenv("MCP_E2E_MCP_READ_TIMEOUT_MS", "5000")) / 1000


@pytest.fixture(scope="session", autouse=True)
def upstream():
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            requests.append(self.path)
            body = self.rfile.read(int(self.headers["Content-Length"]))
            mode = urlsplit(self.path).query
            if mode == "fault=disconnect":
                self.close_connection = True
                return
            if mode == "fault=slow":
                # Twice the configured gateway read timeout.
                time.sleep(2 * READ_TIMEOUT)
                return
            if mode == "probe=headers":
                echoed = {
                    key: self.headers.get(key)
                    for key in (
                        *HEADERS,
                        "Content-Type",
                        "Mcp-Session-Id",
                        "Authorization",
                    )
                }
                # Every value, so a forwarded client copy beside the gateway's shows up.
                echoed[GATEWAY_TOKEN] = self.headers.get_all(GATEWAY_TOKEN)
                reply = json.dumps(echoed).encode()
                self.send_response(202)
                self.send_header("Content-Type", "application/json")
                self.send_header("Mcp-Session-Id", "fake-session")
                self.send_header("MCP-Protocol-Version", VERSION)
                self.end_headers()
                self.wfile.write(reply)
                return
            # A list keeps repeated headers, so core sees exactly what the gateway sent.
            forwarded = {
                h.lower()
                for h in (*HEADERS, "Content-Type", "Mcp-Session-Id", GATEWAY_TOKEN)
            }
            request_headers = [
                (k, v) for k, v in self.headers.items() if k.lower() in forwarded
            ]
            response = httpx.post(
                CORE + self.path, content=body, headers=request_headers, timeout=30
            )
            self.send_response(response.status_code)
            for name in ("Content-Type", "Mcp-Session-Id", "MCP-Protocol-Version"):
                if name in response.headers:
                    self.send_header(name, response.headers[name])
            self.end_headers()
            self.wfile.write(response.content)

        def log_message(self, *_args):
            pass

    with ThreadingHTTPServer(
        ("127.0.0.1", int(os.getenv("UPSTREAM_PORT", "48081"))), Handler
    ) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield requests
        finally:
            server.shutdown()
            thread.join()


def usage():
    with (
        pymysql.connect(
            host="127.0.0.1",
            port=int(os.getenv("GATEWAY_DB_PORT", "43307")),
            user="root",
            password="root",
            connect_timeout=5,
            read_timeout=5,
        ) as db,
        db.cursor() as cursor,
    ):
        cursor.execute("""SELECT t.user_id, s.resource, SUM(s.usage_count)
                          FROM oncokb_public.token_stats s
                          JOIN oncokb_public.token t ON t.id = s.token_id
                          WHERE t.user_id IN (4, 5, 9101, 9102, 9103)
                          GROUP BY t.user_id, s.resource""")
        return {(user_id, resource): int(count) for user_id, resource, count in cursor}


def delta(before):
    after = usage()
    return {
        key: after.get(key, 0) - before.get(key, 0)
        for key in after.keys() | before.keys()
        if after.get(key, 0) != before.get(key, 0)
    }


def assert_usage(before, expected=None):
    """Assert the usage delta since `before` equals `expected` after a barrier.

    The gateway queues usage writes on the request thread before it responds,
    and the launcher runs the writer pool with one thread, so writes commit in
    request order. A successful barrier call made after the case, by a user no
    case uses, therefore commits after any write the case queued. Once the
    barrier write is visible, the delta must be the expected writes plus the
    barrier and nothing else.
    """
    assert (
        rpc_body(rpc("tools/call", CALL, token=BARRIER))["result"]["isError"] is False
    )
    barrier = (BARRIER_USER, RESOURCE)
    deadline = time.monotonic() + USAGE_TIMEOUT
    observed = delta(before)
    while barrier not in observed and time.monotonic() < deadline:
        time.sleep(0.1)
        observed = delta(before)
    assert observed == {**(expected or {}), barrier: 1}


def assert_no_usage(before):
    assert_usage(before)


def assert_one_use(before, user_id):
    assert_usage(before, {(user_id, RESOURCE): 1})


def rpc(
    method, params=None, *, token=API, request_id=REQUEST_ID, query="", headers=None
):
    body = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        body["params"] = params
    if request_id is not None:
        body["id"] = request_id
    request_headers = {**HEADERS, **(headers or {})}
    if token:
        request_headers["Authorization"] = f"Bearer {token}"
    return httpx.post(
        GATEWAY + query,
        headers=request_headers,
        json=body,
        timeout=max(30, 3 * READ_TIMEOUT),
    )


def rpc_body(response, status=200):
    assert response.status_code == status
    assert response.headers["Content-Type"].split(";")[0] == "application/json"
    body = response.json()
    assert body["jsonrpc"] == "2.0"
    assert body["id"] == REQUEST_ID
    return body


@pytest.mark.parametrize(
    ("token", "status"),
    [(None, 401), (USER, 403), (WEBSITE, 403)],
    ids=["no-credentials", "user-only", "website"],
)
def test_auth_denied(token, status):
    before = usage()
    assert rpc("tools/call", CALL, token=token).status_code == status
    assert_no_usage(before)


def test_service_account_denied(upstream):
    before = usage()
    forwarded = len(upstream)
    assert rpc("tools/call", CALL, token=SERVICE).status_code == 403
    assert len(upstream) == forwarded
    assert_no_usage(before)
    assert len(upstream) == forwarded + 1  # Only the API-user usage barrier.


def test_sdk_handshake_discovery_annotation():
    async def exercise():
        before = usage()
        async with (
            httpx.AsyncClient(
                headers={"Authorization": f"Bearer {API}"}, timeout=30
            ) as http,
            streamable_http_client(GATEWAY, http_client=http) as (
                read,
                write,
                _,
            ),
            ClientSession(read, write) as session,
        ):
            assert (await session.initialize()).protocolVersion == VERSION
            assert TOOL in {tool.name for tool in (await session.list_tools()).tools}
            # The barrier in assert_one_use also covers initialize and tools/list.
            result = await session.call_tool(TOOL, ARGS)
            assert not result.isError
            data = result.structuredContent
            assert data["geneExist"] and data["variantExist"]
            assert data["query"]["alteration"] == "V600E"
            assert_one_use(before, 9101)

    asyncio.run(exercise())


def test_uncurated_success_is_counted():
    before = usage()
    body = rpc_body(
        rpc("tools/call", {"name": TOOL, "arguments": {**ARGS, "alteration": "V600W"}})
    )
    assert body["result"]["isError"] is False
    assert body["result"]["structuredContent"]["variantExist"] is False
    assert_one_use(before, 9101)


def test_resource_key_includes_http_method():
    before = usage()
    assert rpc_body(rpc("tools/call", CALL))["result"]["isError"] is False
    assert_one_use(before, 9101)


@pytest.mark.parametrize(
    ("method", "params", "code"),
    [
        ("tools/call", {"name": "unknown_tool", "arguments": {}}, -32602),
        ("tools/call", {"name": TOOL, "arguments": []}, -32602),
        ("unknown/method", {}, -32601),
    ],
    ids=["unknown-tool", "invalid-arguments-shape", "unknown-method"],
)
def test_json_rpc_errors_are_free(method, params, code):
    before = usage()
    assert rpc_body(rpc(method, params))["error"]["code"] == code
    assert_no_usage(before)


def test_tool_error_is_free():
    before = usage()
    result = rpc_body(
        rpc(
            "tools/call",
            {"name": TOOL, "arguments": {**ARGS, "unexpectedArgument": 42}},
        )
    )["result"]
    assert result["isError"] is True
    assert_no_usage(before)


@pytest.mark.parametrize(
    ("method", "params"),
    [("notifications/initialized", None), ("tools/call", CALL)],
    ids=["initialized", "no-id-tool"],
)
def test_notifications_are_free(method, params):
    before = usage()
    response = rpc(method, params, request_id=None)
    assert response.status_code == 202
    assert response.content == b""
    assert_no_usage(before)


def test_headers_cross_gateway():
    before = usage()
    response = rpc(
        "tools/call", CALL, query="?probe=headers", headers={"Mcp-Session-Id": "probe"}
    )
    assert response.status_code == 202
    assert response.headers["Mcp-Session-Id"] == "fake-session"
    assert response.headers["MCP-Protocol-Version"] == VERSION
    assert response.headers["Content-Type"] == "application/json"
    assert response.json() == {
        **HEADERS,
        "Content-Type": "application/json",
        "Mcp-Session-Id": "probe",
        "Authorization": None,
        GATEWAY_TOKEN: [SECRET],
    }
    assert_no_usage(before)


def test_client_gateway_token_is_replaced():
    before = usage()
    response = rpc(
        "tools/call", CALL, query="?probe=headers", headers={GATEWAY_TOKEN: FORGED}
    )
    assert response.status_code == 202
    assert response.json()[GATEWAY_TOKEN] == [SECRET]
    assert_no_usage(before)


def test_client_gateway_token_cannot_override_secret():
    before = usage()
    body = rpc_body(rpc("tools/call", CALL, headers={GATEWAY_TOKEN: FORGED}))
    assert body["result"]["isError"] is False
    assert body["result"]["structuredContent"]["variantExist"] is True
    assert_one_use(before, 9101)


def core_rpc(headers):
    body = {"jsonrpc": "2.0", "id": REQUEST_ID, "method": "tools/call", "params": CALL}
    return httpx.post(
        CORE + PATH,
        headers=[*HEADERS.items(), ("Content-Type", "application/json"), *headers],
        content=json.dumps(body),
        timeout=30,
    )


@pytest.mark.parametrize(
    "headers",
    [
        [],
        [(GATEWAY_TOKEN, FORGED)],
        [(GATEWAY_TOKEN, "")],
        [(GATEWAY_TOKEN, SECRET), (GATEWAY_TOKEN, SECRET)],
        [(GATEWAY_TOKEN, f"{SECRET},{SECRET}")],
        [(GATEWAY_TOKEN, SECRET[:-1])],
    ],
    ids=["missing", "wrong", "empty", "repeated", "comma-joined", "prefix"],
)
def test_core_rejects_direct_calls_without_the_secret(upstream, headers):
    before = usage()
    forwarded = len(upstream)
    assert core_rpc(headers).status_code == 403
    assert len(upstream) == forwarded
    assert_no_usage(before)


def test_core_accepts_the_secret():
    # Control for the 403 cases: the same direct request with the secret succeeds.
    before = usage()
    response = core_rpc([(GATEWAY_TOKEN, SECRET)])
    assert response.status_code == 200
    assert response.json()["result"]["isError"] is False
    # Direct core calls bypass the gateway, so nothing is metered.
    assert_no_usage(before)


def test_oversized_request_is_free():
    before = usage()
    response = rpc(
        "tools/call", {**CALL, "arguments": {"padding": "x" * REQUEST_LIMIT}}
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == -32003
    assert_no_usage(before)


@pytest.mark.parametrize(
    ("fault", "status", "code"),
    [
        ("disconnect", 502, -32000),
        ("slow", 504, -32001),
    ],
)
def test_upstream_fault_is_free(fault, status, code):
    before = usage()
    assert (
        rpc_body(rpc("tools/call", CALL, query=f"?fault={fault}"), status)["error"][
            "code"
        ]
        == code
    )
    assert_no_usage(before)
