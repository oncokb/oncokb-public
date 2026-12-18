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
  getCategoricalAlterationDescription,
  getImplicationsFromTags,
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
import styles from './SomaticGermlineAlterationPage.module.scss';
import classnames from 'classnames';
import StickyMiniNavBar, {
  StickyMiniNavBarContextProvider,
} from 'app/shared/nav/StickyMiniNavBar';
import AppStore from 'app/store/AppStore';
import ShowHideText from 'app/shared/texts/ShowHideText';
import { Col, Alert } from 'reactstrap';
import { Row, Container } from 'react-bootstrap';
import WindowStore from 'app/store/WindowStore';
import AuthenticationStore from 'app/store/AuthenticationStore';
import {
  EVIDENCE_TYPES,
  REFERENCE_GENOME,
  ANNOTATION_PAGE_TAB_KEYS,
  TREATMENT_EVIDENCE_TYPES,
  ONCOGENICITY,
  DEFAULT_MARGIN_BOTTOM_LG,
  DEFAULT_MARGIN_TOP_LG,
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
import MiniNavBarHeader from 'app/shared/nav/MiniNavBarHeader';
import { GenomicIndicatorTable } from '../genePage/GenomicIndicatorTable';
import { Else, If, Then } from 'react-if';
import LoadingIndicator, {
  LoaderSize,
} from 'app/components/loadingIndicator/LoadingIndicator';
import SomaticGermlineAlterationView from '../annotationPage/SomaticGermlineAlterationView';
import GermlineSomaticHeader from 'app/shared/header/GermlineSomaticHeader';
import SomaticGermlineBreadcrumbs from 'app/shared/nav/SomaticGermlineBreadcrumbs';
import { RouterStore } from 'mobx-react-router';
import { SomaticGermlineAlterationTiles } from 'app/shared/tiles/tile-utils';
import GeneticTypeTag from 'app/components/tag/GeneticTypeTag';
import VariantOverView from 'app/shared/sections/VariantOverview';
import VariantValidationView from 'app/shared/sections/VariantValidationView';
import GeneAdditionalInfoSection from 'app/shared/sections/GeneAdditionalInfoSection';
import InfoIcon from 'app/shared/icons/InfoIcon';
import { UnknownGeneAlert } from 'app/shared/alert/UnknownGeneAlert';
import AlternativeVariantSummary from 'app/shared/sections/AlternativeVariantSummary';
import HotspotVariantsTable from 'app/pages/genePage/hotspot/HotspotVariantsTable';

type MatchParams = {
  hugoSymbol: string;
  alteration: string;
};

type SomaticGermlineAlterationPageProps = {
  routing: RouterStore;
  appStore: AppStore;
  windowStore: WindowStore;
  authenticationStore: AuthenticationStore;
} & RouteComponentProps<MatchParams>;

type SomaticGermlineAlterationPageState = {};

@inject('appStore', 'windowStore', 'authenticationStore', 'routing')
@observer
export class SomaticGermlineAlterationPage extends React.Component<
  SomaticGermlineAlterationPageProps,
  SomaticGermlineAlterationPageState
> {
  private store: AnnotationStore;
  private selectedTab: ANNOTATION_PAGE_TAB_KEYS;

  @observable showMutationEffect = true;
  // Undefined until the user toggles the section, so an invalid protein change can
  // open it by default without overriding an explicit choice afterwards.
  @observable additionalGeneInfoToggledTo?: boolean;

  readonly reactions: IReactionDisposer[] = [];

  constructor(props: SomaticGermlineAlterationPageProps) {
    super(props);
    const alterationQuery = decodeSlash(props.match.params.alteration);
    const referenceGenome =
      getReferenceGenomeFromSearch(props.location.search) ||
      REFERENCE_GENOME.GRCh37;
    this.store = new AnnotationStore({
      type: alterationQuery
        ? AnnotationType.PROTEIN_CHANGE
        : AnnotationType.GENE,
      hugoSymbolQuery: props.match.params.hugoSymbol,
      alterationQuery,
      germline: this.geneticType === GENETIC_TYPE.GERMLINE,
      referenceGenomeQuery: referenceGenome,
    });
    if (this.store.cancerTypeName) {
      this.showMutationEffect = false;
    }

    this.reactions.push(
      reaction(
        () => [props.location.hash],
        ([hash]) => {
          const queryStrings = QueryString.parse(
            hash
          ) as AlterationPageHashQueries;
          if (queryStrings.tab) {
            this.selectedTab = queryStrings.tab;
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

  @action.bound
  updateQuery(prevProps: SomaticGermlineAlterationPageProps) {
    if (
      this.props.match.params.hugoSymbol !== prevProps.match.params.hugoSymbol
    ) {
      this.store.hugoSymbolQuery = this.props.match.params.hugoSymbol;
    }
    if (
      this.props.match.params.alteration !== prevProps.match.params.alteration
    ) {
      this.store.alterationQuery =
        decodeSlash(this.props.match.params.alteration) ?? '';
    }
    if (this.props.location.search !== prevProps.location.search) {
      this.store.referenceGenomeQuery =
        getReferenceGenomeFromSearch(this.props.location.search) ||
        REFERENCE_GENOME.GRCh37;
    }
  }

  componentDidUpdate(prevProps: SomaticGermlineAlterationPageProps) {
    this.updateQuery(prevProps);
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
      this.annotationData.isComplete &&
      this.store.positionalHotspot.isComplete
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
            cancerTypesArray: cancerTypes,
            excludedCancerTypesArray: excludedCancerTypes,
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
          cancerTypesArray: cancerTypes,
          excludedCancerTypesArray: excludedCancerTypes,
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
      const level = levelOfEvidence2Level(evidence.levelOfEvidence);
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
        // convert all alterations to matchedAlteration/alteration query if not positional variant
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

  @autobind
  onChangeTab(
    selectedTabKey: ANNOTATION_PAGE_TAB_KEYS,
    newTabKey: ANNOTATION_PAGE_TAB_KEYS
  ) {
    if (newTabKey === ANNOTATION_PAGE_TAB_KEYS.FDA) {
      this.props.appStore.inFdaRecognizedContent = true;
    }
    if (
      selectedTabKey === ANNOTATION_PAGE_TAB_KEYS.FDA &&
      newTabKey !== ANNOTATION_PAGE_TAB_KEYS.FDA
    ) {
      this.props.appStore.showFdaModal = true;
    }
    const newHash: AlterationPageHashQueries = { tab: newTabKey };
    window.location.hash = QueryString.stringify(newHash);
    this.selectedTab = newTabKey;
  }

  // Set on a positional page of a single residue hotspot, eg BRAF V600.
  @computed
  get positionalHotspot() {
    return this.store.positionalHotspot.result;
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
                          germline={this.store.germline}
                        />
                      )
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
                  {/* Show canonical-transcript mapping when available; otherwise render the default variant overview content. */}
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
                          cancerType={this.store.cancerTypeName}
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
                        <Row
                          className={classnames(styles.descriptionContainer)}
                        >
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
                        includeTitle
                        variantAnnotation={this.annotationData.result}
                        isGermline={this.store.germline}
                        grch37Isoform={this.store.gene.result.grch37Isoform}
                      />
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
                      {this.store.germline &&
                        (this.store.genomicIndicators.isPending ||
                          this.store.genomicIndicators.result.length > 0) && (
                          <>
                            <MiniNavBarHeader id="genomic-indicators">
                              Genomic Indicators
                            </MiniNavBarHeader>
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
                      {this.positionalHotspot &&
                        this.positionalHotspot.curatedVariants.length > 0 && (
                          <>
                            <MiniNavBarHeader id="annotated-hotspot-alterations">
                              {`Annotated ${this.store.hugoSymbol} ${this.positionalHotspot.name} Alterations`}
                            </MiniNavBarHeader>
                            <HotspotVariantsTable
                              hotspot={this.positionalHotspot}
                            />
                          </>
                        )}
                      <div className="d-flex align-items-center">
                        <MiniNavBarHeader id="clinical-implications">
                          <span>Clinical Implications for this Biomarker</span>
                        </MiniNavBarHeader>
                      </div>
                      <SomaticGermlineAlterationView
                        appStore={this.props.appStore}
                        hugoSymbol={this.store.hugoSymbol}
                        alteration={this.store.alterationName}
                        alterationQuery={this.store.alterationQuery}
                        germline={this.store.germline}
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
                        defaultSelectedTab={this.selectedTab}
                        onChangeTab={this.onChangeTab}
                        routing={this.props.routing}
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
