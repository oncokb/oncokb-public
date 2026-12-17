import React from 'react';
import { Alert } from 'react-bootstrap';
import { VariantValidation } from 'app/shared/api/generated/OncoKbPrivateAPI';
import {
  HGVS_NOMENCLATURE_LINK,
  ONCOKB_SUPPORT_EMAIL,
  REFERENCE_GENOME,
} from 'app/config/constants';
import ExternalLinkIcon from 'app/shared/icons/ExternalLinkIcon';
import { AlterationPageLink } from 'app/shared/utils/UrlUtils';
import styles from './VariantValidationView.module.scss';

type VariantValidationViewProps = {
  // Variant validation returned by the annotation API
  validation: VariantValidation;
  // Gene being annotated, e.g. "BRAF"
  hugoSymbol: string;
  referenceGenome: REFERENCE_GENOME;
};

// e.g. "However, MYD88 L252P is curated on the OncoKB GRCh38 canonical transcript"
const OTHER_REF_GENOME_REGEX = /However, (\S+) (.+) is curated on the OncoKB (GRCh37|GRCh38) canonical transcript/;

const SupportEmailLink: React.FunctionComponent = () => (
  <a href={`mailto:${ONCOKB_SUPPORT_EMAIL}`}>{ONCOKB_SUPPORT_EMAIL}</a>
);

const VariantValidationView: React.FunctionComponent<VariantValidationViewProps> = ({
  validation,
  hugoSymbol,
  referenceGenome,
}) => {
  const geneName = hugoSymbol || 'the gene you are annotating';

  switch (validation.messageType) {
    case 'TRANSCRIPT_SERVICE_DISABLED':
      return (
        <Alert variant="warning">
          <p className={styles.message}>
            We could not validate the protein change because the transcript
            service is disabled. Please contact <SupportEmailLink /> for
            assistance.
          </p>
        </Alert>
      );
    case 'TRANSCRIPT_SERVICE_UNAVAILABLE':
      return (
        <Alert variant="warning">
          <p className={styles.message}>
            We could not validate the protein change because the transcript
            service is temporarily unavailable. Please retry your query. If it
            still does not work, please contact <SupportEmailLink />.
          </p>
        </Alert>
      );
    case 'NO_PROTEIN_SEQUENCE':
      return (
        <Alert variant="warning">
          <p className={styles.message}>
            {geneName} does not have a canonical protein sequence in{' '}
            {referenceGenome}, so we could not validate the protein change.
          </p>
        </Alert>
      );
    case 'NORMALIZED_DELETED_SEQUENCE':
      return (
        <Alert variant="info">
          <p className={styles.message}>
            {validation.message}{' '}
            <ExternalLinkIcon
              link={HGVS_NOMENCLATURE_LINK}
              // The icon defaults to display: flex, which would push it onto its own line
              style={{ display: 'inline-flex' }}
            >
              HGVS Nomenclature
            </ExternalLinkIcon>
          </p>
        </Alert>
      );
    default: {
      const match = OTHER_REF_GENOME_REGEX.exec(validation.message);
      if (!match) {
        return (
          <Alert variant="warning">
            <p className={styles.message}>{validation.message}</p>
          </Alert>
        );
      }
      const [, gene, variant, refGenome] = match;
      return (
        <Alert variant="warning">
          <p className={styles.message}>
            {validation.message.slice(0, match.index)}However,{' '}
            <AlterationPageLink
              hugoSymbol={gene}
              alteration={variant}
              searchQueries={{ refGenome: refGenome as REFERENCE_GENOME }}
            >
              {gene} {variant}
            </AlterationPageLink>{' '}
            is curated on the OncoKB {refGenome} canonical transcript
          </p>
        </Alert>
      );
    }
  }
};

export default VariantValidationView;
