package org.mskcc.cbio.oncokb.config.application;

import org.apache.commons.lang3.StringUtils;
import org.mskcc.cbio.oncokb.domain.enumeration.ProjectProfile;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.mskcc.oncokb.meta.model.application.RedisProperties;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

/**
 * Properties specific to Oncokb.
 * <p>
 * Properties are configured in the {@code application.yml} file.
 * See {@link io.github.jhipster.config.JHipsterProperties} for a good example.
 */
@ConfigurationProperties(prefix = "application", ignoreUnknownFields = false)
public class ApplicationProperties {
    private String name;
    private String baseUrl = "";
    private String apiProxyUrl;
    private int mcpMaxRequestBytes = 1024 * 1024;
    private int mcpReadTimeoutMs = 30000;
    private String mcpGatewaySecret;
    private String s3Bucket = "oncokb-v2";
    private SlackProperties slack;
    private ProjectProfile profile;
    private Boolean sitemapEnabled;
    private RedisProperties redis;
    // JDBC-backed HTTP session config; see HttpSessionConfiguration.
    private SessionProperties session = new SessionProperties();
    private String academicEmailClarifyDomain;
    private String googleWebmasterVerification;
    private EmailAddresses emailAddresses = new EmailAddresses();
    private String tokenUsageCheck;
    private String tokenUsageCheckWhitelist;
    private int publicWebsiteApiThreshold;
    private FrontendProperties frontend;
    private SamlAwsProperties samlAws;
    private String githubToken;
    private int githubSearchSleepMs = 10000;
    private Boolean dbReadOnly;
    private RecaptchaProperties recaptcha;
    private RateLimitProperties rateLimit = new RateLimitProperties();
    private TokenStatsProperties tokenStats = new TokenStatsProperties();
    private KeycloakProperties keycloak = new KeycloakProperties();
    private String oncokbDataBranch = "master";
    private String oncokbDataToken = "";
    private UsageLiquibaseProperties usageLiquibase = new UsageLiquibaseProperties();
    private SendGridProperties sendgrid = new SendGridProperties();

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getBaseUrl() {
        return baseUrl;
    }

    public void setBaseUrl(String baseUrl) {
        this.baseUrl = baseUrl;
    }

    public int getMcpMaxRequestBytes() {
        return mcpMaxRequestBytes;
    }

    public void setMcpMaxRequestBytes(int mcpMaxRequestBytes) {
        if (mcpMaxRequestBytes < 1 || mcpMaxRequestBytes == Integer.MAX_VALUE) {
            throw new IllegalArgumentException("MCP request size limit must be positive and below Integer.MAX_VALUE");
        }
        this.mcpMaxRequestBytes = mcpMaxRequestBytes;
    }

    public int getMcpReadTimeoutMs() {
        return mcpReadTimeoutMs;
    }

    public void setMcpReadTimeoutMs(int mcpReadTimeoutMs) {
        if (mcpReadTimeoutMs <= 0) {
            throw new IllegalArgumentException("MCP read timeout must be positive");
        }
        this.mcpReadTimeoutMs = mcpReadTimeoutMs;
    }

    public String getMcpGatewaySecret() {
        return mcpGatewaySecret;
    }

    public void setMcpGatewaySecret(String mcpGatewaySecret) {
        this.mcpGatewaySecret = mcpGatewaySecret;
    }

    public String getApiProxyUrl() {
        return apiProxyUrl;
    }

    public void setApiProxyUrl(String apiProxyUrl) {
        this.apiProxyUrl = apiProxyUrl;
    }

    public String getS3Bucket() {
        return s3Bucket;
    }

    public void setS3Bucket(String s3Bucket) {
        this.s3Bucket = s3Bucket;
    }

    public SlackProperties getSlack() { return slack; }

    public void setSlack( SlackProperties slack ) { this.slack = slack; }

    public String getAcademicEmailClarifyDomain() {
        return academicEmailClarifyDomain;
    }

    public void setAcademicEmailClarifyDomain(String academicEmailClarifyDomain) {
        this.academicEmailClarifyDomain = academicEmailClarifyDomain;
    }

    public ProjectProfile getProfile() {
        return profile;
    }

    public void setProfile(ProjectProfile profile) {
        this.profile = profile;
    }

    public Boolean getSitemapEnabled() {
        return sitemapEnabled;
    }

    public void setSitemapEnabled(Boolean sitemapEnabled) {
        this.sitemapEnabled = sitemapEnabled;
    }

    public RedisProperties getRedis() {
        return redis;
    }

    public void setRedis(RedisProperties redis) {
        this.redis = redis;
    }

    public SessionProperties getSession() {
        return session;
    }

    public void setSession(SessionProperties session) {
        this.session = session;
    }

    public String getGoogleWebmasterVerification() {
        return googleWebmasterVerification;
    }

    public void setGoogleWebmasterVerification(String googleWebmasterVerification) {
        this.googleWebmasterVerification = googleWebmasterVerification;
    }

    public EmailAddresses getEmailAddresses() {
        return emailAddresses;
    }

    public void setEmailAddresses(EmailAddresses emailAddresses) {
        this.emailAddresses = emailAddresses;
    }

    public String getTokenUsageCheck() {
        return tokenUsageCheck;
    }

    public void setTokenUsageCheck(String tokenUsageCheck) {
        this.tokenUsageCheck = tokenUsageCheck;
    }

    public String getTokenUsageCheckWhitelist() {
        return tokenUsageCheckWhitelist;
    }

    public void setTokenUsageCheckWhitelist(String tokenUsageCheckWhitelist) {
        this.tokenUsageCheckWhitelist = tokenUsageCheckWhitelist;
    }

    public int getPublicWebsiteApiThreshold() {
        return publicWebsiteApiThreshold;
    }

    public void setPublicWebsiteApiThreshold(int publicWebsiteApiThreshold) {
        this.publicWebsiteApiThreshold = publicWebsiteApiThreshold;
    }

    public FrontendProperties getFrontend() {
        return frontend;
    }

    public void setFrontend(FrontendProperties frontend) {
        this.frontend = frontend;
    }

    public List<String> getAcademicEmailClarifyDomains() {
        return getList(this.getAcademicEmailClarifyDomain());
    }

    private List<String> getList(String listStr) {
        if (StringUtils.isEmpty(listStr)) {
            return new ArrayList<>();
        }
        return Arrays.stream(listStr.split(",")).map(element -> element.trim()).filter(element -> !StringUtils.isEmpty(element)).collect(Collectors.toList());
    }

    public SamlAwsProperties getSamlAws() {
        return this.samlAws;
    }

    public void setSamlAws(SamlAwsProperties samlAws) {
        this.samlAws = samlAws;
    }

    public String getGithubToken() {
        return githubToken;
    }

    public void setGithubToken(String githubToken) {
        this.githubToken = githubToken;
    }

    public int getGithubSearchSleepMs() {
        return githubSearchSleepMs;
    }

    public void setGithubSearchSleepMs(int githubSearchSleepMs) {
        this.githubSearchSleepMs = githubSearchSleepMs;
    }

    public Boolean getDbReadOnly() {
        return this.dbReadOnly;
    }

    public void setDbReadOnly(Boolean dbReadOnly) {
        this.dbReadOnly = dbReadOnly;
    }

    public RecaptchaProperties getRecaptcha() {
        return recaptcha;
    }

    public void setRecaptcha(RecaptchaProperties recaptcha) {
        this.recaptcha = recaptcha;
    }

    public RateLimitProperties getRateLimit() {
        return rateLimit;
    }

    public void setRateLimit(RateLimitProperties rateLimit) {
        this.rateLimit = rateLimit;
    }

    public TokenStatsProperties getTokenStats() {
        return tokenStats;
    }

    public void setTokenStats(TokenStatsProperties tokenStats) {
        this.tokenStats = tokenStats;
    }

    public KeycloakProperties getKeycloak() {
        return keycloak;
    }

    public void setKeycloak(KeycloakProperties keycloak) {
        this.keycloak = keycloak;
    }

    public String getOncokbDataBranch() {
        return oncokbDataBranch;
    }

    public void setOncokbDataBranch(String oncokbDataBranch) {
        this.oncokbDataBranch = oncokbDataBranch;
    }

    public String getOncokbDataToken() {
        return oncokbDataToken;
    }

    public void setOncokbDataToken(String oncokbDataToken) {
        this.oncokbDataToken = oncokbDataToken;
    }

    public UsageLiquibaseProperties getUsageLiquibase() {
        return usageLiquibase;
    }

    public void setUsageLiquibase(UsageLiquibaseProperties usageLiquibase) {
        this.usageLiquibase = usageLiquibase;
    }

    public SendGridProperties getSendgrid() {
        return sendgrid;
    }

    public void setSendgrid(SendGridProperties sendgrid) {
        this.sendgrid = sendgrid;
    }
}
