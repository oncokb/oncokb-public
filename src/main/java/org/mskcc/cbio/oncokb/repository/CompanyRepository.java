package org.mskcc.cbio.oncokb.repository;

import org.mskcc.cbio.oncokb.domain.Company;

import org.springframework.cache.annotation.Cacheable;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data  repository for the Company entity.
 */
@Repository
public interface CompanyRepository extends JpaRepository<Company, Long> {

    @Cacheable(cacheResolver = "companyCacheResolver")
    Optional<Company> findById(Long id);

    @Cacheable(cacheResolver = "companyCacheResolver")
    Optional<Company> findOneByNameIgnoreCase(String name);

    @Query("select c from Company c where c.id in ?1")
    List<Company> findCompaniesByIds(List<Long> ids);

    /**
     * Loads every company with its domains initialized in a single query, avoiding one domain query per company.
     */
    @Query("select distinct c from Company c left join fetch c.companyDomains order by c.id")
    List<Company> findAllWithCompanyDomains();
}
