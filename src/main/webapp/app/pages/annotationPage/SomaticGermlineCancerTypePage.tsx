import React from 'react';
import OtherReferenceGenomeAlterationLink from 'app/shared/links/OtherReferenceGenomeAlterationLink';
import { Helmet } from 'react-helmet-async';
import {
  AnnotationStore,
  TherapeuticImplication,
  FdaImplication,
} from 'app/store/AnnotationStore';
import { AnnotationType } from '../annotationPage/AnnotationPage';
import { RouteComponentProps } from 'react-router';
import * as QueryString from 'query-string';
import {
  decodeSlash,
  getPageTitle,
  levelOfEvidence2Level,
  getCancerTypeNameFromOncoTreeType,
  getCancerTypesName,
  getTreatmentNameByPriority,
  articles2Citations,
  isCategoricalAlteration,
  isPositionalAlteration,
  getCanonicalFusionAlteration,
} from 'app/shared/utils/Utils';
import {
  getAlterationPageLink,
  getReferenceGenomeFromSearch,
  parseAlterationPagePath,
  AlterationPageLink,
} from 'app/shared/utils/UrlUtils';
import {
  computed,
  reaction,
  action,
  observable,
  IReactionDisposer,
} from 'mobx';
import { GENETIC_TYPE } from 'app/components/geneticTypeTabs/GeneticTypeTabs';
import { observer, inject } from 'mobx-react';
import classnames from 'classnames';
import StickyMiniNavBar, {
  StickyMiniNavBarContextProvider,
} from 'app/shared/nav/StickyMiniNavBar';
import AppStore from 'app/store/AppStore';
import ShowHideText from 'app/shared/texts/ShowHideText';
import { Col, Alert } from 'reactstrap';
import { Row, Container } from 'react-bootstrap';
import { CancerTypeView } from '../annotationPage/CancerTypeView';
import WindowStore from 'app/store/WindowStore';
import AuthenticationStore from 'app/store/AuthenticationStore';
import {
  EVIDENCE_TYPES,
  REFERENCE_GENOME,
  ANNOTATION_PAGE_TAB_KEYS,
  TREATMENT_EVIDENCE_TYPES,
  ONCOGENICITY,
  DEFAULT_MARGIN_BOTTOM_LG,
  DEFAULT_GENE,
} from 'app/config/constants';
import { Alteration } from 'app/shared/api/generated/OncoKbAPI';
import {
  Evidence,
  VariantAnnotationTumorType,
} from 'app/shared/api/generated/OncoKbPrivateAPI';
import WithSeparator from 'react-with-separator';
import { uniqBy, upperFirst } from 'app/shared/utils/LodashUtils';
import {
  SummaryKey,
  getSummaries,
  getUniqueFdaImplications,
} from '../annotationPage/Utils';
import autobind from 'autobind-decorator';
import { AlterationPageHashQueries } from 'app/shared/route/types';
import MutationEffectDescription from '../annotationPage/MutationEffectDescription';
import { GenomicIndicatorTable } from '../genePage/GenomicIndicatorTable';
import { Else, If, Then } from 'react-if';
import LoadingIndicator, {
  LoaderSize,
} from 'app/components/loadingIndicator/LoadingIndicator';
import { COLOR_BLUE } from 'app/config/theme';
import SomaticGermlineBreadcrumbs from 'app/shared/nav/SomaticGermlineBreadcrumbs';
import GermlineSomaticHeader from 'app/shared/header/GermlineSomaticHeader';
import SomaticGermlineCancerTypeSelect from 'app/shared/dropdown/SomaticGermlineCancerTypeSelect';
import { RouterStore } from 'mobx-react-router';
import { SomaticGermlineAlterationTiles } from 'app/shared/tiles/tile-utils';
import GeneticTypeTag from 'app/components/tag/GeneticTypeTag';
import VariantOverView from 'app/shared/sections/VariantOverview';
import VariantValidationView from 'app/shared/sections/VariantValidationView';
import styles from './SomaticGermlineCancerTypePage.module.scss';
import GeneAdditionalInfoSection from 'app/shared/sections/GeneAdditionalInfoSection';
import { UnknownGeneAlert } from 'app/shared/alert/UnknownGeneAlert';
import InfoIcon from 'app/shared/icons/InfoIcon';
import AlternativeVariantSummary from 'app/shared/sections/AlternativeVariantSummary';

type MatchParams = {
  hugoSymbol: string;
  alteration: string;
  tumorType: string;
};

type SomaticGermlineCancerTypePageProps = {
  appStore: AppStore;
  windowStore: WindowStore;
  authenticationStore: AuthenticationStore;
  routing: RouterStore;
} & RouteComponentProps<MatchParams>;

type SomaticGermlineCancerTypePageState = {};

@inject('appStore', 'windowStore', 'authenticationStore', 'routing')
@observer
export class SomaticGermlineCancerTypePage extends React.Component<
  SomaticGermlineCancerTypePageProps,
  SomaticGermlineCancerTypePageState
> {
  private store: AnnotationStore;

  @observable showMutationEffect = true;
  // Undefined until the user toggles the section, so an invalid protein change can
  // open it by default without overriding an explicit choice afterwards.
  @observable additionalGeneInfoToggledTo?: boolean;

  readonly reactions: IReactionDisposer[] = [];

  constructor(props: SomaticGermlineCancerTypePageProps) {
    super(props);
    const alterationQuery = decodeSlash(props.match.params.alteration);
    this.reactions.push(
      reaction(
        () => [this.props.routing.location.pathname],
        () => {
          if (!this.store) {
            return;
          }
          this.store.hugoSymbolQuery = this.props.match.params.hugoSymbol;
          this.store.alterationQuery =
            decodeSlash(this.props.match.params.alteration) ?? '';
          this.store.tumorTypeQuery =
            decodeSlash(this.props.match.params.tumorType) ?? '';
        }
      ),
      reaction(
        () => [this.props.routing.location.search],
        ([search]) => {
          if (!this.store) {
            return;
          }
          this.store.referenceGenomeQuery =
            getReferenceGenomeFromSearch(search) || REFERENCE_GENOME.GRCh37;
        },
        { fireImmediately: true }
      ),
      reaction(
        () => [this.geneticType],
        ([geneticType]) => {
          const referenceGenome =
            getReferenceGenomeFromSearch(this.props.location.search) ||
            REFERENCE_GENOME.GRCh37;
          if (props.match.params) {
            this.store = new AnnotationStore({
              type: alterationQuery
                ? AnnotationType.PROTEIN_CHANGE
                : AnnotationType.GENE,
              hugoSymbolQuery: props.match.params.hugoSymbol,
              alterationQuery,
              germline: geneticType === GENETIC_TYPE.GERMLINE,
              tumorTypeQuery: props.match.params.tumorType
                ? decodeSlash(props.match.params.tumorType)
                : props.match.params.tumorType,
              referenceGenomeQuery: referenceGenome,
            });
            if (this.store.cancerTypeName) {
              this.showMutationEffect = false;
            }
          }
        },
        true
      ),
      reaction(
        () => [props.location.hash],
        ([hash]) => {
          const queryStrings = QueryString.parse(
            hash
          ) as AlterationPageHashQueries;
          if (queryStrings.tab) {
            if (queryStrings.tab === ANNOTATION_PAGE_TAB_KEYS.FDA) {
              this.props.appStore.inFdaRecognizedContent = true;
            }
          }
        },
        true
      ),
      reaction(
        () => this.canonicalFusionAlteration,
        this.redirectToCanonicalPage
      )
    );
  }

  componentWillUnmount() {
    this.reactions.forEach(componentReaction => componentReaction());
  }

  @computed
  get canonicalFusionAlteration() {
    if (!this.annotationData.isComplete) {
      return undefined;
    }
    return getCanonicalFusionAlteration(
      this.store.alterationQuery,
      this.annotationData.result.query.alteration
    );
  }

  @action.bound
  redirectToCanonicalPage(canonicalAlteration?: string) {
    if (!canonicalAlteration) {
      return;
    }
    this.props.routing.history.replace({
      pathname: getAlterationPageLink({
        hugoSymbol: this.store.hugoSymbol,
        alteration: canonicalAlteration,
        cancerType: this.store.cancerTypeName,
        germline: this.store.germline,
      }),
      search: this.props.location.search,
      hash: this.props.location.hash,
    });
  }

  @action.bound
  toggleMutationEffect(value: boolean) {
    this.showMutationEffect = value;
  }

  @action.bound
  toggleAdditionalGeneInfo() {
    this.additionalGeneInfoToggledTo = !this.showAdditionalGeneInfo;
  }

  @computed
  get showAdditionalGeneInfo() {
    return this.additionalGeneInfoToggledTo ?? this.hasInvalidVariant;
  }

  @computed
  get annotationData() {
    return this.store.germline
      ? this.store.germlineAnnotationData
      : this.store.somaticAnnotationData;
  }

  @computed
  get alternativeVariant() {
    // Germline annotation does not look for alternative variants
    return this.store.germline
      ? null
      : this.store.somaticAnnotationData.result.alternativeOncoKbVariant;
  }

  @computed
  get variantValidation() {
    // Germline annotation does not validate the variant. When we have an
    // alternative variant to point the user to, it replaces the validation
    // feedback entirely, so the page does not also flag the query as invalid.
    return this.store.germline || this.alternativeVariant
      ? undefined
      : this.store.somaticAnnotationData.result.variantValidation;
  }

  @computed
  get hasInvalidVariant() {
    return this.variantValidation?.status === 'INVALID';
  }

  @computed
  get pageShouldBeRendered() {
    return (
      this.store.gene.isComplete &&
      this.store.geneNumber.isComplete &&
      this.store.ensemblGenes.isComplete &&
      this.store.clinicalAlterations.isComplete &&
      this.store.biologicalAlterations.isComplete &&
      this.annotationData.isComplete
    );
  }

  @computed
  get errorOccurred() {
    return (
      this.store.gene.isError ||
      this.store.geneNumber.isError ||
      this.store.ensemblGenes.isError ||
      this.store.clinicalAlterations.isError ||
      this.store.biologicalAlterations.isError ||
      this.annotationData.isError
    );
  }

  @computed
  get documentTitle() {
    const content = [];
    if (this.store.hugoSymbol) {
      content.push(this.store.hugoSymbol);
    }
    if (this.store.alterationQuery) {
      content.push(this.store.alterationQuery);
    }
    if (this.store.tumorTypeQuery) {
      content.push(`in ${this.store.cancerTypeName}`);
    }
    return getPageTitle(content.join(' '));
  }

  @computed
  get geneticType() {
    const { geneticType } = parseAlterationPagePath(
      this.props.location.pathname
    );
    return geneticType ?? GENETIC_TYPE.SOMATIC;
  }

  onChangeTumorType(newTumorType: string) {
    this.store.tumorTypeQuery = newTumorType;
  }

  getImplications(evidences: Evidence[]) {
    return evidences.reduce((acc, evidence) => {
      const level = levelOfEvidence2Level(evidence.levelOfEvidence);
      const fdaLevel = levelOfEvidence2Level(evidence.fdaLevel);
      const alterations = evidence.alterations.filter(alteration =>
        alteration.referenceGenomes.includes(this.store.referenceGenomeQuery)
      );
      let alterationsName = '';
      let alterationsView: JSX.Element | undefined = undefined;
      if (evidence.alterations.length > 0) {
        alterationsName = alterations
          .map(alteration => alteration.name)
          .join(', ');
        alterationsView = (
          <WithSeparator separator={', '}>
            {alterations.map(alteration =>
              alteration.consequence ? (
                <AlterationPageLink
                  key={alteration.name}
                  hugoSymbol={this.store.hugoSymbol}
                  alteration={{
                    alteration: alteration.alteration,
                    name: alteration.name,
                  }}
                  alterationRefGenomes={
                    alteration.referenceGenomes as REFERENCE_GENOME[]
                  }
                  germline={this.store.germline}
                />
              ) : (
                <span>{alteration.name}</span>
              )
            )}
          </WithSeparator>
        );
      } else {
        alterationsName = evidence.tags.map(tag => tag.name).join(', ');
        alterationsView = (
          <WithSeparator separator={', '}>
            {evidence.tags.map(tag => (
              <AlterationPageLink
                key={tag.name}
                hugoSymbol={this.store.hugoSymbol}
                alteration={tag.name}
                alterationRefGenomes={[
                  REFERENCE_GENOME.GRCh37,
                  REFERENCE_GENOME.GRCh38,
                ]}
                germline={this.store.germline}
                isTag
              >
                <span>{tag.name}</span>
                <InfoIcon
                  className="ml-2"
                  overlay={<span>{tag.description}</span>}
                />
              </AlterationPageLink>
            ))}
          </WithSeparator>
        );
      }
      const cancerTypes = evidence.cancerTypes.map(cancerType =>
        getCancerTypeNameFromOncoTreeType(cancerType)
      );
      const excludedCancerTypes = evidence.excludedCancerTypes.map(ct =>
        getCancerTypeNameFromOncoTreeType(ct)
      );
      const cancerTypesName = getCancerTypesName(
        cancerTypes,
        excludedCancerTypes
      );
      if (evidence.treatments.length > 0) {
        evidence.treatments.forEach(treatment => {
          acc.push({
            level,
            fdaLevel,
            drugDescription: evidence.description,
            alterations: alterationsName,
            alterationsView,
            drugs: getTreatmentNameByPriority(treatment),
            cancerTypes: cancerTypesName,
            cancerTypesView: (
              <>
                <WithSeparator separator={', '}>
                  {cancerTypes.map(cancerType => (
                    <AlterationPageLink
                      key={`${this.store.alterationName}-${cancerType}`}
                      hugoSymbol={this.store.hugoSymbol}
                      alteration={this.store.alterationName}
                      alterationRefGenomes={[this.store.referenceGenomeQuery]}
                      cancerType={cancerType}
                    >
                      {cancerType}
                    </AlterationPageLink>
                  ))}
                </WithSeparator>
                {excludedCancerTypes.length > 0 ? (
                  <span> (excluding {excludedCancerTypes.join(', ')})</span>
                ) : (
                  <></>
                )}
              </>
            ),
            citations: articles2Citations(evidence.articles),
          } as TherapeuticImplication);
        });
      } else {
        acc.push({
          level,
          fdaLevel,
          drugDescription: evidence.description,
          alterations: alterationsName,
          alterationsView,
          drugs: '',
          cancerTypes: cancerTypesName,
          cancerTypesView: (
            <>
              <WithSeparator separator={', '}>
                {cancerTypes.map(cancerType => (
                  <AlterationPageLink
                    key={`${this.store.alterationName}-${cancerType}`}
                    hugoSymbol={this.store.hugoSymbol}
                    alteration={this.store.alterationName}
                    alterationRefGenomes={[this.store.referenceGenomeQuery]}
                    cancerType={cancerType}
                    germline={this.store.germline}
                  >
                    {cancerType}
                  </AlterationPageLink>
                ))}
              </WithSeparator>
              {excludedCancerTypes.length > 0 ? (
                <span> (excluding {excludedCancerTypes.join(', ')})</span>
              ) : (
                <></>
              )}
            </>
          ),
          citations: articles2Citations(evidence.articles),
        } as TherapeuticImplication);
      }
      return acc;
    }, [] as TherapeuticImplication[]);
  }

  getEvidenceByEvidenceTypes(
    cancerTypes: VariantAnnotationTumorType[],
    evidenceTypes: EVIDENCE_TYPES[]
  ): Evidence[] {
    let uniqueEvidences: Evidence[] = [];
    cancerTypes.forEach(cancerType => {
      uniqueEvidences = uniqueEvidences.concat(
        cancerType.evidences.filter(evidence =>
          evidenceTypes.includes(evidence.evidenceType as EVIDENCE_TYPES)
        )
      );
    });

    return uniqBy(uniqueEvidences, evidence => evidence.id);
  }

  @computed
  get therapeuticImplications(): TherapeuticImplication[] {
    return this.getImplications(
      this.getEvidenceByEvidenceTypes(
        this.annotationData.result.tumorTypes,
        TREATMENT_EVIDENCE_TYPES
      )
    );
  }

  @computed
  get fdaImplication(): FdaImplication[] {
    const evidences = this.getEvidenceByEvidenceTypes(
      this.annotationData.result.tumorTypes,
      TREATMENT_EVIDENCE_TYPES
    );
    const fdaImplications: FdaImplication[] = [];
    evidences.forEach(evidence => {
      const fdaLevel = levelOfEvidence2Level(evidence.fdaLevel);
      const alterations = evidence.alterations.filter(alteration =>
        alteration.referenceGenomes.includes(this.store.referenceGenomeQuery)
      );
      const ctNames = evidence.cancerTypes.map(ct =>
        getCancerTypeNameFromOncoTreeType(ct)
      );
      const excludedCtNames = evidence.excludedCancerTypes.map(ct =>
        getCancerTypeNameFromOncoTreeType(ct)
      );
      const cancerTypeView = (
        <>
          <WithSeparator separator={', '}>
            {ctNames.map(cancerType => (
              <AlterationPageLink
                key={`${this.store.alterationName}-${cancerType}`}
                hugoSymbol={this.store.hugoSymbol}
                alteration={this.store.alterationName}
                alterationRefGenomes={[this.store.referenceGenomeQuery]}
                cancerType={cancerType}
                hashQueries={{
                  tab: ANNOTATION_PAGE_TAB_KEYS.FDA,
                }}
                germline={this.store.germline}
              >
                {cancerType}
              </AlterationPageLink>
            ))}
          </WithSeparator>
          {excludedCtNames.length > 0 ? (
            <span> (excluding {excludedCtNames.join(', ')})</span>
          ) : (
            <></>
          )}
        </>
      );
      alterations.forEach(alt => {
        let mappedAlteration = {} as Alteration;
        if (
          this.store.relevantAlterations.result
            .map(relevantAlt => relevantAlt.alteration)
            .includes(alt.alteration)
        ) {
          mappedAlteration = alt;
        } else {
          if (this.store.alteration) {
            mappedAlteration = this.store.alteration;
          } else {
            mappedAlteration.name = mappedAlteration.alteration = this.store.alterationName;
          }
        }
        fdaImplications.push({
          level: fdaLevel,
          alteration: mappedAlteration,
          alterationView: (
            <AlterationPageLink
              key={mappedAlteration.name}
              hugoSymbol={this.store.hugoSymbol}
              alteration={{
                alteration: mappedAlteration.alteration,
                name: mappedAlteration.name,
              }}
              alterationRefGenomes={
                mappedAlteration.referenceGenomes as REFERENCE_GENOME[]
              }
              hashQueries={{
                tab: ANNOTATION_PAGE_TAB_KEYS.FDA,
              }}
              germline={this.store.germline}
            />
          ),
          cancerType: getCancerTypesName(ctNames, excludedCtNames),
          cancerTypeView,
        });
      });
      evidence.tags.forEach(tag => {
        let mappedAlteration = {} as Alteration;
        if (this.store.alteration) {
          mappedAlteration = this.store.alteration;
        } else {
          mappedAlteration.name = mappedAlteration.alteration = this.store.alterationName;
        }

        fdaImplications.push({
          level: fdaLevel,
          alteration: {
            alteration: tag.name,
            consequence: {
              description: '',
              isGenerallyTruncating: false,
              term: '',
            },
            gene: evidence.gene,
            name: tag.name,
            proteinChange: '',
            proteinEnd: 0,
            proteinStart: 0,
            refResidues: '',
            referenceGenomes: [],
            variantResidues: '',
          },
          alterationView: (
            <AlterationPageLink
              key={mappedAlteration.name}
              hugoSymbol={this.store.hugoSymbol}
              alteration={tag.name}
              alterationRefGenomes={
                mappedAlteration.referenceGenomes as REFERENCE_GENOME[]
              }
              hashQueries={{
                tab: ANNOTATION_PAGE_TAB_KEYS.FDA,
              }}
              germline={this.store.germline}
              isTag
            >
              <span>{tag.name}</span>
              <InfoIcon
                className="ml-2"
                overlay={<span>{tag.description}</span>}
              />
            </AlterationPageLink>
          ),
          cancerType: getCancerTypesName(ctNames, excludedCtNames),
          cancerTypeView,
        });
      });
    });
    return getUniqueFdaImplications(fdaImplications);
  }

  @computed
  get diagnosticImplications(): TherapeuticImplication[] {
    return this.getImplications(
      this.getEvidenceByEvidenceTypes(this.annotationData.result.tumorTypes, [
        EVIDENCE_TYPES.DIAGNOSTIC_IMPLICATION,
      ])
    );
  }

  @computed
  get prognosticImplications(): TherapeuticImplication[] {
    return this.getImplications(
      this.getEvidenceByEvidenceTypes(this.annotationData.result.tumorTypes, [
        EVIDENCE_TYPES.PROGNOSTIC_IMPLICATION,
      ])
    );
  }

  @computed
  get alterationSummaries() {
    const orderedSummaries = [SummaryKey.GENE_SUMMARY];
    if (!this.isCategoricalAlteration) {
      orderedSummaries.push(SummaryKey.ALTERATION_SUMMARY);
    }
    return getSummaries(this.annotationData.result, orderedSummaries);
  }

  @computed get isCategoricalAlteration() {
    return isCategoricalAlteration(this.store.alterationName);
  }

  @computed
  get isPositionalAlteration() {
    return isPositionalAlteration(
      this.annotationData.result.query.proteinStart,
      this.annotationData.result.query.proteinEnd,
      this.annotationData.result.query.consequence
    );
  }

  get isUnknownOncogenicity() {
    const oncogenicity = this.store.annotationOncogenicity;
    return !oncogenicity || oncogenicity === ONCOGENICITY.UNKNOWN;
  }

  render() {
    const cancerTypeCode =
      this.store.allCancerTypes.result.find(
        x => x.subtype === this.store.cancerTypeName
      )?.code ?? '';
    const hasImplications =
      (!this.store.germline && this.fdaImplication.length > 0) ||
      this.therapeuticImplications.length > 0 ||
      this.diagnosticImplications.length > 0 ||
      this.prognosticImplications.length > 0;
    const showUnknownGene =
      this.store.gene.isComplete &&
      (this.store.gene.isError || this.store.gene.result === DEFAULT_GENE);
    const alternativeVariant = this.alternativeVariant;
    return (
      <div className="view-wrapper">
        <Helmet>
          <title>{this.documentTitle}</title>
          <link
            id="canonical"
            rel="canonical"
            href={getAlterationPageLink({
              hugoSymbol: this.store.hugoSymbol,
              alteration: this.store.alterationQuery,
              cancerType: this.store.cancerTypeName,
              withProtocolHostPrefix: true,
              germline: this.store.germline,
            })}
          />
        </Helmet>
        {showUnknownGene ? (
          <Container>
            <Row className="justify-content-center">
              <Col md={11}>
                <UnknownGeneAlert />
              </Col>
            </Row>
          </Container>
        ) : this.pageShouldBeRendered ? (
          <StickyMiniNavBarContextProvider>
            <Container>
              <Row className="justify-content-center">
                <Col md={11}>
                  <SomaticGermlineBreadcrumbs
                    hugoSymbol={this.store.hugoSymbol}
                    alterationName={this.store.alterationName}
                    cancerTypeName={this.store.cancerTypeName}
                    alterationNameWithDiff={this.store.alterationNameWithDiff}
                    germline={this.store.germline}
                    selectedReferenceGenome={this.store.referenceGenomeQuery}
                  />
                  <GermlineSomaticHeader
                    includeEmailLink
                    annotation={{
                      gene: this.store.hugoSymbol,
                      alteration: this.store.alterationName,
                      cancerType: this.store.cancerTypeName,
                    }}
                    appStore={this.props.appStore}
                    alteration={this.store.alterationNameWithDiff}
                    proteinAlteration={this.store.alteration?.proteinChange}
                    isGermline={this.store.germline}
                    isInvalid={this.hasInvalidVariant}
                    subtitle={
                      this.annotationData.result.otherRefgenomeAlteration && (
                        <OtherReferenceGenomeAlterationLink
                          hugoSymbol={this.store.hugoSymbol}
                          otherRefgenomeAlteration={
                            this.annotationData.result.otherRefgenomeAlteration
                          }
                          referenceGenomeQuery={this.store.referenceGenomeQuery}
                          cancerType={this.store.cancerTypeName}
                          germline={this.store.germline}
                        />
                      )
                    }
                    extra={
                      <SomaticGermlineCancerTypeSelect
                        pretext="in"
                        cancerType={this.store.cancerTypeName}
                        isClearable={false}
                        routing={this.props.routing}
                        hugoSymbol={this.store.hugoSymbol}
                        alterationQuery={this.store.alterationQuery}
                        germline={this.store.germline}
                        onchange={x => (this.store.tumorTypeQuery = x)}
                        selectStyles={{
                          singleValue(base) {
                            return {
                              ...base,
                              color: COLOR_BLUE,
                            };
                          },
                          input(base) {
                            return {
                              ...base,
                              color: COLOR_BLUE,
                            };
                          },
                          menu(base) {
                            return {
                              ...base,
                              fontSize: '1rem',
                              fontFamily: '"Gotham Book", serif',
                            };
                          },
                        }}
                      />
                    }
                  />
                  {this.variantValidation?.message && (
                    <VariantValidationView
                      validation={this.variantValidation}
                      hugoSymbol={this.store.hugoSymbol}
                      referenceGenome={this.store.referenceGenomeQuery}
                    />
                  )}
                  <GeneAdditionalInfoSection
                    gene={this.store.gene.result}
                    ensemblGenes={this.store.ensemblGenes.result}
                    show={this.showAdditionalGeneInfo}
                    onToggle={this.toggleAdditionalGeneInfo}
                  />
                </Col>
                <Col md={11}>
                  {alternativeVariant ? (
                    <Row
                      className={classnames(
                        styles.descriptionContainer,
                        DEFAULT_MARGIN_BOTTOM_LG
                      )}
                    >
                      <Col>
                        <AlternativeVariantSummary
                          alternativeVariant={alternativeVariant}
                          referenceGenomeQuery={this.store.referenceGenomeQuery}
                          germline={this.store.germline}
                        />
                      </Col>
                    </Row>
                  ) : this.hasInvalidVariant ? null : (
                    <>
                      <Row className={classnames(styles.descriptionContainer)}>
                        <Col>
                          <VariantOverView
                            alterationSummaries={this.alterationSummaries}
                            hugoSymbol={this.store.hugoSymbol}
                            alteration={
                              this.annotationData.result.query.alteration
                            }
                            geneType={this.store.gene.result.geneType}
                          />
                        </Col>
                      </Row>
                      {this.annotationData.result.mutationEffect
                        .description && (
                        <Row>
                          <Col>
                            <ShowHideText
                              show={this.showMutationEffect}
                              title="mutation effect description"
                              content={
                                <MutationEffectDescription
                                  hugoSymbol={this.store.hugoSymbol}
                                  description={
                                    this.annotationData.result.mutationEffect
                                      .description
                                  }
                                />
                              }
                              onClick={() =>
                                this.toggleMutationEffect(
                                  !this.showMutationEffect
                                )
                              }
                            />
                          </Col>
                        </Row>
                      )}
                    </>
                  )}
                </Col>
              </Row>
            </Container>
            {!alternativeVariant && !this.hasInvalidVariant && (
              <>
                <Container>
                  <Row className="justify-content-center">
                    <Col md={11}>
                      <SomaticGermlineAlterationTiles
                        includeTitle={false}
                        isGermline={this.store.germline}
                        variantAnnotation={this.annotationData.result}
                        grch37Isoform={this.store.gene.result.grch37Isoform}
                      />
                    </Col>
                  </Row>
                  <Row className="justify-content-center">
                    <Col md={11}>
                      {this.store.germline &&
                        (this.store.genomicIndicators.isPending ||
                          this.store.genomicIndicators.result.length > 0) && (
                          <>
                            <h3>Genomic Indicators</h3>
                            <GenomicIndicatorTable
                              data={
                                this.store
                                  .genomicIndicatorsAssociatedWithVariant
                              }
                              isPending={
                                this.annotationData.isPending ||
                                this.store.genomicIndicators.isPending
                              }
                            />
                          </>
                        )}
                    </Col>
                  </Row>
                  <Row className={classnames('justify-content-center', 'mt-5')}>
                    <Col md={11}>
                      <h3>
                        Clinical Implications of This Biomarker in{' '}
                        {this.store.cancerTypeName}
                        {cancerTypeCode && ` (${cancerTypeCode})`}
                      </h3>
                    </Col>
                  </Row>
                </Container>
                <StickyMiniNavBar
                  title={
                    <span className={'d-flex align-items-center'}>
                      <span>
                        {this.store.hugoSymbol}{' '}
                        {this.store.alterationNameWithDiff}{' '}
                      </span>
                      <GeneticTypeTag
                        className={'ml-2'}
                        isGermline={this.store.germline}
                      />
                    </span>
                  }
                />
                <Container>
                  <Row className="justify-content-center">
                    <Col md={11}>
                      <CancerTypeView
                        isGermline={this.store.germline}
                        appStore={this.props.appStore}
                        isLargeScreen={this.props.windowStore.isLargeScreen}
                        userAuthenticated={
                          this.props.authenticationStore
                            .isAuthenticatedAndApprovedUser
                        }
                        hugoSymbol={this.store.hugoSymbol}
                        alteration={this.store.alterationName}
                        matchedAlteration={this.store.alteration}
                        tumorType={this.store.cancerTypeName}
                        onChangeTumorType={this.onChangeTumorType.bind(this)}
                        annotation={this.annotationData.result}
                        biologicalAlterations={
                          this.store.biologicalAlterations.result
                        }
                        relevantAlterations={undefined}
                        fdaImplication={this.fdaImplication}
                        therapeuticImplications={this.therapeuticImplications}
                        diagnosticImplications={this.diagnosticImplications}
                        prognosticImplications={this.prognosticImplications}
                      />
                    </Col>
                  </Row>
                </Container>
              </>
            )}
          </StickyMiniNavBarContextProvider>
        ) : (
          <If condition={this.errorOccurred}>
            <Then>
              <Alert variant="warning" className={'text-center'}>
                An error occurred while annotating your variant.
              </Alert>
            </Then>
            <Else>
              <LoadingIndicator
                size={LoaderSize.LARGE}
                center={true}
                isLoading={true}
              />
            </Else>
          </If>
        )}
      </div>
    );
  }
}
