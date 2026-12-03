package org.mskcc.cbio.oncokb.web.rest;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.github.jhipster.config.JHipsterProperties;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mskcc.cbio.oncokb.config.RateLimitConfiguration;
import org.mskcc.cbio.oncokb.config.TokenSecurityConfiguration;
import org.mskcc.cbio.oncokb.config.application.ApplicationProperties;
import org.mskcc.cbio.oncokb.config.interceptor.RateLimitInterceptor;
import org.mskcc.cbio.oncokb.security.AuthoritiesConstants;
import org.mskcc.cbio.oncokb.security.DomainUserDetailsService;
import org.mskcc.cbio.oncokb.security.uuid.TokenProvider;
import org.mskcc.cbio.oncokb.service.ApiProxyService;
import org.mskcc.cbio.oncokb.service.MailService;
import org.mskcc.cbio.oncokb.service.RateLimitService;
import org.mskcc.cbio.oncokb.service.TokenStatsAsyncService;
import org.mskcc.cbio.oncokb.service.UserService;
import org.mskcc.cbio.oncokb.web.rest.errors.ExceptionTranslator;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.util.StreamUtils;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import javax.servlet.http.Cookie;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletRequestWrapper;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringJUnitConfig(McpGatewayTest.Config.class)
@WebAppConfiguration
@TestPropertySource(properties = "jhipster.clientApp.name=oncokbPublicApp")
class McpGatewayTest {
    private static final String PATH = "/api/v1/mcp";
    private static final String GATEWAY_TOKEN_HEADER = "X-OncoKB-Gateway-Token";
    private static final String TEST_GATEWAY_SECRET = "test-only-gateway-secret-0123456789";
    private static final int MAX_REQUEST_BYTES = 32768;
    private static final String JSON = "application/json;charset=UTF-8";
    private static final byte[] ERROR = "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32602,\"message\":\"Invalid params\"}}"
        .getBytes(StandardCharsets.UTF_8);
    private static final byte[] SUCCESS = "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"content\":[],\"isError\":false}}"
        .getBytes(StandardCharsets.UTF_8);
    private static final byte[] TOOL_ERROR = "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"content\":[],\"isError\":true}}"
        .getBytes(StandardCharsets.UTF_8);
    private static final BlockingQueue<CoreRequest> CORE_REQUESTS = new LinkedBlockingQueue<>();
    private static HttpServer core;

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private ApplicationProperties properties;

    @Autowired
    private ApiProxy apiProxy;

    @MockBean
    private TokenProvider tokenProvider;

    @MockBean
    private TokenStatsAsyncService tokenStats;

    @MockBean
    private DomainUserDetailsService domainUserDetailsService;

    @MockBean
    private MailService mailService;

    @MockBean
    private UserService userService;

    private MockMvc mvc;

    @BeforeEach
    void setup() {
        CORE_REQUESTS.clear();
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
            .addFilters((request, response, chain) -> {
                HttpServletRequest httpRequest = (HttpServletRequest) request;
                if ("chunked".equals(httpRequest.getHeader("Transfer-Encoding"))) {
                    // MockMvc ordinarily reports the array length even for simulated chunked requests.
                    chain.doFilter(new HttpServletRequestWrapper(httpRequest) {
                        @Override
                        public long getContentLengthLong() {
                            return -1;
                        }
                    }, response);
                } else {
                    chain.doFilter(request, response);
                }
            }).build();
    }

    @AfterAll
    static void stopCore() {
        if (core != null) {
            core.stop(0);
        }
    }

    @Test
    void rejectsAnonymous() throws Exception {
        mvc.perform(post(PATH)).andExpect(status().isUnauthorized());
        mvc.perform(get(PATH)).andExpect(status().isUnauthorized());
        mvc.perform(delete(PATH)).andExpect(status().isUnauthorized());
        mvc.perform(options(PATH)).andExpect(status().isUnauthorized());
        assertThat(CORE_REQUESTS).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {AuthoritiesConstants.PUBLIC_WEBSITE, AuthoritiesConstants.USER, AuthoritiesConstants.ADMIN})
    void rejectsOtherBearerTokens(String role) throws Exception {
        mvc.perform(request(token(role), toolCall("1", "get_levels")).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isForbidden());
        assertThat(CORE_REQUESTS).isEmpty();
        verifyNoInteractions(tokenStats);
    }

    @Test
    void permitsApiUsersOnExactPath() throws Exception {
        UUID token = token(AuthoritiesConstants.API);
        mvc.perform(request(token, "")).andExpect(status().isAccepted());
        mvc.perform(post(PATH + "/other").header("Authorization", "Bearer " + token)).andExpect(status().isForbidden());
        assertThat(CORE_REQUESTS).hasSize(1);
    }

    @Test
    void rejectsServiceAccountForMcpButPermitsAnnotation() throws Exception {
        UUID token = token(AuthoritiesConstants.ROLE_SERVICE_ACCOUNT);
        mvc.perform(request(token, toolCall("1", "get_levels")).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isForbidden());
        assertThat(CORE_REQUESTS).isEmpty();
        verifyNoInteractions(tokenStats);

        mvc.perform(get("/api/v1/annotate/mutations/byProteinChange")
                .header("Authorization", "Bearer " + token).queryParam("status", "200"))
            .andExpect(status().isOk());
        assertThat(CORE_REQUESTS).hasSize(1);
    }

    @Test
    void rejectsServiceAccountWithApiAuthority() throws Exception {
        UUID token = token(AuthoritiesConstants.ROLE_SERVICE_ACCOUNT, AuthoritiesConstants.API);
        mvc.perform(request(token, toolCall("1", "get_levels")).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isForbidden());
        assertThat(CORE_REQUESTS).isEmpty();
        verifyNoInteractions(tokenStats);
    }

    @Test
    void rejectsTrailingSlashAliasForAdmin() throws Exception {
        mvc.perform(post(PATH + "/").header("Authorization", "Bearer " + token(AuthoritiesConstants.ADMIN)))
            .andExpect(status().isNotFound());
        assertThat(CORE_REQUESTS).isEmpty();
    }

    @Test
    void rejectsUnsupportedMethodsWithoutCallingCore() throws Exception {
        String authorization = "Bearer " + token(AuthoritiesConstants.API);
        mvc.perform(get(PATH).header("Authorization", authorization))
            .andExpect(status().isMethodNotAllowed()).andExpect(header().string("Allow", "POST"));
        mvc.perform(delete(PATH).header("Authorization", authorization)).andExpect(status().isMethodNotAllowed());
        assertThat(CORE_REQUESTS).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(ints = {200, 400, 500})
    void preservesBodyProtocolHeadersAndUpstreamStatus(int upstreamStatus) throws Exception {
        UUID token = token(AuthoritiesConstants.API);
        byte[] body = (" { \"jsonrpc\":\"2.0\", \"method\":\"ping\", \"params\":{\"sample\":\"β\"} }\n")
            .getBytes(StandardCharsets.UTF_8);
        mvc.perform(post(PATH).queryParam("status", String.valueOf(upstreamStatus))
                .header("Authorization", "Bearer " + token).contentType(JSON)
                .header("Accept", "application/json, text/event-stream")
                .header("MCP-Protocol-Version", "2025-03-26")
                .header("Mcp-Session-Id", "session-1")
                .header("x-oncokb-gateway-token", "client-supplied-value").cookie(new Cookie("session", "private")).content(body))
            .andExpect(status().is(upstreamStatus)).andExpect(header().string("Content-Type", JSON))
            .andExpect(header().string("Mcp-Session-Id", "from-core"))
            .andExpect(header().string("MCP-Protocol-Version", "2025-06-18"))
            .andExpect(header().doesNotExist("Connection"))
            .andExpect(header().doesNotExist("Keep-Alive"))
            .andExpect(header().doesNotExist("X-Upstream-Hop"))
            .andExpect(header().doesNotExist("Set-Cookie"))
            .andExpect(content().bytes(ERROR));
        CoreRequest upstream = CORE_REQUESTS.poll(1, TimeUnit.SECONDS);
        assertThat(upstream.body).isEqualTo(body);
        assertThat(upstream.contentType).isEqualTo(JSON);
        assertThat(upstream.accept).isEqualTo("application/json, text/event-stream");
        assertThat(upstream.protocolVersion).isEqualTo("2025-03-26");
        assertThat(upstream.sessionId).isEqualTo("session-1");
        assertThat(upstream.authorization).isNull();
        assertThat(upstream.cookie).isNull();
        assertThat(upstream.gatewayTokens).containsExactly(TEST_GATEWAY_SECRET);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void rejectsMcpWithoutConfiguredGatewaySecret(boolean blank) throws Exception {
        String configuredSecret = properties.getMcpGatewaySecret();
        try {
            properties.setMcpGatewaySecret(blank ? "  " : null);
            mvc.perform(request(token(AuthoritiesConstants.API), toolCall("1", "get_levels"))
                    .header(GATEWAY_TOKEN_HEADER, "client-supplied-value")
                    .queryParam("status", "200").queryParam("reply", "success"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().contentType(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.jsonrpc").value("2.0"))
                .andExpect(jsonPath("$.id").value(1))
                .andExpect(jsonPath("$.error.code").value(-32004));
            assertThat(CORE_REQUESTS).isEmpty();
            verifyNoInteractions(tokenStats);
        } finally {
            properties.setMcpGatewaySecret(configuredSecret);
        }
    }

    @Test
    void dropsAllowListedHeadersNominatedByConnection() throws Exception {
        mvc.perform(request(token(AuthoritiesConstants.API), "{}").queryParam("status", "200")
                .header("Mcp-Session-Id", "hop-by-hop"))
            .andExpect(status().isOk())
            .andExpect(header().doesNotExist("Mcp-Session-Id"))
            .andExpect(header().string("MCP-Protocol-Version", "2025-06-18"));
    }

    @Test
    void returnsJsonRpcBadGatewayWithRequestIdWhenCorePortIsClosed() throws Exception {
        int port;
        try (ServerSocket socket = new ServerSocket()) {
            socket.bind(new InetSocketAddress("127.0.0.1", 0));
            port = socket.getLocalPort();
        }

        String coreUrl = properties.getApiProxyUrl();
        try {
            properties.setApiProxyUrl("http://127.0.0.1:" + port);
            mvc.perform(request(token(AuthoritiesConstants.API), toolCall("\"quoted\\\"id\"", "get_levels")))
                .andExpect(status().isBadGateway())
                .andExpect(content().contentType(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.jsonrpc").value("2.0"))
                .andExpect(jsonPath("$.id").value("quoted\"id"))
                .andExpect(jsonPath("$.error.code").value(-32000));
            verifyNoInteractions(tokenStats);
        } finally {
            properties.setApiProxyUrl(coreUrl);
        }
    }

    @Test
    void returnsJsonRpcGatewayTimeoutWithNullIdWhenCoreDelays() throws Exception {
        HttpServer delayedCore = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        CountDownLatch release = new CountDownLatch(1);
        delayedCore.createContext(PATH, exchange -> {
            try {
                release.await(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                exchange.close();
            }
        });
        delayedCore.start();

        String coreUrl = properties.getApiProxyUrl();
        try {
            properties.setApiProxyUrl("http://127.0.0.1:" + delayedCore.getAddress().getPort());
            mvc.perform(request(token(AuthoritiesConstants.API), toolCall("null", "get_levels")))
                .andExpect(status().isGatewayTimeout())
                .andExpect(content().contentType(MediaType.APPLICATION_JSON))
                .andExpect(content().json("{\"jsonrpc\":\"2.0\",\"id\":null,\"error\":{\"code\":-32001}}"));
            verifyNoInteractions(tokenStats);
        } finally {
            properties.setApiProxyUrl(coreUrl);
            release.countDown();
            delayedCore.stop(0);
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void rejectsOversizedBodiesWithOrWithoutContentLength(boolean chunked) throws Exception {
        byte[] body = new byte[MAX_REQUEST_BYTES + 1];
        MockHttpServletRequestBuilder requestBuilder = request(token(AuthoritiesConstants.API), "").content(body);
        if (chunked) {
            requestBuilder.header("Transfer-Encoding", "chunked");
        }
        mvc.perform(requestBuilder).andExpect(status().isPayloadTooLarge())
            .andExpect(content().contentType(MediaType.APPLICATION_JSON))
            .andExpect(jsonPath("$.error.code").value(-32003));
        assertThat(CORE_REQUESTS).isEmpty();
        verifyNoInteractions(tokenStats);
    }

    @Test
    void forwardsChunkedBodyAtSizeLimit() throws Exception {
        byte[] body = new byte[MAX_REQUEST_BYTES];
        mvc.perform(request(token(AuthoritiesConstants.API), "").header("Transfer-Encoding", "chunked").content(body))
            .andExpect(status().isAccepted());
        assertThat(CORE_REQUESTS.poll(1, TimeUnit.SECONDS).body).isEqualTo(body);
    }

    @Test
    void preservesEmptyAcceptedResponse() throws Exception {
        mvc.perform(request(token(AuthoritiesConstants.API), "{}")).andExpect(status().isAccepted())
            .andExpect(content().bytes(new byte[0])).andExpect(header().doesNotExist("Content-Type"));
        assertThat(CORE_REQUESTS.poll(1, TimeUnit.SECONDS).sessionId).isNull();
    }

    @Test
    void rateLimitsEachUserIndependently() throws Exception {
        UUID token = token(AuthoritiesConstants.API);
        mvc.perform(request(token, "")).andExpect(status().isAccepted())
            .andExpect(header().string("x-ratelimit-remaining", "1"));
        mvc.perform(request(token, "")).andExpect(status().isAccepted());
        mvc.perform(request(token, toolCall("1", "get_levels")).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isTooManyRequests()).andExpect(header().exists("x-ratelimit-reset"));
        verifyNoInteractions(tokenStats);
        mvc.perform(request(token(AuthoritiesConstants.API), "")).andExpect(status().isAccepted());
        assertThat(CORE_REQUESTS).hasSize(3);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/v1/utils,/api/v1/annotate", "", "/api/v1/utils,/api/v1/annotate," + PATH})
    void recordsOneUnitPerToolRegardlessOfRestUsagePrefixes(String usagePrefixes) throws Exception {
        String originalUsagePrefixes = properties.getTokenUsageCheck();
        try {
            properties.setTokenUsageCheck(usagePrefixes);
            ReflectionTestUtils.invokeMethod(apiProxy, "initTokenUsageCheckWhitelist");
            UUID token = token(AuthoritiesConstants.API);
            for (String tool : new String[] {"annotate_mutation", "get_levels"}) {
                mvc.perform(request(token, toolCall("1", tool)).queryParam("status", "200").queryParam("reply", "success"))
                    .andExpect(status().isOk()).andExpect(content().bytes(SUCCESS));
                verify(tokenStats).saveTokenStats(eq(token), eq("127.0.0.1"), eq("POST " + PATH + "#" + tool), eq(1), any());
            }
            verifyNoMoreInteractions(tokenStats);
        } finally {
            properties.setTokenUsageCheck(originalUsagePrefixes);
            ReflectionTestUtils.invokeMethod(apiProxy, "initTokenUsageCheckWhitelist");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.25", "null", "\"call-id\"", "false", "{\"client\":1}"})
    void countsToolsCallWithAnyPresentId(String id) throws Exception {
        UUID token = token(AuthoritiesConstants.API);
        mvc.perform(request(token, toolCall(id, "get_levels")).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isOk());
        verify(tokenStats).saveTokenStats(eq(token), eq("127.0.0.1"), eq("POST " + PATH + "#get_levels"), eq(1), any());
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 500})
    void skipsUsageOnHttpErrorsEvenWithSuccessfulRpcBody(int upstreamStatus) throws Exception {
        mvc.perform(request(token(AuthoritiesConstants.API), toolCall("1", "get_levels"))
                .queryParam("status", String.valueOf(upstreamStatus)).queryParam("reply", "success"))
            .andExpect(status().is(upstreamStatus)).andExpect(content().bytes(SUCCESS));
        verifyNoInteractions(tokenStats);
    }

    @ParameterizedTest
    @ValueSource(strings = {"rpc-error", "tool-error", "malformed"})
    void skipsUsageOnUnsuccessfulRpcRepliesWithHttp200(String reply) throws Exception {
        mvc.perform(request(token(AuthoritiesConstants.API), toolCall("1", "get_levels"))
                .queryParam("status", "200").queryParam("reply", reply))
            .andExpect(status().isOk()).andExpect(content().bytes(coreReply(reply)));
        verifyNoInteractions(tokenStats);
    }

    @Test
    void skipsUsageOnEmptyAcceptedToolReply() throws Exception {
        mvc.perform(request(token(AuthoritiesConstants.API), toolCall("1", "get_levels")))
            .andExpect(status().isAccepted()).andExpect(content().bytes(new byte[0]));
        verifyNoInteractions(tokenStats);
    }

    @Test
    void checksStoredResourceLengthIncludingContextPath() throws Exception {
        UUID token = token(AuthoritiesConstants.API);
        String pathWithContext = "/ctx" + PATH;
        String prefix = "POST " + pathWithContext + "#";
        String tool = String.join("", Collections.nCopies(255 - prefix.length(), "a"));
        for (String name : new String[] {tool, tool + "a"}) {
            mvc.perform(post(pathWithContext).contextPath("/ctx").header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON).content(toolCall("1", name))
                    .queryParam("status", "200").queryParam("reply", "success"))
                .andExpect(status().isOk());
        }
        verify(tokenStats).saveTokenStats(eq(token), eq("127.0.0.1"), eq(prefix + tool), eq(1), any());
        verifyNoMoreInteractions(tokenStats);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\"}",
        "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}",
        "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}",
        "{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}",
        "{\"jsonrpc\":\"2.0\",\"method\":\"tools/call\",\"params\":{\"name\":\"a\"}}",
        "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":123}}",
        "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"a\"}} {}",
        "[{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"a\"}}]",
        "{malformed", " ", "", "null"
    })
    void excludesNonToolMessagesAndForwardsMalformedBodies(String body) throws Exception {
        mvc.perform(request(token(AuthoritiesConstants.API), body).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isOk());
        verifyNoInteractions(tokenStats);
        assertThat(CORE_REQUESTS.poll(1, TimeUnit.SECONDS).body).isEqualTo(body.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void forwardsDeeplyNestedMalformedBodyWithoutRecordingUsage() throws Exception {
        String nested = String.join("", Collections.nCopies(20000, "["));
        String body = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"a\",\"arguments\":" + nested;
        mvc.perform(request(token(AuthoritiesConstants.API), body).queryParam("status", "200").queryParam("reply", "success"))
            .andExpect(status().isOk());
        verifyNoInteractions(tokenStats);
        assertThat(CORE_REQUESTS.poll(1, TimeUnit.SECONDS).body).isEqualTo(body.getBytes(StandardCharsets.UTF_8));
    }

    private String toolCall(String id, String tool) {
        return "{\"jsonrpc\":\"2.0\",\"id\":" + id + ",\"method\":\"tools/call\",\"params\":{\"name\":\"" + tool + "\"}}";
    }

    private static byte[] coreReply(String reply) {
        switch (reply) {
            case "success":
                return SUCCESS;
            case "tool-error":
                return TOOL_ERROR;
            case "malformed":
                return "{malformed".getBytes(StandardCharsets.UTF_8);
            default:
                return ERROR;
        }
    }

    private UUID token(String... roles) {
        UUID token = UUID.randomUUID();
        when(tokenProvider.validateToken(token)).thenReturn(true);
        when(tokenProvider.getAuthentication(token)).thenReturn(new UsernamePasswordAuthenticationToken(
            token.toString(), token, Arrays.stream(roles).map(SimpleGrantedAuthority::new).collect(Collectors.toList())));
        return token;
    }

    private MockHttpServletRequestBuilder request(UUID token, String body) {
        return post(PATH).header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private static class CoreRequest {
        private final byte[] body;
        private final String contentType;
        private final String accept;
        private final String protocolVersion;
        private final String sessionId;
        private final String authorization;
        private final String cookie;
        private final List<String> gatewayTokens;

        CoreRequest(HttpExchange exchange) throws IOException {
            body = StreamUtils.copyToByteArray(exchange.getRequestBody());
            contentType = exchange.getRequestHeaders().getFirst("Content-Type");
            accept = exchange.getRequestHeaders().getFirst("Accept");
            protocolVersion = exchange.getRequestHeaders().getFirst("MCP-Protocol-Version");
            sessionId = exchange.getRequestHeaders().getFirst("Mcp-Session-Id");
            authorization = exchange.getRequestHeaders().getFirst("Authorization");
            cookie = exchange.getRequestHeaders().getFirst("Cookie");
            gatewayTokens = exchange.getRequestHeaders().get(GATEWAY_TOKEN_HEADER);
        }
    }

    @Configuration
    @EnableWebMvc
    @Import({TokenSecurityConfiguration.class, RateLimitConfiguration.class, RateLimitInterceptor.class,
        ApiProxy.class, ApiProxyService.class, ExceptionTranslator.class})
    static class Config {
        @Bean
        ApplicationProperties applicationProperties() throws IOException {
            core = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            core.createContext("/", exchange -> {
                try {
                    CORE_REQUESTS.add(new CoreRequest(exchange));
                    String query = exchange.getRequestURI().getQuery();
                    if (query == null) {
                        exchange.sendResponseHeaders(202, -1);
                    } else {
                        exchange.getResponseHeaders().set("Content-Type", JSON);
                        exchange.getResponseHeaders().set("Mcp-Session-Id", "from-core");
                        exchange.getResponseHeaders().set("MCP-Protocol-Version", "2025-06-18");
                        exchange.getResponseHeaders().set("Keep-Alive", "timeout=5");
                        String connection = "hop-by-hop".equals(exchange.getRequestHeaders().getFirst("Mcp-Session-Id"))
                            ? "mcp-session-id, X-Upstream-Hop" : "X-Upstream-Hop";
                        exchange.getResponseHeaders().set("Connection", connection);
                        exchange.getResponseHeaders().set("X-Upstream-Hop", "private");
                        exchange.getResponseHeaders().set("Set-Cookie", "private=1");
                        String[] params = query.split("&");
                        byte[] reply = coreReply(params.length > 1 ? params[1].substring("reply=".length()) : "rpc-error");
                        exchange.sendResponseHeaders(Integer.parseInt(params[0].substring("status=".length())), reply.length);
                        exchange.getResponseBody().write(reply);
                    }
                } finally {
                    exchange.close();
                }
            });
            core.start();

            ApplicationProperties properties = new ApplicationProperties();
            properties.setApiProxyUrl("http://127.0.0.1:" + core.getAddress().getPort());
            properties.setTokenUsageCheck(PATH);
            properties.setMcpMaxRequestBytes(MAX_REQUEST_BYTES);
            properties.setMcpReadTimeoutMs(600);
            properties.setMcpGatewaySecret(TEST_GATEWAY_SECRET);
            properties.setDbReadOnly(false);
            properties.getRateLimit().setCapacity(2);
            properties.getRateLimit().setRefillPeriod(Duration.ofHours(1));
            return properties;
        }

        @Bean
        RateLimitService rateLimitService(ApplicationProperties properties) {
            return new RateLimitService(Optional.empty(), null, new JHipsterProperties(), properties);
        }

        @Bean
        CorsFilter corsFilter() {
            return new CorsFilter(new UrlBasedCorsConfigurationSource());
        }
    }
}
