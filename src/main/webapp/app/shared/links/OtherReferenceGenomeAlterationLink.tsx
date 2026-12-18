import React from 'react';
import { REFERENCE_GENOME } from 'app/config/constants';
import { AlterationPageLink } from 'app/shared/utils/UrlUtils';

type OtherReferenceGenomeAlterationLinkProps = {
  hugoSymbol: string;
  // The alteration the annotation API maps the query to on the other reference
  // genome (otherRefgenomeAlteration), e.g. L252P on GRCh38 for MYD88 L265P on GRCh37.
  otherRefgenomeAlteration?: string;
  referenceGenomeQuery: REFERENCE_GENOME;
  cancerType?: string;
  germline?: boolean;
};

export const getOtherReferenceGenome = (referenceGenome: REFERENCE_GENOME) =>
  referenceGenome === REFERENCE_GENOME.GRCh38
    ? REFERENCE_GENOME.GRCh37
    : REFERENCE_GENOME.GRCh38;

const OtherReferenceGenomeAlterationLink: React.FunctionComponent<OtherReferenceGenomeAlterationLinkProps> = props => {
  if (!props.otherRefgenomeAlteration) {
    return null;
  }
  const otherReferenceGenome = getOtherReferenceGenome(
    props.referenceGenomeQuery
  );
  // Links already use the OncoKB blue ($primary).
  return (
    <AlterationPageLink
      hugoSymbol={props.hugoSymbol}
      alteration={props.otherRefgenomeAlteration}
      cancerType={props.cancerType}
      germline={props.germline}
      searchQueries={{ refGenome: otherReferenceGenome }}
    >
      {`${otherReferenceGenome}: ${props.hugoSymbol} ${props.otherRefgenomeAlteration}`}
    </AlterationPageLink>
  );
};

export default OtherReferenceGenomeAlterationLink;
