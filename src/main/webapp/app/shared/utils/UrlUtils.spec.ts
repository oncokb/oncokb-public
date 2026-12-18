import { REFERENCE_GENOME } from 'app/config/constants';
import {
  getNonProductionEnvironment,
  getReferenceGenomeFromSearch,
} from 'app/shared/utils/UrlUtils';

describe('getReferenceGenomeFromSearch', () => {
  it('parses canonical key and value', () => {
    expect(getReferenceGenomeFromSearch('?refGenome=GRCh38')).toBe(
      REFERENCE_GENOME.GRCh38
    );
  });

  it('parses lowercase key', () => {
    expect(getReferenceGenomeFromSearch('?refgenome=GRCh37')).toBe(
      REFERENCE_GENOME.GRCh37
    );
  });

  it('parses lowercase value', () => {
    expect(getReferenceGenomeFromSearch('?refGenome=grch38')).toBe(
      REFERENCE_GENOME.GRCh38
    );
  });

  it('parses mixed-case key', () => {
    expect(getReferenceGenomeFromSearch('?RefGenome=grch37')).toBe(
      REFERENCE_GENOME.GRCh37
    );
  });

  it('parses search string without leading question mark', () => {
    expect(getReferenceGenomeFromSearch('refgenome=grch38')).toBe(
      REFERENCE_GENOME.GRCh38
    );
  });

  it('parses hash-style query string', () => {
    expect(getReferenceGenomeFromSearch('#refgenome=grch38')).toBe(
      REFERENCE_GENOME.GRCh38
    );
  });

  it('returns undefined for invalid values', () => {
    expect(getReferenceGenomeFromSearch('?refGenome=abc')).toBeUndefined();
  });

  it('returns undefined when key is absent', () => {
    expect(getReferenceGenomeFromSearch('?tumorType=Lung')).toBeUndefined();
  });
});

describe('getNonProductionEnvironment', () => {
  it('detects preview subdomain', () => {
    expect(getNonProductionEnvironment('preview.oncokb.org')).toBe('preview');
  });

  it('detects beta subdomain', () => {
    expect(getNonProductionEnvironment('beta.oncokb.org')).toBe('beta');
  });

  it('detects staging subdomain', () => {
    expect(getNonProductionEnvironment('staging.oncokb.org')).toBe('staging');
  });

  it('is case insensitive', () => {
    expect(getNonProductionEnvironment('STAGING.oncokb.org')).toBe('staging');
  });

  it('detects local test hosts', () => {
    expect(getNonProductionEnvironment('preview.localhost')).toBe('preview');
  });

  it('returns undefined for production', () => {
    expect(getNonProductionEnvironment('www.oncokb.org')).toBeUndefined();
    expect(getNonProductionEnvironment('oncokb.org')).toBeUndefined();
  });

  it('returns undefined for localhost', () => {
    expect(getNonProductionEnvironment('localhost')).toBeUndefined();
  });

  it('requires an exact subdomain match', () => {
    expect(
      getNonProductionEnvironment('previewfoo.oncokb.org')
    ).toBeUndefined();
    expect(
      getNonProductionEnvironment('www.staging.oncokb.org')
    ).toBeUndefined();
  });

  it('returns undefined for a bare hostname without a domain', () => {
    expect(getNonProductionEnvironment('preview')).toBeUndefined();
  });
});
