package org.mskcc.cbio.oncokb.service;

import io.github.jhipster.config.JHipsterProperties;
import org.apache.commons.lang3.StringUtils;
import org.mskcc.cbio.oncokb.config.application.ApplicationProperties;
import org.mskcc.cbio.oncokb.config.application.SendGridProperties;

import javax.mail.MessagingException;

import org.mskcc.cbio.oncokb.domain.enumeration.LicenseType;
import org.mskcc.cbio.oncokb.domain.Company;
import org.mskcc.cbio.oncokb.domain.User;
import org.mskcc.cbio.oncokb.domain.UserDetails;
import org.mskcc.cbio.oncokb.domain.UserMessagePair;
import org.mskcc.cbio.oncokb.domain.enumeration.AccountRequestStatus;
import org.mskcc.cbio.oncokb.domain.enumeration.TrialStatus;
import org.mskcc.cbio.oncokb.domain.enumeration.BulkEmailAudience;
import org.mskcc.cbio.oncokb.domain.enumeration.MailType;
import org.mskcc.cbio.oncokb.repository.UserDetailsRepository;
import org.mskcc.cbio.oncokb.repository.UserRepository;
import org.mskcc.cbio.oncokb.service.dto.TerminationEmailDTO;
import org.mskcc.cbio.oncokb.service.dto.sendgrid.SendGridMailRequest;
import org.mskcc.cbio.oncokb.service.dto.sendgrid.SendGridRecipient;
import org.mskcc.cbio.oncokb.service.dto.sendgrid.SendGridSendResult;
import org.mskcc.cbio.oncokb.service.dto.UserDTO;
import org.mskcc.cbio.oncokb.service.dto.UserMailsDTO;
import org.mskcc.cbio.oncokb.service.TokenService;
import org.mskcc.cbio.oncokb.security.SecurityUtils;
import org.mskcc.cbio.oncokb.web.rest.vm.ExposedToken;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSource;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.thymeleaf.context.Context;
import org.thymeleaf.spring5.SpringTemplateEngine;

import javax.mail.internet.MimeMessage;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

import static org.mskcc.cbio.oncokb.config.Constants.MAIL_LICENSE;
import static org.mskcc.cbio.oncokb.domain.enumeration.MailType.TRIAL_ACCOUNT_IS_ABOUT_TO_EXPIRE;
import static org.mskcc.cbio.oncokb.domain.enumeration.MailType.TOKEN_HAS_BEEN_EXPOSED;
import static org.mskcc.cbio.oncokb.domain.enumeration.MailType.SEARCHING_RESPONSE_STRUCTURE_HAS_CHANGED;
import static org.mskcc.cbio.oncokb.domain.enumeration.MailType.LIST_OF_UNAPPROVED_USERS;

/**
 * Service for sending emails.
 * <p>
 * We use the {@link Async} annotation to send emails asynchronously.
 */
@Service
public class MailService {

    private final Logger log = LoggerFactory.getLogger(MailService.class);

    private static final String USER = "user";

    private static final String BASE_URL = "baseUrl";
    // private static final String ACTIVATION_GRACE_PERIOD_DAYS = "activationGracePeriodDays";
    private static final String HAS_GRACE_PERIOD = "hasGracePeriod";

    private static final String EXPIRE_IN_DAYS = "expiresInDays";
    private static final String EMAIL_TITLE = "emailTitle";
    private static final String BODY_BEFORE_LINK = "bodyBeforeLink";
    private static final String BODY_AFTER_LINK = "bodyAfterLink";
    private static final String BENCHMARKING_AGREEMENT_LINK = "benchmarkingAgreementLink";
    private static final String UNKNOWN_SLACK_SENDER = "Through slack, unknown sender";
    public static final String DEFAULT_BENCHMARKING_AGREEMENT_BODY_AFTER_LINK = "Sincerely,\nThe OncoKB Team";
    private final JHipsterProperties jHipsterProperties;

    private final ApplicationProperties applicationProperties;

    private final JavaMailSender javaMailSender;

    private final MessageSource messageSource;

    private final SpringTemplateEngine templateEngine;

    private final UserMailsService userMailsService;
    private final TokenService tokenService;
    private final UserRepository userRepository;
    private final UserDetailsRepository userDetailsRepository;
    private final SendGridService sendGridService;

    public MailService(JHipsterProperties jHipsterProperties, JavaMailSender javaMailSender,
                       MessageSource messageSource, SpringTemplateEngine templateEngine,
                       UserMailsService userMailsService, TokenService tokenService, UserRepository userRepository,
                       UserDetailsRepository userDetailsRepository,
                       ApplicationProperties applicationProperties,
                       SendGridService sendGridService
    ) {

        this.jHipsterProperties = jHipsterProperties;
        this.javaMailSender = javaMailSender;
        this.messageSource = messageSource;
        this.templateEngine = templateEngine;
        this.userMailsService = userMailsService;
        this.tokenService = tokenService;
        this.userRepository = userRepository;
        this.userDetailsRepository = userDetailsRepository;
        this.applicationProperties = applicationProperties;
        this.sendGridService = sendGridService;
    }

    private static class UnknownMailTypeException extends RuntimeException {
        private UnknownMailTypeException() {
            super("Cannot identify the MailType.");
        }
    }

    public void sendEmail(TerminationEmailDTO dto) throws MessagingException {
        log.debug("Send email to company ID '{}' with subject '{}' and content={}",
            dto.getCompanyId(),  dto.getSubject(), dto.getContent());

        MimeMessage mimeMessage = javaMailSender.createMimeMessage();
        MimeMessageHelper message = new MimeMessageHelper(mimeMessage, false, StandardCharsets.UTF_8.name());
        message.setFrom(dto.getFrom());
        message.setBcc(dto.getBcc().split(";"));
        message.setCc(dto.getCc().split(";"));
        message.setSubject(dto.getSubject());
        message.setText(dto.getContent(), false);
        javaMailSender.send(mimeMessage);
    }

    @Async
    public void sendEmail(String to, String from, String cc, String subject, String content, List<String> attachmentFilesNames, boolean isMultipart, boolean isHtml) throws MessagingException {
        log.debug("Send email[multipart '{}' and html '{}'] to '{}' with subject '{}' and content={}",
            isMultipart, isHtml, to, subject, content);

        // Prepare message using a Spring helper
        MimeMessage mimeMessage = javaMailSender.createMimeMessage();
        MimeMessageHelper message = new MimeMessageHelper(mimeMessage, isMultipart, StandardCharsets.UTF_8.name());
        message.setTo(to);
        if (StringUtils.isNotEmpty(cc)) {
            message.setCc(cc);
        }
        message.setFrom(from);
        if (StringUtils.isEmpty(subject)) {
            subject = "No subject specified";
        }
        message.setSubject(subject);
        message.setText(content, isHtml);
        mimeMessage.setHeader("Content-Transfer-Encoding", "base64");

        if (attachmentFilesNames != null) {
            attachmentFilesNames.forEach(filename -> {
                try {
                    message.addAttachment(filename, new File(getClass().getClassLoader().getResource("files/" + filename).getFile()));
                } catch (MessagingException e) {
                    log.error("Failed to attach file '{}' for email to '{}'", filename, to, e);
                }
            });
        }
        javaMailSender.send(mimeMessage);
    }

    @Async
    public void sendEmailToDevTeam(String subject, String content, List<String> attachmentFilesNames, boolean isMultipart, boolean isHtml) throws MessagingException {
        this.sendEmail(this.applicationProperties.getEmailAddresses().getTechDevAddress(), this.applicationProperties.getEmailAddresses().getTechDevAddress(), null, subject, content, attachmentFilesNames, isMultipart, isHtml);
    }

    public void sendFeedback(String from, String subject, String content) throws MessagingException {
        MimeMessage mimeMessage = javaMailSender.createMimeMessage();
        MimeMessageHelper message = new MimeMessageHelper(mimeMessage, false, StandardCharsets.UTF_8.name());
        message.setTo(applicationProperties.getEmailAddresses().getContactAddress());
        if (StringUtils.isNotEmpty(from)) {
            message.setReplyTo(from);
        }
        message.setFrom(applicationProperties.getEmailAddresses().getContactAddress());
        message.setSubject(subject);
        message.setText(content, false);
        javaMailSender.send(mimeMessage);
    }

    private void addUserMailsRecord(UserDTO userDTO, MailType mailType, String sentFrom, String sentBy) {
        UserMailsDTO userMailsDTO = new UserMailsDTO();
        userMailsDTO.setMailType(mailType);
        userMailsDTO.setSentDate(Instant.now());
        userMailsDTO.setSentFrom(sentFrom);
        userMailsDTO.setSentBy(sentBy);
        userMailsDTO.setUserId(userDTO.getId());
        userMailsService.save(userMailsDTO);

        if (isRejectionMailType(mailType)) {
            updateUserDetailsStatusToRejected(userDTO);
        }
    }

    private boolean isRejectionMailType(MailType mailType) {
        return MailType.REJECTION.equals(mailType)
            || MailType.REJECTION_US_SANCTION.equals(mailType)
            || MailType.REJECT_ALUMNI_ADDRESS.equals(mailType);
    }

    private void updateUserDetailsStatusToRejected(UserDTO userDTO) {
        if (userDTO == null || userDTO.getId() == null) {
            throw new IllegalArgumentException("Cannot update user details status to REJECTED: UserDTO or UserDTO's ID is null.");
        }

        Optional<User> userOptional = userRepository.findOneById(userDTO.getId());
        if (!userOptional.isPresent()) {
            throw new IllegalStateException(String.format("Cannot update user details status to REJECTED: user %s not found.", userDTO.getId()));
        }

        User user = userOptional.get();
        Optional<UserDetails> userDetailsOptional = userDetailsRepository.findOneByUser(user);
        if (userDetailsOptional.isPresent()) {
            UserDetails userDetails = userDetailsOptional.get();
            userDetails.setAccountRequestStatus(AccountRequestStatus.REJECTED);
            userDetailsRepository.save(userDetails);
            user.setActivated(false);
            userRepository.save(user);
            tokenService.deleteAllByUser(user);
        } else {
            log.warn("UserDetails missing for user {} during rejection. Creating with REJECTED status.", user.getLogin());
            UserDetails userDetails = new UserDetails();
            userDetails.setUser(user);
            userDetails.setAccountRequestStatus(AccountRequestStatus.REJECTED);
            userDetails.setTrialStatus(TrialStatus.REGULAR);
            userDetailsRepository.save(userDetails);
            user.setActivated(false);
            userRepository.save(user);
            tokenService.deleteAllByUser(user);
        }
    }

    @Async
    public void sendEmailFromTemplate(UserDTO user, MailType mailType) {
        sendEmailFromTemplate(user, mailType, null);
    }

    @Async
    public void sendEmailFromTemplate(UserDTO user, MailType mailType, Context additionalContext) {
        sendEmailFromTemplate(
            user, mailType, messageSource.getMessage(mailType.getTitleKey(), new Object[]{}, Locale.forLanguageTag(user.getLangKey())),
            jHipsterProperties.getMail().getFrom(), null, jHipsterProperties.getMail().getFrom(), additionalContext);
    }

    @Async
    public void sendEmailWithLicenseContext(UserDTO user, MailType mailType, String from, String cc, String by) {
        Context context = new Context();
        context.setVariable(MAIL_LICENSE, user.getLicenseType().getName());
        sendEmailFromTemplate(user, mailType,
            messageSource.getMessage(mailType.getTitleKey(), new Object[]{user.getLicenseType().getName()}, Locale.forLanguageTag(user.getLangKey())),
            from, cc, by, context);
    }

    /**
     * @param user     UserDTO
     * @param mailType MailType
     * @param days     Days to expire, must more than one day.
     */
    @Async
    public void sendEmailDeclareEmailOwnership(UserDTO user, MailType mailType, int days) {
        Context context = new Context();
        context.setVariable(EXPIRE_IN_DAYS, days);
        sendEmailFromTemplate(user, mailType,
            messageSource.getMessage(mailType.getTitleKey(), new Object[]{days}, Locale.forLanguageTag(user.getLangKey())),
            applicationProperties.getEmailAddresses().getRegistrationAddress(), null, null, context);
    }

    @Async
    public void sendEmailFromSlack(UserDTO user, String subject, String body, MailType mailType, String sendBy) {
        try {
            String defaultEmailSendFrom = applicationProperties.getEmailAddresses().getRegistrationAddress();
            log.info("defaultEmailSendFrom in sendEmailFromSlack is '{}'", defaultEmailSendFrom);
            String ccAddress = null;
            if (MailType.CLARIFY_HOSPITAL_USE.equals(mailType)
                || MailType.HOSPITAL_APPROVAL_HIGH_VOLUME.equals(mailType)
                || MailType.CLARIFY_COMMERCIAL_USE.equals(mailType)) {
                defaultEmailSendFrom = applicationProperties.getEmailAddresses().getLicenseAddress();
                ccAddress = defaultEmailSendFrom;
            }
            sendEmail(user.getEmail(), defaultEmailSendFrom, ccAddress, subject, body, null, false, false);
            addUserMailsRecord(user, mailType, defaultEmailSendFrom, StringUtils.isNotEmpty(sendBy) ? sendBy : UNKNOWN_SLACK_SENDER);
            log.info("Sent email to User '{}'", user.getEmail());
        } catch (MailException | MessagingException e) {
            log.error("Email could not be sent to user '{}'", user.getEmail(), e);
        }
    }

    /**
     * Default text shown above the agreement link, used as the initial Slack modal value and by the
     * admin "Send Email" page.
     */
    public static String getDefaultBenchmarkingAgreementBodyBeforeLink(UserDTO user) {
        return "Dear " + user.getFirstName() + " " + user.getLastName() + ",\n\n"
            + "Please review and sign the benchmarking agreement at the link below:";
    }

    /**
     * Sends the benchmarking agreement email composed in Slack. The admin-edited text is rendered
     * (escaped) by the template on either side of the agreement link, which the template owns.
     */
    @Async
    public void sendBenchmarkingAgreementEmail(UserDTO user, String subject, String bodyBeforeLink, String bodyAfterLink, String activationKey, String sendBy) {
        sendBenchmarkingAgreementEmail(user, subject, bodyBeforeLink, bodyAfterLink, activationKey,
            jHipsterProperties.getMail().getFrom(), null, StringUtils.isNotEmpty(sendBy) ? sendBy : UNKNOWN_SLACK_SENDER);
    }

    /**
     * Sends the benchmarking agreement email with the default text, e.g. from the admin "Send Email" page.
     */
    @Async
    public void sendDefaultBenchmarkingAgreementEmail(UserDTO user, String activationKey, String from, String cc, String by) {
        String subject = messageSource.getMessage(MailType.BENCHMARKING_AGREEMENT.getTitleKey(), new Object[]{}, Locale.forLanguageTag(user.getLangKey()));
        sendBenchmarkingAgreementEmail(user, subject, getDefaultBenchmarkingAgreementBodyBeforeLink(user),
            DEFAULT_BENCHMARKING_AGREEMENT_BODY_AFTER_LINK, activationKey, from, cc, by);
    }

    private void sendBenchmarkingAgreementEmail(UserDTO user, String subject, String bodyBeforeLink, String bodyAfterLink, String activationKey, String from, String cc, String by) {
        Context context = new Context();
        context.setVariable(BODY_BEFORE_LINK, bodyBeforeLink);
        context.setVariable(BODY_AFTER_LINK, bodyAfterLink);
        context.setVariable(BENCHMARKING_AGREEMENT_LINK, applicationProperties.getBaseUrl() + "/account/benchmarking-agreement?key=" + activationKey);
        sendEmailFromTemplate(user, MailType.BENCHMARKING_AGREEMENT, subject, from, cc, by, context);
    }

    @Async
    public void sendEmailFromTemplate(UserDTO user, MailType mailType, String subject, String from, String cc, String by, Context additionalContext) {
        sendEmailFromTemplate(user, mailType, subject, user.getEmail(), from, cc, by, additionalContext);
    }

    @Async
    public void sendEmailFromTemplate(UserDTO user, MailType mailType, String subject, String to, String from, String cc, String by, Context additionalContext) {
        if (user.getEmail() == null) {
            log.debug("Email doesn't exist for user '{}'", user.getLogin());
            return;
        }
        Locale locale = Locale.forLanguageTag(user.getLangKey());
        Context context = new Context(locale);
        context.setVariable(USER, user);
        context.setVariable(BASE_URL, jHipsterProperties.getMail().getBaseUrl());
        // context.setVariable(ACTIVATION_GRACE_PERIOD_DAYS, SecurityUtils.getActivationGracePeriodDays());
        context.setVariable(
            HAS_GRACE_PERIOD,
            !AccountRequestStatus.PENDING_NO_GRACE_PERIOD.equals(user.getAccountRequestStatus())
        );

        // Merge the additional context
        if (additionalContext != null)
            additionalContext.getVariableNames().forEach(name -> context.setVariable(name, additionalContext.getVariable(name)));

        String content = templateEngine.process("mail/" + mailType.getTemplateName(), context);
        try {
            if (from == null) {
                from = jHipsterProperties.getMail().getFrom();
            }
            if (by == null) {
                by = from;
            }
            List<String> attachmentFileNames = (mailType == null || !mailType.getAttachmentFileNames().isPresent()) ? null : Arrays.asList(StringUtils.split(mailType.getAttachmentFileNames().get(), ",")).stream().map(item -> item.trim()).collect(Collectors.toList());
            sendEmail(to, from, cc, subject, content, attachmentFileNames, attachmentFileNames != null && attachmentFileNames.size() != 0, true);
            if (to.equals(user.getEmail())) {
                addUserMailsRecord(user, mailType, from, by);
                log.info("Sent email to User '{}'", user.getEmail());
            }
        } catch (MailException | MessagingException e) {
            log.warn("Email could not be sent to user '{}'", user.getEmail(), e);
        }
    }

    public void sendInternalEmailFromTemplate(MailType mailType, String subject, String to, Context additionalContext) {
        Context context = new Context(Locale.ENGLISH);

        if (additionalContext != null)
            additionalContext.getVariableNames().forEach(name -> context.setVariable(name, additionalContext.getVariable(name)));

        String from = jHipsterProperties.getMail().getFrom();
        String content = templateEngine.process("mail/" + mailType.getTemplateName(), context);
        try {
            sendEmail(to, from, null, subject, content, null, false, true);
        } catch (MailException | MessagingException e) {
            log.warn("Internal email could not be sent to '{}'", to, e);
        }
    }

    @Async
    public void sendActivationEmail(UserDTO user) {
        log.debug("Sending activation email to '{}'", user.getEmail());
        sendEmailFromTemplate(user, MailType.ACTIVATION);
    }

    @Async
    public void sendCreationEmail(UserDTO user) {
        log.debug("Sending creation email to '{}'", user.getEmail());
        sendEmailFromTemplate(user, MailType.CREATION);
    }

    @Async
    public void sendApprovalEmail(UserDTO user) {
        log.debug("Sending approval email to '{}'", user.getEmail());
        sendEmailFromTemplate(user, MailType.APPROVAL);
    }

    @Async
    public void sendApiAccessApprovalEmail(UserDTO user) {
        log.debug("Sending approval email to '{}'", user.getEmail());
        sendEmailFromTemplate(user, MailType.API_ACCESS_APPROVAL);
    }

    // This method should be used when we want to explain to the user that their
    // company has a different license type and they've been approved to use that.
    @Async
    public void sendApprovalWithClarificationEmail(UserDTO userDTO, LicenseType registeredLicenseType, Company company) {
        log.debug("Sending approval email with clarification to '{}", userDTO.getEmail());

        Context context = new Context();
        context.setVariable(MAIL_LICENSE, registeredLicenseType.getName());
        context.setVariable("companyName", company.getName());
        context.setVariable("companyLicenseType", company.getLicenseType().getShortName());
        sendEmailFromTemplate(userDTO, MailType.APPROVAL_ALIGN_LICENSE_WITH_COMPANY, context);
    }

    @Async
    public void sendPasswordResetMail(UserDTO user) {
        log.debug("Sending password reset email to '{}'", user.getEmail());
        sendEmailFromTemplate(user, MailType.PASSWORD_RESET);
    }

    @Async
    public void sendActiveTrialMail(UserDTO user, Boolean newAccountCreation) {
        log.debug("Sending password reset email to '{}'", user.getEmail());

        Context context = new Context();
        context.setVariable("newAccountCreation", newAccountCreation);
        sendEmailFromTemplate(user, MailType.ACTIVATE_FREE_TRIAL, context);
    }

    @Async
    public void sendAcademicClarificationEmail(UserDTO user) {
        sendEmailWithLicenseContext(user, MailType.CLARIFY_ACADEMIC_NON_INSTITUTE_EMAIL, applicationProperties.getEmailAddresses().getRegistrationAddress(), null, null);
    }

    @Async
    public void sendTrialAccountExpiresMail(int expiresInDays, List<UserDTO> users) {
        if (users == null || users.isEmpty()) {
            return;
        }
        Context context = new Context(Locale.US);
        context.setVariable("users", users);
        context.setVariable(BASE_URL, jHipsterProperties.getMail().getBaseUrl());
        context.setVariable(EXPIRE_IN_DAYS, expiresInDays);

        for (UserDTO user : users) {
            addUserMailsRecord(user, TRIAL_ACCOUNT_IS_ABOUT_TO_EXPIRE, applicationProperties.getEmailAddresses().getLicenseAddress(), "bot");
        }

        String content = templateEngine.process("mail/" + TRIAL_ACCOUNT_IS_ABOUT_TO_EXPIRE.getTemplateName(), context);

        try {
            sendEmail(applicationProperties.getEmailAddresses().getLicenseAddress(), applicationProperties.getEmailAddresses().getLicenseAddress(), null, "The list of expiring trial OncoKB accounts", content, null, false, true);
            log.info("Sent email to User '{}'", applicationProperties.getEmailAddresses().getLicenseAddress());
        } catch (MailException | MessagingException e) {
            log.warn("Email could not be sent to user '{}'", applicationProperties.getEmailAddresses().getTechDevAddress(), e);
        }
    }

    @Async
    public void sendExposedTokensInfoMail(List<ExposedToken> exposedTokens, List<ExposedToken> tokensToVerify) {
        Context context = new Context(Locale.US);
        context.setVariable("exposedTokens", exposedTokens);
        context.setVariable("tokensToVerify", tokensToVerify);
        context.setVariable(BASE_URL, jHipsterProperties.getMail().getBaseUrl());
        String content = templateEngine.process("mail/" + TOKEN_HAS_BEEN_EXPOSED.getTemplateName(), context);

        try {
            sendEmail(applicationProperties.getEmailAddresses().getTechDevAddress(), applicationProperties.getEmailAddresses().getTechDevAddress(), null, "Exposed tokens", content, null, false, true);
            log.info("Sent email to User '{}'", applicationProperties.getEmailAddresses().getTechDevAddress());
        } catch (MailException | MessagingException e) {
            log.warn("Email could not be sent to user '{}'", applicationProperties.getEmailAddresses().getTechDevAddress(), e);
        }
    }

    @Async
    public void sendMailWhenSearchingStructrueChange(String source) {
        Context context = new Context(Locale.US);
        context.setVariable("source", source);
        context.setVariable(BASE_URL, jHipsterProperties.getMail().getBaseUrl());
        String content = templateEngine.process("mail/" + SEARCHING_RESPONSE_STRUCTURE_HAS_CHANGED.getTemplateName(), context);
        try {
            sendEmail(applicationProperties.getEmailAddresses().getTechDevAddress(), applicationProperties.getEmailAddresses().getTechDevAddress(), null, "Searching Response Structure Has Changed", content, null, false, true);
            log.info("Sent email to User '{}'", applicationProperties.getEmailAddresses().getTechDevAddress());
        } catch (MailException | MessagingException e) {
            log.warn("Email could not be sent to user '{}'", applicationProperties.getEmailAddresses().getTechDevAddress(), e);
        }
    }

    @Async
    public void sendMailToUserWhenTokenExposed(UserDTO user, ExposedToken token) {
        Context context = new Context(Locale.US);
        context.setVariable("token", token);
        sendEmailFromTemplate(user, MailType.TOKEN_HAS_BEEN_EXPOSED_USER, "OncoKB Token exposed",
            applicationProperties.getEmailAddresses().getTechDevAddress(), applicationProperties.getEmailAddresses().getTechDevAddress(), null, context);
    }

    @Async
    public void sendUnapprovedUsersEmail(int daysAgo, List<UserMessagePair> users){
        if (users == null || users.isEmpty()) {
            return;
        }

        users.sort(Comparator.comparingDouble(user -> Objects.nonNull(user.getMessage().getLatestReply()) ? Double.parseDouble(user.getMessage().getLatestReply()) : 0));

        List<UserMessagePair> commercialUsers = users.stream().filter(user -> user.getUserDTO().getLicenseType() != null && !user.getUserDTO().getLicenseType().equals(LicenseType.ACADEMIC)).collect(Collectors.toList());
        for (UserMessagePair user : commercialUsers) {
            users.remove(user);
        }

        Context context = new Context(Locale.US);
        context.setVariable("commercialUsers", commercialUsers);
        context.setVariable("academicUsers", users);
        context.setVariable("daysAgo", daysAgo);
        context.setVariable(BASE_URL, jHipsterProperties.getMail().getBaseUrl());
        context.setVariable("slackBaseUrl", applicationProperties.getSlack().getSlackBaseUrl());
        context.setVariable("channelId", applicationProperties.getSlack().getUserRegistrationChannelId());

        String content = templateEngine.process("mail/" + LIST_OF_UNAPPROVED_USERS.getTemplateName(), context);

        try {
            sendEmail(applicationProperties.getEmailAddresses().getLicenseAddress(), applicationProperties.getEmailAddresses().getLicenseAddress(), null, "The list of unapproved OncoKB users", content, null, false, true);
            log.info("Sent email to User '{}'", applicationProperties.getEmailAddresses().getLicenseAddress());
        } catch (MailException | MessagingException e) {
            log.warn("Email could not be sent to user '{}'", applicationProperties.getEmailAddresses().getLicenseAddress(), e);
        }
    }

    public List<String> getMailFrom() {
        List<String> mailFrom = new ArrayList<>();
        mailFrom.add(applicationProperties.getEmailAddresses().getRegistrationAddress());
        mailFrom.add(applicationProperties.getEmailAddresses().getLicenseAddress());
        mailFrom.add(applicationProperties.getEmailAddresses().getContactAddress());
        return mailFrom;
    }

    public String sendBulkEmailWithLicenseContext(
        List<UserDTO> users,
        String from,
        String cc,
        String by,
        BulkEmailAudience audience,
        Map<String, Object> dynamicContent
    ) {
        List<UserDTO> recipients = users == null
            ? new ArrayList<>()
            : users.stream()
                .filter(Objects::nonNull)
                .filter(user -> StringUtils.isNotBlank(user.getEmail()))
                .collect(Collectors.toList());

        if (recipients.isEmpty()) {
            throw new IllegalArgumentException("No valid recipients were provided.");
        }

        if (!sendGridService.isConfigured()) {
            throw new IllegalStateException("SendGrid bulk email is not enabled. Please contact the dev team.");
        }

        String sender = StringUtils.isNotBlank(by) ? by : from;

        SendGridProperties.BulkEmailTypeConfig bulkConfig = resolveBulkEmailTypeConfig(audience);
        MailType mailType = resolveBulkMailType(audience);
        String templateId = resolveSendGridTemplateId(mailType, audience);
        if (bulkConfig == null
            || mailType == null
            || StringUtils.isBlank(templateId)) {
            throw new IllegalStateException(
                "Bulk email type " + (audience == null ? "UNKNOWN" : audience.name()) + " is not configured. Please contact the dev team."
            );
        }

        Long asmGroupId = bulkConfig.getAsmGroupId();
        List<Long> groupsToDisplay = asmGroupId != null ? resolveAllConfiguredAsmGroupIds() : Collections.emptyList();

        List<List<UserDTO>> batches = partitionBulkRecipients(recipients, cc);
        log.info(
            "Starting bulk email for audience {} to {} recipients in {} batches (template={}, asmGroupId={}, from={}, cc={}, by={})",
            audience.name(),
            recipients.size(),
            batches.size(),
            templateId,
            asmGroupId,
            from,
            cc,
            sender
        );

        int queuedCount = 0;
        for (int i = 0; i < batches.size(); i++) {
            List<UserDTO> batch = batches.get(i);
            int batchNumber = i + 1;

            SendGridMailRequest request = new SendGridMailRequest();
            request.setFromEmail(from);
            request.setTemplateId(templateId);
            if (asmGroupId != null) {
                request.setAsmGroupId(asmGroupId);
                request.setGroupsToDisplay(groupsToDisplay);
            }
            request.setRecipients(batch.stream()
                .map(user -> toSendGridRecipient(user, cc, dynamicContent))
                .collect(Collectors.toList()));

            if (log.isDebugEnabled()) {
                log.debug(
                    "Bulk email batch {}/{} recipients: {}",
                    batchNumber,
                    batches.size(),
                    batch.stream().map(UserDTO::getEmail).collect(Collectors.joining(", "))
                );
            }

            SendGridSendResult response;
            try {
                response = sendGridService.sendTemplatedMail(request);
            } catch (SendGridIntegrationException e) {
                log.error(
                    "Bulk email batch {}/{} ({} recipients) for audience {} failed with status {}. {} of {} emails were queued before the failure. SendGrid response: {}",
                    batchNumber,
                    batches.size(),
                    batch.size(),
                    audience.name(),
                    e.getStatusCode(),
                    queuedCount,
                    recipients.size(),
                    e.getResponseBody(),
                    e
                );
                String statusMessage = e.getStatusCode() != null ? " with status " + e.getStatusCode() : "";
                throw new IllegalStateException(
                    "SendGrid request for batch " + batchNumber + " of " + batches.size() + " failed" + statusMessage + ". "
                        + queuedCount + " of " + recipients.size() + " emails were queued before the failure.",
                    e
                );
            }

            if (response.getStatusCode() < 200 || response.getStatusCode() >= 300) {
                log.error(
                    "Bulk email batch {}/{} for audience {} was not accepted by SendGrid (status {}). {} of {} emails were queued before the failure.",
                    batchNumber,
                    batches.size(),
                    audience.name(),
                    response.getStatusCode(),
                    queuedCount,
                    recipients.size()
                );
                throw new IllegalStateException(
                    "SendGrid request for batch " + batchNumber + " of " + batches.size() + " was not accepted: "
                        + response.getStatusCode() + ". " + queuedCount + " of " + recipients.size()
                        + " emails were queued before the failure."
                );
            }

            batch.forEach(user -> addUserMailsRecord(user, mailType, from, sender));
            queuedCount += batch.size();
            log.info(
                "Bulk email batch {}/{} for audience {} accepted by SendGrid (status {}, messageId={}, recipients={}, total queued {}/{})",
                batchNumber,
                batches.size(),
                audience.name(),
                response.getStatusCode(),
                response.getMessageId(),
                batch.size(),
                queuedCount,
                recipients.size()
            );
        }

        log.info("Finished bulk email for audience {}: queued {} emails in {} batches", audience.name(), queuedCount, batches.size());
        return "Queued " + queuedCount + " emails via SendGrid for audience " + audience.name() + ".";
    }

    private SendGridRecipient toSendGridRecipient(UserDTO user, String cc, Map<String, Object> dynamicContent) {
        Map<String, Object> dynamicData = new LinkedHashMap<>();
        if (dynamicContent != null) {
            dynamicData.putAll(dynamicContent);
        }
        dynamicData.put("firstName", user.getFirstName());
        dynamicData.put("lastName", user.getLastName());

        SendGridRecipient recipient = new SendGridRecipient();
        recipient.setToEmail(user.getEmail());
        recipient.setCcEmail(cc);
        recipient.setDynamicTemplateData(dynamicData);
        return recipient;
    }

    /**
     * Splits recipients so each SendGrid request stays under the per-request address limit.
     * Every recipient becomes its own personalization, and a cc is repeated in each one,
     * so a cc halves how many recipients fit in a single request.
     */
    private List<List<UserDTO>> partitionBulkRecipients(List<UserDTO> recipients, String cc) {
        int maxAddressesPerRequest = Math.max(1, applicationProperties.getSendgrid().getMaxRecipientsPerRequest());
        int addressesPerRecipient = StringUtils.isNotBlank(cc) ? 2 : 1;
        int batchSize = Math.max(1, maxAddressesPerRequest / addressesPerRecipient);

        List<List<UserDTO>> batches = new ArrayList<>();
        for (int start = 0; start < recipients.size(); start += batchSize) {
            batches.add(recipients.subList(start, Math.min(start + batchSize, recipients.size())));
        }
        return batches;
    }

    private SendGridProperties.BulkEmailTypeConfig resolveBulkEmailTypeConfig(BulkEmailAudience audience) {
        if (applicationProperties.getSendgrid() == null || audience == null) {
            return null;
        }

        SendGridProperties.BulkEmailTypesConfig bulkEmailTypes = applicationProperties.getSendgrid().getBulkEmailTypes();
        if (bulkEmailTypes == null) {
            return null;
        }

        switch (audience) {
            case CUSTOM:
                return bulkEmailTypes.getCustom();
            case ALL_USERS:
                return bulkEmailTypes.getAllUsers();
            case DEVELOPERS:
                return bulkEmailTypes.getDevelopers();
            case SCIENTIFIC_NEWS:
                return bulkEmailTypes.getScientificNews();
            default:
                return null;
        }
    }

    private List<Long> resolveAllConfiguredAsmGroupIds() {
        if (applicationProperties.getSendgrid() == null) {
            return Collections.emptyList();
        }

        SendGridProperties.BulkEmailTypesConfig bulkEmailTypes = applicationProperties.getSendgrid().getBulkEmailTypes();
        if (bulkEmailTypes == null) {
            return Collections.emptyList();
        }

        LinkedHashSet<Long> ids = new LinkedHashSet<>();
        addAsmGroupId(ids, bulkEmailTypes.getCustom());
        addAsmGroupId(ids, bulkEmailTypes.getAllUsers());
        addAsmGroupId(ids, bulkEmailTypes.getDevelopers());
        addAsmGroupId(ids, bulkEmailTypes.getScientificNews());
        return new ArrayList<>(ids);
    }

    private void addAsmGroupId(Set<Long> ids, SendGridProperties.BulkEmailTypeConfig config) {
        if (config == null || config.getAsmGroupId() == null) {
            return;
        }
        ids.add(config.getAsmGroupId());
    }

    private MailType resolveBulkMailType(BulkEmailAudience audience) {
        if (audience == null) {
            return null;
        }

        switch (audience) {
            case CUSTOM:
                return MailType.BULK_CUSTOM;
            case ALL_USERS:
                return MailType.BULK_ALL_USERS;
            case DEVELOPERS:
                return MailType.BULK_DEVELOPERS;
            case SCIENTIFIC_NEWS:
                return MailType.BULK_SCIENTIFIC_NEWS;
            default:
                return null;
        }
    }

    private String resolveSendGridTemplateId(MailType mailType, BulkEmailAudience audience) {
        if (applicationProperties.getSendgrid() == null || mailType == null || audience == null) {
            return null;
        }

        if (MailType.BULK_CUSTOM.equals(mailType)
            || MailType.BULK_ALL_USERS.equals(mailType)
            || MailType.BULK_DEVELOPERS.equals(mailType)
            || MailType.BULK_SCIENTIFIC_NEWS.equals(mailType)) {
            String noUnsubscribeTemplate = StringUtils.trimToNull(
                applicationProperties.getSendgrid().getNewsTemplateNoUnsubscribe()
            );
            if (!hasAnyUnsubscribePreferenceGroup(audience) && StringUtils.isNotBlank(noUnsubscribeTemplate)) {
                return noUnsubscribeTemplate;
            }
            return StringUtils.trimToNull(applicationProperties.getSendgrid().getNewsTemplate());
        }

        return null;
    }

    private boolean hasAnyUnsubscribePreferenceGroup(BulkEmailAudience audience) {
        SendGridProperties.BulkEmailTypeConfig currentBulkConfig = resolveBulkEmailTypeConfig(audience);
        if (currentBulkConfig == null || currentBulkConfig.getAsmGroupId() == null) {
            return false;
        }
        return !resolveAllConfiguredAsmGroupIds().isEmpty();
    }
}
