package org.mskcc.cbio.oncokb.service;

import com.google.gson.Gson;
import io.github.jhipster.config.JHipsterProperties;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.text.similarity.JaroWinklerSimilarity;
import org.mskcc.cbio.oncokb.config.Constants;
import org.mskcc.cbio.oncokb.config.cache.CacheNameResolver;
import org.mskcc.cbio.oncokb.domain.*;
import org.mskcc.cbio.oncokb.domain.enumeration.LicenseModel;
import org.mskcc.cbio.oncokb.domain.enumeration.LicenseStatus;
import org.mskcc.cbio.oncokb.domain.enumeration.LicenseType;
import org.mskcc.cbio.oncokb.domain.enumeration.TrialStatus;
import org.mskcc.cbio.oncokb.domain.enumeration.AccountRequestStatus;
import org.mskcc.cbio.oncokb.domain.enumeration.BulkEmailAudience;
import org.mskcc.cbio.oncokb.repository.AuthorityRepository;
import org.mskcc.cbio.oncokb.repository.CompanyDomainRepository;
import org.mskcc.cbio.oncokb.repository.CompanyRepository;
import org.mskcc.cbio.oncokb.repository.projection.SendEmailUserOptionProjection;
import org.mskcc.cbio.oncokb.repository.UserDetailsRepository;
import org.mskcc.cbio.oncokb.repository.UserRepository;
import org.mskcc.cbio.oncokb.repository.projection.PotentialDuplicateUserProjection;
import org.mskcc.cbio.oncokb.repository.UserTrialRepository;
import org.mskcc.cbio.oncokb.repository.BenchmarkingAgreementRepository;
import org.mskcc.cbio.oncokb.repository.projection.UserWithDetailsProjection;
import org.mskcc.cbio.oncokb.security.AuthoritiesConstants;
import org.mskcc.cbio.oncokb.security.SecurityUtils;
import org.mskcc.cbio.oncokb.security.uuid.TokenProvider;
import org.mskcc.cbio.oncokb.service.dto.useradditionalinfo.*;
import org.mskcc.cbio.oncokb.service.dto.CompanyDTO;
import org.mskcc.cbio.oncokb.service.dto.PotentialDuplicateUserSummary;
import org.mskcc.cbio.oncokb.service.dto.SendEmailUserOptionDTO;
import org.mskcc.cbio.oncokb.service.dto.SuspiciousEmailDomainDTO;
import org.mskcc.cbio.oncokb.service.dto.UserDTO;
import org.mskcc.cbio.oncokb.service.mapper.UserMailsMapper;
import org.mskcc.cbio.oncokb.service.mapper.UserMapper;
import org.mskcc.cbio.oncokb.service.mapper.CompanyMapper;
import org.mskcc.cbio.oncokb.util.StringUtil;
import org.mskcc.cbio.oncokb.web.rest.errors.LoginAlreadyUsedException;

import io.github.jhipster.security.RandomUtil;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.actuate.audit.AuditEvent;
import org.springframework.cache.CacheManager;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.cache.annotation.Cacheable;

import javax.mail.MessagingException;
import javax.validation.constraints.NotNull;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;
import java.util.Locale;

import static org.mskcc.cbio.oncokb.config.Constants.*;
import static org.mskcc.cbio.oncokb.config.cache.UserCacheResolver.USERS_BY_EMAIL_CACHE;
import static org.mskcc.cbio.oncokb.config.cache.UserCacheResolver.USERS_BY_LOGIN_CACHE;
import static org.mskcc.cbio.oncokb.config.cache.UserCacheResolver.ALL_USERS_CACHE;

/**
 * Service class for managing users.
 */
@Service
@Transactional
public class UserService {

    private final Logger log = LoggerFactory.getLogger(UserService.class);

    private final UserRepository userRepository;

    private final UserDetailsRepository userDetailsRepository;

    private final UserTrialRepository userTrialRepository;

    private final BenchmarkingAgreementRepository benchmarkingAgreementRepository;

    private final PasswordEncoder passwordEncoder;

    private final AuthorityRepository authorityRepository;

    private final CacheManager cacheManager;

    private final CacheNameResolver cacheNameResolver;

    private final JHipsterProperties jHipsterProperties;

    private final TokenService tokenService;

    private final TokenStatsService tokenStatsService;

    private final TokenProvider tokenProvider;

    private final SlackService slackService;

    private final UserDetailsService userDetailsService;

    private final MailService mailService;

    private final UserMailsService userMailsService;

    private final CompanyDomainRepository companyDomainRepository;

    private final CompanyRepository companyRepository;
    private final GracePeriodBlackListService gracePeriodBlackListService;

    private final AuditEventService auditEventService;

    private final SuspiciousEmailDomainService suspiciousEmailDomainService;

    @Autowired
    private UserMapper userMapper;

    @Autowired
    private CompanyMapper companyMapper;

    @Autowired
    private UserMailsMapper userMailsMapper;

    public UserService(
        UserRepository userRepository,
        UserDetailsRepository userDetailsRepository,
        UserTrialRepository userTrialRepository,
        BenchmarkingAgreementRepository benchmarkingAgreementRepository,
        PasswordEncoder passwordEncoder,
        AuthorityRepository authorityRepository,
        JHipsterProperties jHipsterProperties,
        TokenService tokenService,
        TokenStatsService tokenStatsService,
        TokenProvider tokenProvider,
        CacheNameResolver cacheNameResolver,
        SlackService slackService,
        CacheManager cacheManager,
        UserDetailsService userDetailsService,
        MailService mailService,
        UserMailsService userMailsService,
        AuditEventService auditEventService,
        CompanyDomainRepository companyDomainRepository,
        CompanyRepository companyRepository,
        GracePeriodBlackListService gracePeriodBlackListService,
        SuspiciousEmailDomainService suspiciousEmailDomainService) {
        this.userRepository = userRepository;
        this.userDetailsRepository = userDetailsRepository;
        this.userTrialRepository = userTrialRepository;
        this.benchmarkingAgreementRepository = benchmarkingAgreementRepository;
        this.passwordEncoder = passwordEncoder;
        this.authorityRepository = authorityRepository;
        this.jHipsterProperties = jHipsterProperties;
        this.tokenService = tokenService;
        this.tokenStatsService = tokenStatsService;
        this.tokenProvider = tokenProvider;
        this.cacheNameResolver = cacheNameResolver;
        this.cacheManager = cacheManager;
        this.slackService = slackService;
        this.userDetailsService = userDetailsService;
        this.mailService = mailService;
        this.userMailsService = userMailsService;
        this.auditEventService = auditEventService;
        this.companyDomainRepository = companyDomainRepository;
        this.companyRepository = companyRepository;
        this.gracePeriodBlackListService = gracePeriodBlackListService;
        this.suspiciousEmailDomainService = suspiciousEmailDomainService;
    }

    public Optional<User> activateRegistration(String key) {
        log.debug("Activating user for activation key {}", key);
        return getUserByActivationKey(key)
            .map(user -> {
                // we only set the activation key to null after verifying the email.
                // the account needs to be manually verified by the admin
                user.setActivationKey(null);
                this.clearUserCaches(user);
                log.debug("Activated user: {}", user);
                return userRepository.save(user);
            });
    }

    public void generateNewActivationKey(User user) {
        user.setActivationKey(RandomUtil.generateActivationKey());
        userRepository.save(user);
        this.clearUserCaches(user);
    }

    public Optional<User> getUserByActivationKey(String key) {
        return userRepository.findOneByActivationKey(key);
    }

    public Optional<User> getUserByLogin(String login) {
        return userRepository.findOneWithAuthoritiesByLogin(login.toLowerCase());
    }

    public Optional<User> completePasswordReset(String newPassword, String key) {
        log.debug("Reset user password for reset key {}", key);
        return userRepository.findOneByResetKey(key)
            .map(user -> {
                user.setPassword(passwordEncoder.encode(newPassword));
                user.setResetKey(null);
                user.setResetDate(null);
                this.clearUserCaches(user);
                return userRepository.save(user);
            });
    }

    public boolean isPasswordResetKeyValid(String key) {
        return userRepository.findOneByResetKey(key).isPresent();
    }

    public Optional<User> requestPasswordReset(String login) {
        return userRepository.findOneWithAuthoritiesByLogin(login)
            .map(user -> {
                user.setResetKey(RandomUtil.generateResetKey());
                user.setResetDate(Instant.now());
                this.clearUserCaches(user);
                return userRepository.save(user);
            });
    }

    public Optional<User> initiateTrialAccountActivation(String login) {
        Optional<User> userOptional = userRepository.findOneWithAuthoritiesByLogin(login);
        if (userOptional.isPresent()) {
            Instant now = Instant.now();
            User user = userOptional.get();
            Optional<UserDetails> userDetails = userDetailsRepository.findOneByUser(userOptional.get());
            UserDetails ud = null;
            if (userDetails.isPresent()) {
                ud = userDetails.get();
            } else {
                ud = new UserDetails();
                ud.setUser(userOptional.get());
            }
            ud.setAccountRequestStatus(AccountRequestStatus.APPROVED);
            ud.setTrialStatus(TrialStatus.TRIAL_PENDING_TERMS_ACCEPTANCE);
            userDetailsRepository.save(ud);

            UserTrial userTrial = userTrialRepository.findOneByUser(user).orElse(new UserTrial());
            userTrial.setUser(user);
            userTrial.setInitiationDate(now);
            userTrial.setInitiatedBy(SecurityUtils.getCurrentUserLogin().orElse(""));
            userTrial.setActivationKey(RandomUtil.generateResetKey());
            userTrial.setActivationDate(null);
            userTrial.setLicenseAgreementName("Trial License Agreement");
            userTrial.setLicenseAgreementVersion("v1");
            userTrial.setLicenseAgreementAcceptanceDate(null);
            userTrialRepository.save(userTrial);

            return userOptional;
        } else {
            return Optional.empty();
        }
    }

    public Optional<UserDTO> finishTrialAccountActivation(String key) {
        Optional<UserTrial> userTrialOptional = userTrialRepository.findOneByActivationKey(key);
        if (!userTrialOptional.isPresent()) {
            return Optional.empty();
        }
        UserTrial userTrial = userTrialOptional.get();
        User user = userTrial.getUser();
        UserDTO userDTO = userMapper.userToUserDTO(user);

        if (!StringUtils.equals(userTrial.getActivationKey(), key)) {
            return Optional.empty();
        }

        approveUser(userDTO, true);

        Instant now = Instant.now();
        userTrial.setActivationDate(now);
        userTrial.setActivationKey(null);
        userTrial.setLicenseAgreementAcceptanceDate(now);
        userTrialRepository.save(userTrial);

        slackService.sendConfirmationOnUserAcceptsTrialAgreement(userDTO, Instant.now().plusSeconds(TRIAL_PERIOD_IN_DAYS * DAY_IN_SECONDS));
        return Optional.of(userMapper.userToUserDTO(user));
    }

    public Optional<String> initiateBenchmarkingAgreement(String login) {
        Optional<User> userOptional = userRepository.findOneWithAuthoritiesByLogin(login);
        if (!userOptional.isPresent()) {
            return Optional.empty();
        }

        User user = userOptional.get();
        Instant now = Instant.now();
        BenchmarkingAgreement agreement = benchmarkingAgreementRepository.findOneByUser(user).orElse(new BenchmarkingAgreement());
        agreement.setUser(user);
        agreement.setInitiationDate(now);
        agreement.setInitiatedBy(SecurityUtils.getCurrentUserLogin().orElse("slack"));
        agreement.setActivationKey(RandomUtil.generateResetKey());
        agreement.setAgreementName("Benchmarking Agreement");
        agreement.setAgreementVersion("v1");
        agreement.setAcceptanceDate(null);
        benchmarkingAgreementRepository.save(agreement);
        return Optional.of(agreement.getActivationKey());
    }

    public Optional<BenchmarkingAgreement> findBenchmarkingAgreementByActivationKey(String key) {
        return benchmarkingAgreementRepository.findOneByActivationKey(key);
    }

    public Optional<UserDTO> finishBenchmarkingAgreementActivation(String key) {
        Optional<BenchmarkingAgreement> agreementOptional = benchmarkingAgreementRepository.findOneByActivationKey(key);
        if (!agreementOptional.isPresent()) {
            return Optional.empty();
        }

        BenchmarkingAgreement agreement = agreementOptional.get();
        User user = agreement.getUser();
        agreement.setAcceptanceDate(Instant.now());
        agreement.setActivationKey(null);
        benchmarkingAgreementRepository.save(agreement);
        UserDTO userDTO = userMapper.userToUserDTO(user);
        slackService.sendConfirmationOnUserAcceptsBenchmarkingAgreement(userDTO);
        return Optional.of(userDTO);
    }

    public User registerUser(UserDTO userDTO, String password) {
        userRepository.findOneWithAuthoritiesByEmailIgnoreCase(userDTO.getEmail()).ifPresent(existingUser -> {
            throw new EmailAlreadyUsedException();
        });
        userRepository.findOneWithAuthoritiesByLogin(userDTO.getLogin().toLowerCase()).ifPresent(existingUser -> {
            throw new LoginAlreadyUsedException();
        });
        User newUser = new User();
        String encryptedPassword = passwordEncoder.encode(password);
        newUser.setLogin(userDTO.getLogin().toLowerCase());
        // new user gets initially a generated password
        newUser.setPassword(encryptedPassword);
        newUser.setFirstName(userDTO.getFirstName());
        newUser.setLastName(userDTO.getLastName());
        if (userDTO.getEmail() != null) {
            newUser.setEmail(userDTO.getEmail().toLowerCase());
        }
        newUser.setImageUrl(userDTO.getImageUrl());
        if (userDTO.getLangKey() == null) {
            newUser.setLangKey(Constants.DEFAULT_LANGUAGE); // default language
        } else {
            newUser.setLangKey(userDTO.getLangKey());
        }
        // new user is not active
        newUser.setActivated(false);
        // new user gets registration key
        newUser.setActivationKey(RandomUtil.generateActivationKey());
        Set<Authority> authorities = new HashSet<>();
        authorityRepository.findById(AuthoritiesConstants.USER).ifPresent(authorities::add);
        newUser.setAuthorities(authorities);
        userRepository.save(newUser);

        UserDetails userDetails = new UserDetails();
        userDetails.setUser(newUser);
        AccountRequestStatus accountRequestStatus =
            gracePeriodBlackListService.shouldSkipGracePeriod(newUser.getEmail())
                ? AccountRequestStatus.PENDING_NO_GRACE_PERIOD
                : AccountRequestStatus.PENDING;
        userDetails.setAccountRequestStatus(accountRequestStatus);
        userDetails.setLicenseType(userDTO.getLicenseType());
        userDetails.setJobTitle(userDTO.getJobTitle());
        userDetails.setCompanyName(userDTO.getCompanyName());
        userDetails.setCity(userDTO.getCity());
        userDetails.setCountry(userDTO.getCountry());
        if (userDTO.getAdditionalInfo() != null) {
            userDetails.setAdditionalInfo(new Gson().toJson(userDTO.getAdditionalInfo()));
        }
        userDetails.setTrialStatus(TrialStatus.REGULAR);
        userDetailsRepository.save(userDetails);

        this.clearUserCaches(newUser);
        log.debug("Created Information for User: {}", newUser);
        return newUser;
    }

    public User createUser(UserDTO userDTO, boolean isServiceUser, Optional<Integer> tokenValidDays, Optional<Boolean> tokenIsRenewable) {
        User user = new User();
        user.setLogin(userDTO.getLogin().toLowerCase());
        user.setFirstName(userDTO.getFirstName());
        user.setLastName(userDTO.getLastName());
        if (userDTO.getEmail() != null) {
            user.setEmail(userDTO.getEmail().toLowerCase());
        }
        user.setImageUrl(userDTO.getImageUrl());
        if (userDTO.getLangKey() == null) {
            user.setLangKey(Constants.DEFAULT_LANGUAGE); // default language
        } else {
            user.setLangKey(userDTO.getLangKey());
        }
        String encryptedPassword = passwordEncoder.encode(RandomUtil.generatePassword());
        user.setPassword(encryptedPassword);
        user.setResetKey(RandomUtil.generateResetKey());
        user.setResetDate(Instant.now());
        user.setActivated(true);
        if (userDTO.getAuthorities() != null) {
            Set<Authority> authorities = userDTO.getAuthorities().stream()
                .map(authorityRepository::findById)
                .filter(Optional::isPresent)
                .map(Optional::get)
                .collect(Collectors.toSet());
            user.setAuthorities(authorities);
        }
        User updatedUser = userRepository.save(user);

        UserDetails userDetails = new UserDetails();
        userDetails.setUser(user);
        userDetails.setLicenseType(userDTO.getLicenseType());
        userDetails.setJobTitle(userDTO.getJobTitle());
        userDetails.setCompanyName(userDTO.getCompanyName());
        userDetails.setCity(userDTO.getCity());
        userDetails.setCountry(userDTO.getCountry());
        if(userDTO.getAdditionalInfo() != null) {
            userDetails.setAdditionalInfo(new Gson().toJson(userDTO.getAdditionalInfo()));
        }
        userDetails.setCompany(companyMapper.toEntity(userDTO.getCompany()));
        userDetails.setAccountRequestStatus(AccountRequestStatus.APPROVED);
        userDetails.setTrialStatus(Optional.ofNullable(userDTO.getTrialStatus()).orElse(TrialStatus.REGULAR));
        userDetailsRepository.save(userDetails);

        if (isServiceUser) {
            log.debug("Created Information for Service User: {}", user);
            return user;
        }

        // Check if the user is a part of licensed company and then continue with approval procedure
        if(userDetails.getCompany() != null){
            companyRepository.findById(userDetails.getCompany().getId())
                .ifPresent(c -> {
                    updateUserWithCompanyLicense(userMapper.userToUserDTO(updatedUser), c, false, true);
                });
        }

        this.clearUserCaches(user);
        if(!tokenIsRenewable.isPresent() || tokenIsRenewable.get().equals(true)) {
            generateTokenForUserIfNotExist(userMapper.userToUserDTO(updatedUser), tokenValidDays, tokenIsRenewable);
        }
        log.debug("Created Information for User: {}", user);
        return user;
    }

    public void updateUserJobTitle(User user, String jobTitle) {
        if (StringUtils.isBlank(jobTitle)) {
            return;
        }
        userDetailsRepository.findOneByUser(user).ifPresent(userDetails -> {
            if (!Objects.equals(userDetails.getJobTitle(), jobTitle)) {
                userDetails.setJobTitle(jobTitle);
                userDetailsRepository.save(userDetails);
                this.clearUserCaches(user);
            }
        });
    }

    public Optional<UserDTO> updateUserFromUserDTO(UserDTO userDTO) {
        Optional<UserDTO> updatedUserDTO = Optional.of(userRepository
        .findById(userDTO.getId()))
        .filter(Optional::isPresent)
        .map(Optional::get)
        .map(user -> {
            boolean activatingAccount = userDTO.isActivated() && !user.getActivated();
            this.clearUserCaches(user);
            user.setLogin(userDTO.getLogin().toLowerCase());
            user.setFirstName(userDTO.getFirstName());
            user.setLastName(userDTO.getLastName());
            if (userDTO.getEmail() != null) {
                user.setEmail(userDTO.getEmail().toLowerCase());
            }
            user.setImageUrl(userDTO.getImageUrl());
            user.setActivationKey(userDTO.getActivationKey());
            user.setResetKey(userDTO.getResetKey());
            user.setResetDate(userDTO.getResetDate());
            if (userDTO.isActivated() != user.getActivated()) {
                user.setActivated(userDTO.isActivated());
                user.setActivationKey(null);
                user.setResetKey(null);
                user.setResetDate(null);
            }
            user.setLangKey(userDTO.getLangKey());
            Set<Authority> managedAuthorities = user.getAuthorities();
            managedAuthorities.clear();
            userDTO.getAuthorities().stream()
                .map(authorityRepository::findById)
                .filter(Optional::isPresent)
                .map(Optional::get)
                .forEach(managedAuthorities::add);
            this.clearUserCaches(user);
            log.debug("Changed Information for User: {}", user);
            UserDetails updatedUserDetails = getUpdatedUserDetails(
                user,
                userDTO.getLicenseType(),
                userDTO.getJobTitle(),
                userDTO.getCompanyName(),
                userDTO.getCompany(),
                new Gson().toJson(userDTO.getAdditionalInfo()),
                userDTO.getCity(),
                userDTO.getCountry(),
                userDTO.getAccountRequestStatus(),
                userDTO.getTrialStatus()
            );
            if (activatingAccount) {
                updatedUserDetails.setAccountRequestStatus(AccountRequestStatus.APPROVED);
                userDetailsRepository.save(updatedUserDetails);
            }
            UserDTO newUserDTO = userMapper.userToUserDTO(user, updatedUserDetails);
            newUserDTO.setCompany(userDTO.getCompany());
            return newUserDTO;
        });
        return updatedUserDTO;
    }

    /**
     * Update all information for a specific user, and return the modified user.
     *
     * @param userDTO user to update.
     * @return updated user.
     */
    public Optional<UserDTO> updateUserAndTokens(UserDTO userDTO) {
        Optional<UserDTO> updatedUserDTO = updateUserFromUserDTO(userDTO);

        if (updatedUserDTO.isPresent()) {
            if (updatedUserDTO.get().isActivated()) {
                List<Token> tokens = generateTokenForUserIfNotExist(updatedUserDTO.get(), Optional.empty(), Optional.empty());
                tokens.forEach(token -> {
                    if (token.getExpiration().isBefore(Instant.now())) {
                        token.setExpiration(Instant.now().plusSeconds(DEFAULT_TOKEN_EXPIRATION_IN_SECONDS));
                    }
                    tokenService.save(token);
                });
            } else {
                expireUserAccount(userDTO);
            }
        }
        return updatedUserDTO;
    }

    public Optional<UserDTO> updateUserBeforeTrialAccountActivation(UserDTO userDTO) {
        return updateUserFromUserDTO(userDTO);
    }

    private UserDetails getUpdatedUserDetails(
        User user,
        LicenseType licenseType,
        String jobTitle,
        String companyName,
        CompanyDTO companyDTO,
        String additionalInfo,
        String city,
        String country,
        AccountRequestStatus accountRequestStatus,
        TrialStatus trialStatus
    ) {
        Optional<UserDetails> userDetails = userDetailsRepository.findOneByUser(user);
        LicenseType alignedLicenseType = companyDTO != null ? companyDTO.getLicenseType() : licenseType;
        Company company = companyMapper.toEntity(companyDTO);
        if (userDetails.isPresent()) {
            //If a user has an associated company, align their licenseStatus with the company's
            userDetails.get().setLicenseType(alignedLicenseType);
            userDetails.get().setJobTitle(jobTitle);
            userDetails.get().setCompany(company);
            userDetails.get().setCompanyName(companyName);
            userDetails.get().setAdditionalInfo(additionalInfo);
            userDetails.get().setCity(city);
            userDetails.get().setCountry(country);
            if (accountRequestStatus != null) {
                userDetails.get().setAccountRequestStatus(accountRequestStatus);
            }
            if (trialStatus != null) {
                userDetails.get().setTrialStatus(trialStatus);
            }
            userDetailsRepository.save(userDetails.get());
            return userDetails.get();
        } else {
            log.warn("UserDetails missing for user {}. Creating new UserDetails record.", user.getLogin());
            UserDetails newUserDetails = new UserDetails();
            newUserDetails.setLicenseType(alignedLicenseType);
            newUserDetails.setJobTitle(jobTitle);
            newUserDetails.setCompanyName(companyName);
            newUserDetails.setCompany(company);
            newUserDetails.setAdditionalInfo(additionalInfo);
            newUserDetails.setCity(city);
            newUserDetails.setCountry(country);
            newUserDetails.setUser(user);
            newUserDetails.setAccountRequestStatus(
                accountRequestStatus == null ? AccountRequestStatus.UNKNOWN : accountRequestStatus
            );
            newUserDetails.setTrialStatus(trialStatus == null ? TrialStatus.REGULAR : trialStatus);
            userDetailsRepository.save(newUserDetails);
            return newUserDetails;
        }
    }

    public void deleteUser(String login) {
        userRepository.findOneWithAuthoritiesByLogin(login).ifPresent(user -> {
            // Delete all token stats
            List<Token> tokens = tokenService.findByUser(user);
            tokenStatsService.deleteAllByTokenIn(tokens);

            // Delete all tokens
            tokenService.deleteAllByUser(user);

            // Delete user details
            userDetailsService.deleteByUser(user);

            // Delete user trial info
            userTrialRepository.deleteByUser(user);

            // Delete user mails
            userMailsService.deleteAllByUser(user);

            // Delete benchmarking agreement
            benchmarkingAgreementRepository.findOneByUser(user).ifPresent(benchmarkingAgreementRepository::delete);

            userRepository.delete(user);
            this.clearUserCaches(user);

            String deletedBy = SecurityUtils.getCurrentUserLogin().orElse("");
            Map<String, Object> eventData = new HashMap<>();
            eventData.put("userLogin", user.getLogin());
            eventData.put("deletedBy", deletedBy);
            AuditEvent event = new AuditEvent(Instant.now(), deletedBy, "USER_DELETION_SUCCESS", eventData);
            auditEventService.save(event);

            log.debug("Deleted User: {}", user);
        });
    }

    @Transactional
    public void changePassword(String currentClearTextPassword, String newPassword) {
        SecurityUtils.getCurrentUserLogin()
            .flatMap(userRepository::findOneWithAuthoritiesByLogin)
            .ifPresent(user -> {
                String currentEncryptedPassword = user.getPassword();
                if (!passwordEncoder.matches(currentClearTextPassword, currentEncryptedPassword)) {
                    throw new InvalidPasswordException();
                }
                String encryptedPassword = passwordEncoder.encode(newPassword);
                user.setPassword(encryptedPassword);
                this.clearUserCaches(user);
                log.debug("Changed password for User: {}", user);
                userRepository.save(user);
            });
    }

    @Transactional(readOnly = true)
    public List<UserDTO> findAllUsersWithUserDetailsByUsersIn(List<User> users) {
        List<UserWithDetailsProjection> usersWithDetails = userRepository.findAllUsersWithUserDetailsByUsersIn(users);
        Map<Long, UserTrial> userTrialsByUserId = getUserTrialsByUserId(
            usersWithDetails.stream()
                .map(UserWithDetailsProjection::getUser)
                .filter(Objects::nonNull)
                .map(User::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toList())
        );
        List<UserDTO> userDTOs = usersWithDetails
            .stream()
            .map(userWithDetails -> toUserDTOWithMails(userWithDetails, userTrialsByUserId))
            .collect(Collectors.toList());

        List<SuspiciousEmailDomainDTO> suspiciousEmailDomains = suspiciousEmailDomainService.findAll();
        userDTOs.forEach(userDTO -> decorateSuspiciousEmailDomain(userDTO, suspiciousEmailDomains));

        return userDTOs;
    }

    private UserDTO toUserDTOWithMails(UserWithDetailsProjection userWithDetails, Map<Long, UserTrial> userTrialsByUserId) {
        User user = userWithDetails.getUser();
        UserDetails userDetails = userWithDetails.getUserDetails();

        UserTrial userTrial = user == null ? null : userTrialsByUserId.get(user.getId());
        UserDTO dto = userMapper.userToUserDTO(user, userDetails, userTrial);
        dto.setUserMails(userMailsMapper.toDto(user.getUserMails()));
        return dto;
    }

    public void decorateSuspiciousEmailDomain(UserDTO userDTO) {
        if (userDTO == null || StringUtils.isBlank(userDTO.getEmail())) {
            return;
        }

        String domain = StringUtil.getEmailDomain(userDTO.getEmail());
        Optional<SuspiciousEmailDomainDTO> suspiciousEmailDomain = suspiciousEmailDomainService.findOneByDomain(domain);
        if (suspiciousEmailDomain.isPresent()) {
            userDTO.setSuspiciousEmailDomain(suspiciousEmailDomain.get().getDomain());
            userDTO.setSuspiciousEmailDomainJustification(suspiciousEmailDomain.get().getJustification());
        }
    }

    private void decorateSuspiciousEmailDomain(UserDTO userDTO, List<SuspiciousEmailDomainDTO> suspiciousEmailDomains) {
        if (userDTO == null || StringUtils.isBlank(userDTO.getEmail())) {
            return;
        }

        String domain = StringUtils.lowerCase(StringUtil.getEmailDomain(userDTO.getEmail()), Locale.ENGLISH);
        if (StringUtils.isBlank(domain)) {
            return;
        }

        for (SuspiciousEmailDomainDTO suspiciousEmailDomain : suspiciousEmailDomains) {
            if (suspiciousEmailDomain == null || StringUtils.isBlank(suspiciousEmailDomain.getDomain())) {
                continue;
            }
            if (StringUtils.equalsIgnoreCase(suspiciousEmailDomain.getDomain(), domain)) {
                userDTO.setSuspiciousEmailDomain(suspiciousEmailDomain.getDomain());
                userDTO.setSuspiciousEmailDomainJustification(suspiciousEmailDomain.getJustification());
                break;
            }
        }
    }

    @Transactional(readOnly = true)
    @Cacheable(cacheResolver = "userCacheResolver", key = "#root.methodName")
    public Page<UserDTO> getAllManagedUsers(Pageable pageable) {
        List<User> users = userRepository.findAllUsersWithoutAuthorityAndLoginNot(AuthoritiesConstants.ROLE_SERVICE_ACCOUNT, Constants.ANONYMOUS_USER);
        List<UserDTO> userDTOs = findAllUsersWithUserDetailsByUsersIn(users);
        return new PageImpl<>(userDTOs, pageable, users.size());
    }

    @Transactional(readOnly = true)
    public Page<UserDTO> getManagedUsersForUserDetailsPage(
        String query,
        Boolean emailVerified,
        List<LicenseType> licenseTypes,
        List<String> roles,
        Pageable pageable
    ) {
        List<String> licenseTypeValues = licenseTypes == null
            ? Collections.emptyList()
            : licenseTypes.stream().filter(Objects::nonNull).map(Enum::name).collect(Collectors.toList());
        boolean licenseTypesEmpty = licenseTypeValues.isEmpty();
        if (licenseTypesEmpty) {
            // Keep a non-empty list for the native IN (:licenseTypes) binding.
            // Without this placeholder we would need a second query variant that omits
            // the IN clause entirely when no license filter is provided.
            licenseTypeValues = Collections.singletonList("__NO_LICENSE_TYPE_FILTER__");
        }

        List<String> roleValues = roles == null
            ? Collections.emptyList()
            : roles.stream().filter(StringUtils::isNotBlank).collect(Collectors.toList());
        boolean rolesEmpty = roleValues.isEmpty();
        if (rolesEmpty) {
            // Same pattern as licenseTypes: provide a non-empty list for IN (:roles)
            // so one query can handle both filtered and unfiltered requests.
            // Otherwise we'd need a separate query path without the role IN clause.
            roleValues = Collections.singletonList("__NO_ROLE_FILTER__");
        }

        // A single consolidated query could be more efficient than this 3-step hydration
        // (ids -> user details -> users with authorities/mails), but that would require
        // larger repository refactors and more complex mapping logic.
        // For now, paging by ids first gives a meaningful performance improvement while
        // keeping repository changes scoped.
        Page<Number> userIdPage = userRepository.findManagedUserIdsForUserDetailsPage(
            query,
            emailVerified,
            licenseTypeValues,
            licenseTypesEmpty,
            roleValues,
            rolesEmpty,
            Constants.ANONYMOUS_USER,
            AuthoritiesConstants.ROLE_SERVICE_ACCOUNT,
            pageable
        );

        // Native queries do not reliably materialize numeric columns as Long across DB drivers;
        // ids may come back as BigInteger/BigDecimal/Integer depending on dialect.
        // We fetch as Number and normalize with longValue() to avoid binding/type-cast errors.
        List<Long> userIds = userIdPage.getContent()
            .stream()
            .filter(Objects::nonNull)
            .map(Number::longValue)
            .collect(Collectors.toList());
        if (userIds.isEmpty()) {
            return new PageImpl<>(Collections.emptyList(), pageable, userIdPage.getTotalElements());
        }

        Map<Long, UserDetails> userDetailsByUserId = userDetailsRepository.findByUserIdIn(userIds)
            .stream()
            .filter(userDetails -> userDetails.getUser() != null)
            .collect(Collectors.toMap(userDetails -> userDetails.getUser().getId(), userDetails -> userDetails, (left, right) -> left));
        Map<Long, UserTrial> userTrialsByUserId = getUserTrialsByUserId(userIds);

        // Hydration query order is not guaranteed to match the paged id query order.
        // Index by id and then iterate over userIds so Page content order remains stable
        // across requests and matches the deterministic ORDER BY from the id query.
        Map<Long, User> usersById = userRepository.findAllWithAuthoritiesAndUserMailsByIdIn(userIds)
            .stream()
            .collect(Collectors.toMap(User::getId, user -> user, (left, right) -> left));

        List<SuspiciousEmailDomainDTO> suspiciousEmailDomains = suspiciousEmailDomainService.findAll();
        List<UserDTO> userDTOs = new ArrayList<>(userIds.size());
        for (Long userId : userIds) {
            User user = usersById.get(userId);
            if (user == null) {
                continue;
            }

            UserDTO dto = userMapper.userToUserDTO(user, userDetailsByUserId.get(userId), userTrialsByUserId.get(userId));
            dto.setUserMails(userMailsMapper.toDto(user.getUserMails()));
            decorateSuspiciousEmailDomain(dto, suspiciousEmailDomains);
            userDTOs.add(dto);
        }

        return new PageImpl<>(userDTOs, pageable, userIdPage.getTotalElements());
    }

    @Transactional(readOnly = true)
    @Cacheable(cacheResolver = "userCacheResolver", key = "#root.methodName")
    public List<UserDTO> getAllManagedUsers() {
        final PageRequest pageable = PageRequest.of(0, (int) userRepository.count());
        return this.getAllManagedUsers(pageable).getContent();
    }

    @Transactional(readOnly = true)
    public Optional<User> getUserWithAuthoritiesByLogin(String login) {
        return userRepository.findOneWithAuthoritiesByLogin(login);
    }

    @Transactional(readOnly = true)
    public Optional<User> getUserWithAuthorities() {
        return SecurityUtils.getCurrentUserLogin().flatMap(userRepository::findOneWithAuthoritiesByLogin);
    }

    @Transactional(readOnly = true)
    public Optional<User> getUserWithAuthoritiesByEmailIgnoreCase(String email) {
        return userRepository.findOneWithAuthoritiesByEmailIgnoreCase(email);
    }

    @Transactional(readOnly = true)
    public Page<UserDTO> getAllRegisteredUsers(Pageable pageable) {
        return userRepository.findAllByActivatedIsTrueOrderByCreatedBy(pageable).map(user -> userMapper.userToUserDTO(user));
    }

    @Transactional(readOnly = true)
    public Optional<User> getUserById(Long id) {
        return userRepository.findOneById(id);
    }

    @Transactional(readOnly = true)
    public List<UserDTO> getBulkEmailAudienceUsers(BulkEmailAudience audience) {
        if (audience == null) {
            return new ArrayList<>();
        }

        List<User> users;
        switch (audience) {
            case ALL_USERS:
            case SCIENTIFIC_NEWS:
                users = userRepository.findAllUsersWithoutAuthorityAndLoginNot(AuthoritiesConstants.ROLE_SERVICE_ACCOUNT, Constants.ANONYMOUS_USER);
                break;
            case DEVELOPERS:
                users = userRepository.findAllApiUsers();
                break;
            default:
                users = new ArrayList<>();
                break;
        }

        return users.stream()
            .filter(Objects::nonNull)
            .filter(User::getActivated)
            .filter(user -> StringUtils.isNotBlank(user.getEmail()))
            .filter(user -> !StringUtils.endsWithIgnoreCase(user.getEmail(), "@localhost"))
            .map(userMapper::userToUserDTO)
            .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public Map<String, UserDTO> getSendRecipientsByLoginsOrEmails(List<String> recipients) {
        if (recipients == null || recipients.isEmpty()) {
            return Collections.emptyMap();
        }

        List<String> normalizedCandidates = recipients.stream()
            .filter(StringUtils::isNotBlank)
            .map(value -> StringUtils.lowerCase(value.trim(), Locale.ENGLISH))
            .collect(Collectors.toList());

        if (normalizedCandidates.isEmpty()) {
            return Collections.emptyMap();
        }

        List<UserWithDetailsProjection> rows = userRepository.findUsersWithDetailsByLoginOrEmailIn(normalizedCandidates);
        Map<Long, UserTrial> userTrialsByUserId = getUserTrialsByUserId(
            rows.stream()
                .map(UserWithDetailsProjection::getUser)
                .filter(Objects::nonNull)
                .map(User::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toList())
        );
        Map<String, UserDTO> byLogin = new HashMap<>();
        Map<String, UserDTO> byEmail = new HashMap<>();

        for (UserWithDetailsProjection row : rows) {
            User user = row.getUser();
            UserDetails userDetails = row.getUserDetails();
            if (user == null) {
                continue;
            }
            UserDTO dto = userMapper.userToUserDTO(user, userDetails, userTrialsByUserId.get(user.getId()));

            if (StringUtils.isNotBlank(user.getLogin())) {
                byLogin.put(StringUtils.lowerCase(user.getLogin(), Locale.ENGLISH), dto);
            }
            if (StringUtils.isNotBlank(user.getEmail())) {
                byEmail.put(StringUtils.lowerCase(user.getEmail(), Locale.ENGLISH), dto);
            }
        }

        Map<String, UserDTO> resolved = new LinkedHashMap<>();
        for (String recipient : recipients) {
            if (StringUtils.isBlank(recipient)) {
                continue;
            }
            String key = StringUtils.lowerCase(recipient.trim(), Locale.ENGLISH);
            UserDTO user = byEmail.get(key);
            if (user == null) {
                user = byLogin.get(key);
            }
            if (user != null) {
                resolved.put(key, user);
            }
        }

        return resolved;
    }

    private Map<Long, UserTrial> getUserTrialsByUserId(List<Long> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Collections.emptyMap();
        }
        return userTrialRepository.findByUserIdIn(userIds)
            .stream()
            .filter(userTrial -> userTrial.getUser() != null && userTrial.getUser().getId() != null)
            .collect(Collectors.toMap(userTrial -> userTrial.getUser().getId(), userTrial -> userTrial, (left, right) -> left));
    }

    @Transactional(readOnly = true)
    public Page<SendEmailUserOptionDTO> getSendEmailUserOptions(String query, Pageable pageable) {
        int pageNumber = pageable == null ? 0 : pageable.getPageNumber();
        int pageSize = pageable == null || pageable.getPageSize() <= 0 ? 20 : pageable.getPageSize();
        Sort sort = pageable == null || pageable.getSort().isUnsorted()
            ? Sort.by(Sort.Order.asc("login"))
            : pageable.getSort();
        PageRequest effectivePage = PageRequest.of(pageNumber, pageSize, sort);

        return userRepository.findSendEmailUserOptions(query, Constants.ANONYMOUS_USER, effectivePage)
            .map(this::toSendEmailUserOptionDTO);
    }

    private SendEmailUserOptionDTO toSendEmailUserOptionDTO(SendEmailUserOptionProjection row) {
        String login = row == null ? null : row.getLogin();
        String email = row == null ? null : row.getEmail();
        String firstName = row == null ? null : row.getFirstName();
        String lastName = row == null ? null : row.getLastName();
        Boolean activated = row == null ? null : row.getActivated();
        String licenseType = row == null ? null : row.getLicenseType();
        Boolean isAdmin = toBoolean(row == null ? null : row.getIsAdmin());

        SendEmailUserOptionDTO dto = new SendEmailUserOptionDTO();
        dto.setLogin(login);
        dto.setEmail(email);
        dto.setFirstName(firstName);
        dto.setLastName(lastName);
        dto.setActivated(Boolean.TRUE.equals(activated));
        dto.setLicenseType(licenseType);
        dto.setAdmin(Boolean.TRUE.equals(isAdmin));
        return dto;
    }

    private Boolean toBoolean(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Boolean) {
            return (Boolean) value;
        }
        if (value instanceof Number) {
            return ((Number) value).intValue() != 0;
        }
        return Boolean.valueOf(String.valueOf(value));
    }

    public Optional<UserDTO> approveUser(UserDTO userDTO, Boolean isTrial) {
        if (!userDTO.isActivated()) {
            userDTO.setActivated(true);
        }

        User user = userMapper.userDTOToUser(userDTO);
        if (Boolean.TRUE.equals(isTrial)) {
            ensureTrialUserRecordForActivatedTrial(user);
        }
        Optional<UserDetails> userDetailsOptional = userDetailsRepository.findOneByUser(user);
        if (userDetailsOptional.isPresent()) {
            UserDetails userDetails = userDetailsOptional.get();
            userDetails.setAccountRequestStatus(AccountRequestStatus.APPROVED);
            userDetails.setTrialStatus(isTrial ? TrialStatus.TRIAL : TrialStatus.REGULAR);
            userDetailsRepository.save(userDetails);
        } else {
            log.warn("UserDetails missing for user {} during activation. Creating with APPROVED status.", user.getLogin());
            UserDetails userDetails = new UserDetails();
            userDetails.setUser(user);
            userDetails.setAccountRequestStatus(AccountRequestStatus.APPROVED);
            userDetails.setTrialStatus(isTrial ? TrialStatus.TRIAL : TrialStatus.REGULAR);
            userDetailsRepository.save(userDetails);
        }

        Optional<UserDTO> updatedUserDTO = updateUserAndTokens(userDTO);
        if (updatedUserDTO.isPresent()) {
            List<Token> tokens =
                generateTokenForUserIfNotExist(
                    updatedUserDTO.get(),
                    isTrial ? Optional.of(TRIAL_PERIOD_IN_DAYS) : Optional.empty(),
                    isTrial ? Optional.of(false) : Optional.empty()
                );
            if (isTrial) {
                tokens.forEach(token -> {
                    boolean wasRenewable = token.isRenewable();
                    Instant expirationDate = Instant.now().plusSeconds(DAY_IN_SECONDS * TRIAL_PERIOD_IN_DAYS);
                    if (!wasRenewable && token.getExpiration().isAfter(expirationDate)) {
                        // We have some users that have a longer trial period
                        // Use the default trial period (90 days) or the non-renewable token's period, whichever is longer
                        expirationDate = token.getExpiration();
                    }
                    token.setRenewable(false);
                    token.setExpiration(expirationDate);
                    tokenService.save(token);
                });
                userDetailsRepository.findOneByUser(user).ifPresent(userDetails -> {
                    userDetails.setTrialStatus(TrialStatus.TRIAL);
                    userDetailsRepository.save(userDetails);
                });
            } else {
                userDetailsRepository.findOneByUser(user).ifPresent(userDetails -> {
                    if (userDetails.getTrialStatus() == null) {
                        userDetails.setTrialStatus(TrialStatus.REGULAR);
                        userDetailsRepository.save(userDetails);
                    }
                });
            }
        }
        return updatedUserDTO;
    }

    private void ensureTrialUserRecordForActivatedTrial(User user) {
        Instant now = Instant.now();
        UserTrial userTrial = userTrialRepository.findOneByUser(user).orElse(new UserTrial());
        userTrial.setUser(user);
        if (userTrial.getInitiationDate() == null) {
            userTrial.setInitiationDate(now);
        }
        if (StringUtils.isBlank(userTrial.getInitiatedBy())) {
            userTrial.setInitiatedBy(SecurityUtils.getCurrentUserLogin().orElse(SYSTEM_ACCOUNT));
        }
        userTrial.setActivationDate(now);
        userTrial.setActivationKey(null);
        if (StringUtils.isBlank(userTrial.getLicenseAgreementName())) {
            userTrial.setLicenseAgreementName("Trial License Agreement");
        }
        if (StringUtils.isBlank(userTrial.getLicenseAgreementVersion())) {
            userTrial.setLicenseAgreementVersion("v1");
        }
        userTrial.setLicenseAgreementAcceptanceDate(now);
        userTrialRepository.save(userTrial);
    }

    /**
     * Convert a user to a regular user. The user will be activated and their tokens will be converted
     * to renewable tokens.
     * @param userDTO
     */
    public void convertUserToRegular(UserDTO userDTO) {
        // Activate the user
        if (!userDTO.isActivated()) {
            userDTO.setActivated(true);
        }

        Optional<UserDTO> updatedUserDTO = updateUserAndTokens(userDTO);
        if (!updatedUserDTO.isPresent()) {
            return;
        }
        userDTO = updatedUserDTO.get();
        User user = userMapper.userDTOToUser(userDTO);

        // This is to prevent the user from having to agree to trial license agreement if they
        // are converted to a regular license before they activate their trial.
        if (userHasUnactivatedTrial(userDTO)) {
            clearTrialAccountInformation(userDTO);
        }

        userDetailsRepository.findOneByUser(user).ifPresent(userDetails -> {
            userDetails.setTrialStatus(TrialStatus.REGULAR);
            userDetailsRepository.save(userDetails);
        });

        // Update the user's tokens to renewable
        List<Token> tokens = tokenService.findByUser(user);
        tokens.forEach(token -> {
            token.setRenewable(true);
            token.setExpiration(Instant.now().plusSeconds(DEFAULT_TOKEN_EXPIRATION_IN_SECONDS));
            tokenService.save(token);
        });

    }

    private List<Token> generateTokenForUserIfNotExist(UserDTO userDTO, Optional<Integer> tokenValidDays, Optional<Boolean> tokenIsRenewable) {
        // automatically generate a token for user if not exists
        List<Token> tokens = tokenService.findByUser(userMapper.userDTOToUser(userDTO));
        if (tokens.isEmpty()) {
            Token token = tokenProvider.createToken(
                userMapper.userDTOToUser(userDTO),
                tokenValidDays.isPresent() ? Optional.of(Instant.now().plusSeconds(DAY_IN_SECONDS * (long) tokenValidDays.get())) : Optional.empty(),
                tokenIsRenewable,
                Optional.empty()
            );
            tokens.add(token);
        }
        return tokens;
    }

    public List<UserDTO> getAllActivatedUsersWithoutTokens() {
        return userRepository.findAllActivatedWithoutTokens().stream().map(user -> userMapper.userToUserDTO(user)).collect(Collectors.toList());
    }

    public List<UserMessagePair> getAllUnapprovedUsersCreatedAfter(int daysAgo) {
        List<UserIdMessagePair> idList = slackService.getAllUnapprovedUserRequestsSentAfter(daysAgo);
        List<UserMessagePair> userList = new ArrayList<>();
        for (UserIdMessagePair userIdMessagePair : idList) {
            userList.add(new UserMessagePair(userMapper.userToUserDTO(userRepository.findOneById(userIdMessagePair.getId()).get()), userIdMessagePair.getMessage()));
        }
        return userList;
    }

    public void removeNotActivatedUsers() {
        userRepository
            .findAllByActivatedIsFalseAndActivationKeyIsNotNullAndCreatedDateBefore(Instant.now().minus(jHipsterProperties.getAuditEvents().getRetentionPeriod(), ChronoUnit.DAYS))
            .forEach(user -> {
                log.debug("Deleting not activated user {}", user.getLogin());
                userRepository.delete(user);
                this.clearUserCaches(user);
            });
    }

    public boolean userHasAuthority(User user, String authority) {
        return user.getAuthorities().stream().filter(userAuth -> userAuth.getName().equalsIgnoreCase(authority)).count() > 0;
    }

    public List<PotentialDuplicateUserSummary> getPotentialDuplicateAccountsByUser(UserDTO user) {
        List<PotentialDuplicateUserProjection> candidates = userRepository.findPotentialDuplicateCandidates(
            user.getId(),
            Constants.ANONYMOUS_USER,
            AuthoritiesConstants.ROLE_SERVICE_ACCOUNT
        );
        return searchAccountsForPotentialDuplicateUserCandidates(user, candidates);
    }

    public List<PotentialDuplicateUserSummary> searchAccountsForPotentialDuplicateUserCandidates(UserDTO user, List<PotentialDuplicateUserProjection> candidates) {
        JaroWinklerSimilarity jw = new JaroWinklerSimilarity();
        List<PotentialDuplicateUserSummary> potentialDuplicateUsers = new ArrayList<>();
        for (PotentialDuplicateUserProjection potentialDuplicate : candidates) {
            if (user.getId() != null && user.getId().equals(potentialDuplicate.getId())) {
                continue;
            }
            Double similarity = jw.apply(user.getFirstName(), potentialDuplicate.getFirstName()) * .3
                + jw.apply(user.getLastName(), potentialDuplicate.getLastName()) * .7;
            if (similarity > .87) {
                PotentialDuplicateUserSummary summary = new PotentialDuplicateUserSummary();
                summary.setId(potentialDuplicate.getId());
                summary.setFirstName(potentialDuplicate.getFirstName());
                summary.setLastName(potentialDuplicate.getLastName());
                summary.setEmail(potentialDuplicate.getEmail());
                summary.setCompanyName(potentialDuplicate.getCompanyName());
                summary.setCity(potentialDuplicate.getCity());
                summary.setCountry(potentialDuplicate.getCountry());
                potentialDuplicateUsers.add(summary);
            }
        }
        return potentialDuplicateUsers;
    }

    /**
     * Gets a list of all the authorities.
     *
     * @return a list of all the authorities.
     */
    @Transactional(readOnly = true)
    public List<String> getAuthorities() {
        return authorityRepository.findAll().stream().map(Authority::getName).collect(Collectors.toList());
    }

    /**
     * Create a mapping between the user and the company and align
     * the user's license with their company's license.
     * @param userDTO the userDTO
     * @param company the company to update the user with
     * @param keepOriginalLicense allow a user to keep their regular license when added to trial company
     * @param isAccountCreation if the admin is creating the account
     */
    public Optional<UserDTO> updateUserWithCompanyLicense(UserDTO userDTO, Company company, boolean keepOriginalLicense, boolean isAccountCreation){
        // Map the user to the company
        userDTO.setCompanyName(company.getName());
        userDTO.setCompany(companyMapper.toDto(company));
        userDTO.setLicenseType(company.getLicenseType());
        Optional<UserDTO> updatedUserDTO = updateUserAndTokens(userDTO);

        if (updatedUserDTO.isPresent()) {
            // Update the user with the company's license
            LicenseStatus companyLicenseStatus = company.getLicenseStatus();
            if (companyLicenseStatus.equals(LicenseStatus.REGULAR)) {
                convertUserToRegular(userDTO);
            }else if (companyLicenseStatus.equals(LicenseStatus.TRIAL)) {
                // If the user is activated and allowed to keep their regular license
                // then we don't need to update their license, just add them to the company.
                if (keepOriginalLicense && userDTO.isActivated() && !isUserOnTrial(userDTO)) {
                    return updatedUserDTO;
                }
                if (userHasValidTrialActivation(userDTO)
                    && userDTO.getUserTrial() != null
                    && userDTO.getUserTrial().getActivationDate() != null){
                    // When a user has an active or expired trial, we just need to approve and update their tokens.
                    updatedUserDTO = approveUser(userDTO, true);
                } else {
                    Optional<User> updatedUser = initiateTrialAccountActivation(userDTO.getLogin());
                    if (updatedUser.isPresent()) {
                        updatedUser.get().setActivated(true);
                        userRepository.saveAndFlush(updatedUser.get());
                        if (!isAccountCreation) {
                            mailService.sendActiveTrialMail(userMapper.userToUserDTO(updatedUser.get()), false);
                        }
                        updatedUserDTO = updateUserAndTokens(userMapper.userToUserDTO(updatedUser.get()));
                    }
                }
            } else if (isInactiveLicense(companyLicenseStatus)) {
                expireUserAccount(userDTO);
            }
        }

        return updatedUserDTO;
    }

    private Boolean isInactiveLicense(LicenseStatus status) {
        return status.equals(LicenseStatus.TRIAL_EXPIRED) || status.equals(LicenseStatus.EXPIRED) || status.equals(LicenseStatus.TERMINATED);
    }

    /**
     * Deactivates the user and also expires all their tokens.
     * @param userDTO the userDTO
     */
    private void expireUserAccount(UserDTO userDTO) {
        if(userDTO.isActivated()) {
            userDTO.setActivated(false);
            updateUserAndTokens(userDTO);
        } else {
            if (userHasUnactivatedTrial(userDTO)) {
                clearTrialAccountInformation(userDTO);
            }
            List<Token> tokens = tokenService.findByUser(userMapper.userDTOToUser(userDTO));
            tokens.forEach(token -> {
                tokenService.expireToken(token);
            });
        }
    }

    /**
     * Clears the trial account information.
     * @param userDTO
     */
    private void clearTrialAccountInformation(UserDTO userDTO) {
            Optional<UserDetails> userDetails = userDetailsRepository.findOneByUser(userMapper.userDTOToUser(userDTO));
            if (userDetails.isPresent()) {
                UserDetails ud = userDetails.get();
                ud.setTrialStatus(TrialStatus.REGULAR);
                userDetailsRepository.save(ud);
            }
            userTrialRepository.findOneByUser(userMapper.userDTOToUser(userDTO))
                .ifPresent(userTrial -> userTrialRepository.delete(userTrial));
    }

    /**
     * Find a company based on the user's email address domain.
     * @param userDTO the user
     */
    @NotNull
    public CompanyCandidate findCompanyCandidate(UserDTO userDTO) {

        // Using the email domain, find a company, if possible.
        String emailDomain = StringUtil.getEmailDomain(userDTO.getEmail());
        Optional<CompanyDomain> optionalCompanyDomain = companyDomainRepository.findOneByNameIgnoreCase(emailDomain);
        if (optionalCompanyDomain.isPresent()) {
            Set<Company> companies = optionalCompanyDomain.get().getCompanies();
            if (companies.size() == 1) {
                Company company = companies.iterator().next();
                if (company.getLicenseModel().equals(LicenseModel.LIMITED)) {
                    return new CompanyCandidate(Optional.of(company), false);
                }
                if (company.getLicenseModel().equals(LicenseModel.FULL)) {
                    // If only a regular license model exists for domain, then auto approve user with company.
                    return new CompanyCandidate(Optional.of(company), true);
                }
            } else if (companies.size() > 1) {
                // If there are multiple companies with the domain, then we find a company with a regular license.
                Optional<Company> foundCompany = companies
                    .stream()
                    .filter(c -> {
                        return c.getLicenseModel().equals(LicenseModel.FULL);
                    })
                    .findAny();
                return new CompanyCandidate(foundCompany, true);
            }
        }

        return new CompanyCandidate(Optional.empty(), false);
    }

    /**
     * Checks whether the user has activated their trial license.
     * @param userDTO
     * @return true if the user has trial account activation information, otherwise false.
     */
    private boolean userHasValidTrialActivation(UserDTO userDTO){
        return Optional.ofNullable(userDTO)
            .map(UserDTO::getUserTrial)
            .map(userTrial -> userTrial.getInitiationDate() != null)
            .orElse(false);
    }

    /**
     * Checks whether the user is currently on trial. A user is considered
     * to be on trial if they have no renewable token.
     * @param userDTO
     * @return true if user has no renewable token, otherwise false
     */
    public boolean isUserOnTrial(UserDTO userDTO) {
        return Optional.ofNullable(userDTO)
            .map(this::hasNonRenewableToken)
            .orElse(false);
    }

    /**
     * Checks whether the user has initiated their trial, but has not activated it yet.
     * @param userDTO
     * @return true if the user activated their trial, otherwise false.
     */
    public boolean userHasUnactivatedTrial(UserDTO userDTO) {
        return Optional.ofNullable(userDTO)
            .map(dto -> Optional.ofNullable(dto.getAdditionalInfo())
                .map(AdditionalInfoDTO::getTrialAccount)
                .map(TrialAccount::getActivation)
                .map(activation -> StringUtils.isNotEmpty(activation.getKey()) && activation.getActivationDate() == null)
                .orElse(TrialStatus.TRIAL_PENDING_TERMS_ACCEPTANCE.equals(dto.getTrialStatus())))
            .orElse(false);
    }

    private boolean hasNonRenewableToken(UserDTO userDTO) {
        return !tokenService.findByUser(userMapper.userDTOToUser(userDTO))
            .stream()
            .filter(Token::isRenewable)
            .findAny()
            .isPresent();
    }

    public List<UserDTO> getCompanyUsers(Long companyId){
        List<UserDetails> userDetails = userDetailsRepository.findByCompanyId(companyId);
        List<User> users = userDetails
            .stream()
            .map(UserDetails::getUser)
            .collect(Collectors.toList());
        return userMapper.usersToUserDTOs(users);
    }

    public List<String> getNonCompanyUserEmails() {
        return userDetailsRepository.findUserEmailsByCompanyIdIsNull();
    }

    private void clearUserCaches(User user) {
        Objects.requireNonNull(cacheManager.getCache(this.cacheNameResolver.getCacheName(USERS_BY_LOGIN_CACHE))).evict(user.getLogin());
        if (user.getEmail() != null) {
            Objects.requireNonNull(cacheManager.getCache(this.cacheNameResolver.getCacheName(USERS_BY_EMAIL_CACHE))).evict(user.getEmail());
        }
        Objects.requireNonNull(cacheManager.getCache(this.cacheNameResolver.getCacheName(ALL_USERS_CACHE))).evict("getAllManagedUsers");;
    }

    public boolean isAdmin(String userLogin) {
        Optional<User> user = getUserByLogin(userLogin);
        return user.isPresent() && user.get().getAuthorities().stream().filter(authority -> authority.getName().equalsIgnoreCase(AuthoritiesConstants.ADMIN)).count() > 0;
    }
}
