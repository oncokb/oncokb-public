package org.mskcc.cbio.oncokb.repository.projection;

/**
 * Number of users linked to a company, built by a JPQL constructor expression in
 * {@link org.mskcc.cbio.oncokb.repository.UserDetailsRepository#findUserCountsByCompany()}.
 */
public class CompanyUserCount {
    private final Long companyId;
    private final Long userCount;

    public CompanyUserCount(Long companyId, Long userCount) {
        this.companyId = companyId;
        this.userCount = userCount;
    }

    public Long getCompanyId() {
        return companyId;
    }

    public Long getUserCount() {
        return userCount;
    }
}
