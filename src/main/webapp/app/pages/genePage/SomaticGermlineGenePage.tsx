import React, { FunctionComponent } from 'react';
import { inject, observer } from 'mobx-react';
import {
  AnnotationStore,
  FdaImplication,
  TherapeuticImplication,
} from 'app/store/AnnotationStore';
import {
  action,
  computed,
  IReactionDisposer,
  observable,
  reaction,
} from 'mobx';
import { Else, If, Then } from 'react-if';
import { Redirect, RouteComponentProps } from 'react-router';
import { Button, Col, Container, Row } from 'react-bootstrap';
import {
  addPromoterMutationLabel,
  getCancerTypeNameFromOncoTreeType,
  getCancerTypesName,
  getFdaImplicationsFromTags,
  getImplicationsFromTags,
  getPageTitle,
  isPromoterGenomicAlteration,
} from 'app/shared/utils/Utils';
import LoadingIndicator, {
  LoaderSize,
} from 'app/components/loadingIndicator/LoadingIndicator';
import autobind from 'autobind-decorator';
import BarChart from 'app/components/barChart/BarChart';
import { DefaultTooltip } from 'cbioportal-frontend-commons';
import {
  ANNOTATION_PAGE_TAB_KEYS,
  DEFAULT_GENE,
  EVIDENCE_TYPES,
  LEVEL_CLASSIFICATION,
  LEVEL_TYPES,
  ONCOGENIC_MUTATIONS,
  ONCOKB_NEWS_GROUP_SUBSCRIPTION_LINK,
  PAGE_ROUTE,
  REFERENCE_GENOME,
  TREATMENT_EVIDENCE_TYPES,
} from 'app/config/constants';
import { ClinicalVariant } from 'app/shared/api/generated/OncoKbPrivateAPI';
import {
  AlterationPageLink,
  getGenePageLink,
  getReferenceGenomeFromSearch,
  parseGenePagePath,
} from 'app/shared/utils/UrlUtils';
import AppStore from 'app/store/AppStore';
import { MskimpactLink } from 'app/components/MskimpactLink';
import WindowStore from 'app/store/WindowStore';
import { DataFilterType, onFilterOptionSelect } from 'react-mutation-mapper';
import { CANCER_TYPE_FILTER_ID } from 'app/components/oncokbMutationMapper/FilterUtils';
import { UnknownGeneAlert } from 'app/shared/alert/UnknownGeneAlert';
import WithSeparator from 'react-with-separator';
import { FeedbackIcon } from 'app/components/feedback/FeedbackIcon';
import { FeedbackType } from 'app/components/feedback/types';
import * as QueryString from 'query-string';
import { RouterStore } from 'mobx-react-router';
import { GenePageHashQueries } from 'app/shared/route/types';
import AlterationTableTabs from 'app/pages/annotationPage/AlterationTableTabs';
import { getGeneTypeSentence } from './GeneInfo';
import OncokbLollipopPlot from './OncokbLollipopPlot';
import { getUniqueFdaImplications } from 'app/pages/annotationPage/Utils';
import ShowHideText from 'app/shared/texts/ShowHideText';
import { AnnotationType } from 'app/pages/annotationPage/AnnotationPage';
import SummaryWithRefs from 'app/oncokb-frontend-commons/src/components/SummaryWithRefs';
import { upperFirst } from 'app/shared/utils/LodashUtils';
import { Helmet } from 'react-helmet-async';
import GeneAliasesDescription from 'app/shared/texts/GeneAliasesDescription';
import { COLOR_GREY, COLOR_SOMATIC } from 'app/config/theme';
import GeneticTypeTabs, {
  GENETIC_TYPE,
} from 'app/components/geneticTypeTabs/GeneticTypeTabs';
import AnnotatedAlterations from 'app/pages/annotationPage/AnnotatedAlterations';
import styles from './GenePage.module.scss';
import { LinkedInLink } from 'app/shared/links/SocialMediaLinks';
import StickyMiniNavBar, {
  StickyMiniNavBarContextProvider,
} from 'app/shared/nav/StickyMiniNavBar';
import MiniNavBarHeader from 'app/shared/nav/MiniNavBarHeader';
import { GenomicIndicatorTable } from 'app/pages/genePage/GenomicIndicatorTable';
import GeneticTypeTag from 'app/components/tag/GeneticTypeTag';
import { SomaticGermlineGeneInfoTiles } from 'app/shared/tiles/tile-utils';
import GeneAdditionalInfoSection from 'app/shared/sections/GeneAdditionalInfoSection';

interface MatchParams {
  hugoSymbol: string;
}

interface GenePageProps extends RouteComponentProps<MatchParams> {
  appStore: AppStore;
  windowStore: WindowStore;
  routing: RouterStore;
}

const NoContent: FunctionComponent<{
  geneticType: GENETIC_TYPE;
}> = props => {
  return (
    <div className={'my-5'}>
      <h4>
        There are no {props.geneticType} mutations annotated in this gene.
      </h4>
      <p>Data will be updated as new findings emerge.</p>
      <p className={'d-flex flex-column'}>
        <div>Don’t miss out on the latest data releases and new features.</div>
        <div>
          Follow us on <LinkedInLink /> or subscribe to our low-volume email
          list!
        </div>
      </p>
      <Button
        size={'lg'}
        onClick={() => window.open(ONCOKB_NEWS_GROUP_SUBSCRIPTION_LINK)}
      >
        Subscribe Now
      </Button>
    </div>
  );
};

@inject('appStore', 'windowStore', 'routing')
@observer
export default class SomaticGermlineGenePage extends React.Component<
  GenePageProps,
  any
> {
  @observable hugoSymbolQuery: string;
  @observable showGeneBackground: boolean;
  @observable showAdditionalGeneInfo = false;
  @observable showPrevalenceData = false;
  @observable selectedGeneticType: GENETIC_TYPE;
  @observable selectedTab: ANNOTATION_PAGE_TAB_KEYS;
  @observable defaultSelectedTab: ANNOTATION_PAGE_TAB_KEYS;
  @observable selectedAnnotatedReferenceGenome: REFERENCE_GENOME =
    REFERENCE_GENOME.GRCh37;

  private store: AnnotationStore;
  readonly reactions: IReactionDisposer[] = [];

  getAlterationsByLevelType(
    alterations: ClinicalVariant[],
    levelType: LEVEL_TYPES
  ) {
    return alterations.filter(alt => {
      return LEVEL_CLASSIFICATION[alt.level] === levelType;
    });
  }

  @computed
  get filteredTxAlterations() {
    if (this.store.filteredClinicalAlterations.length === 0) {
      return [];
    }
    return this.getAlterationsByLevelType(
      this.store.filteredClinicalAlterations,
      LEVEL_TYPES.TX
    );
  }

  @computed
  get tagTxImplications() {
    return getImplicationsFromTags(
      this.store.tags.result,
      TREATMENT_EVIDENCE_TYPES,
      this.store.hugoSymbol,
      true
    );
  }

  // Only genes whose GRCh37 and GRCh38 variants differ get the build dropdown.
  @computed
  get showAnnotatedReferenceGenomeDropdown() {
    return !!this.store.gene.result?.refgenomeVariantMismatch;
  }

  @computed
  get annotatedAlterations() {
    if (!this.showAnnotatedReferenceGenomeDropdown) {
      return this.store.filteredBiologicalAlterations;
    }
    return this.store.filteredBiologicalAlterations.filter(alteration =>
      alteration.variant.referenceGenomes?.includes(
        this.selectedAnnotatedReferenceGenome
      )
    );
  }

  @autobind
  @action
  updateAnnotatedReferenceGenome(event: React.ChangeEvent<HTMLSelectElement>) {
    this.selectedAnnotatedReferenceGenome = event.target
      .value as REFERENCE_GENOME;
  }

  getClinicalImplications(
    clinicalVariants: ClinicalVariant[]
  ): TherapeuticImplication[] {
    return clinicalVariants.reduce((acc, variant) => {
      const cancerTypeNames = variant.cancerTypes.map(cancerType =>
        getCancerTypeNameFromOncoTreeType(cancerType)
      );
      const excludedCancerTypeNames = variant.excludedCancerTypes.map(
        cancerType => getCancerTypeNameFromOncoTreeType(cancerType)
      );
      // Same name the table has always rendered, only promoter alterations
      // get the extra label. Keep the filterable/sortable name in sync with
      // what the table renders.
      const alterationName = isPromoterGenomicAlteration(
        this.store.hugoSymbol,
        variant.variant.alteration
      )
        ? addPromoterMutationLabel(variant.variant.name)
        : variant.variant.name;
      const alterationView = variant.variant.consequence ? (
        <AlterationPageLink
          key={variant.variant.name}
          hugoSymbol={this.store.hugoSymbol}
          alteration={{
            alteration: variant.variant.alteration,
            name: variant.variant.name,
          }}
          alterationRefGenomes={
            variant.variant.referenceGenomes as REFERENCE_GENOME[]
          }
          germline={this.store.germline}
        />
      ) : (
        <span>{alterationName}</span>
      );
      const cancerTypesName = getCancerTypesName(
        cancerTypeNames,
        excludedCancerTypeNames
      );
      const cancerTypesView = (
        <>
          <WithSeparator separator={', '}>
            {cancerTypeNames.map(cancerType =>
              variant.variant.consequence ? (
                <AlterationPageLink
                  key={`${variant.variant.name}-${cancerType}`}
                  hugoSymbol={this.store.hugoSymbol}
                  alteration={{
                    alteration: variant.variant.alteration,
                    name: variant.variant.name,
                  }}
                  alterationRefGenomes={
                    variant.variant.referenceGenomes as REFERENCE_GENOME[]
                  }
                  cancerType={cancerType}
                  germline={this.store.germline}
                >
                  {cancerType}
                </AlterationPageLink>
              ) : (
                <span>{cancerType}</span>
              )
            )}
          </WithSeparator>
          {excludedCancerTypeNames.length > 0 ? (
            <span> (excluding {excludedCancerTypeNames.join(', ')})</span>
          ) : (
            <></>
          )}
        </>
      );
      if (variant.drug.length > 0) {
        variant.drug.forEach(drug => {
          acc.push({
            level: variant.level,
            alterations: alterationName,
            alterationsView: alterationView,
            drugs: drug,
            cancerTypes: cancerTypesName,
            cancerTypesArray: cancerTypeNames,
            excludedCancerTypesArray: excludedCancerTypeNames,
            drugDescription: variant.drugDescription,
            cancerTypesView,
            citations: {
              abstracts: variant.drugAbstracts,
              pmids: variant.drugPmids,
            },
          });
        });
      } else {
        acc.push({
          level: variant.level,
          alterations: alterationName,
          alterationsView: alterationView,
          drugs: '',
          cancerTypes: cancerTypesName,
          cancerTypesArray: cancerTypeNames,
          excludedCancerTypesArray: excludedCancerTypeNames,
          drugDescription: variant.drugDescription,
          cancerTypesView,
          citations: {
            abstracts: variant.drugAbstracts,
            pmids: variant.drugPmids,
          },
        });
      }
      return acc;
    }, [] as TherapeuticImplication[]);
  }

  getFdaImplication(clinicalVariants: ClinicalVariant[]): FdaImplication[] {
    const fdaImplications: FdaImplication[] = [];
    clinicalVariants.forEach(clinicalVariant => {
      let variants: ClinicalVariant[] = [clinicalVariant];
      // we want to link all oncogenic mutations with Oncogenic Mutations clinical variant
      if (clinicalVariant.variant.name === ONCOGENIC_MUTATIONS) {
        variants = this.store.oncogenicBiologicalVariants.map(
          biologicalVariant => ({
            ...clinicalVariant,
            variant: biologicalVariant.variant,
          })
        );
      }
      variants.forEach(variant => {
        const ctNames = variant.cancerTypes.map(ct =>
          getCancerTypeNameFromOncoTreeType(ct)
        );
        const excludedCtNames = variant.excludedCancerTypes.map(ct =>
          getCancerTypeNameFromOncoTreeType(ct)
        );
        fdaImplications.push({
          level: variant.fdaLevel,
          alteration: variant.variant,
          alterationView: (
            <AlterationPageLink
              key={`${variant.variant.name}`}
              hugoSymbol={this.store.hugoSymbol}
              alteration={{
                alteration: variant.variant.alteration,
                name: variant.variant.name,
              }}
              hashQueries={{
                tab: ANNOTATION_PAGE_TAB_KEYS.FDA,
              }}
              germline={this.store.germline}
            >
              {variant.variant.name}
            </AlterationPageLink>
          ),
          cancerType: getCancerTypesName(ctNames, excludedCtNames),
          cancerTypeView: (
            <>
              <WithSeparator separator={', '}>
                {ctNames.map(cancerType => (
                  <AlterationPageLink
                    key={`${variant.variant.name}-${cancerType}`}
                    hugoSymbol={this.store.hugoSymbol}
                    alteration={{
                      alteration: variant.variant.alteration,
                      name: variant.variant.name,
                    }}
                    alterationRefGenomes={
                      variant.variant.referenceGenomes as REFERENCE_GENOME[]
                    }
                    cancerType={cancerType}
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
          ),
        });
      });
    });
    return getUniqueFdaImplications(fdaImplications);
  }

  @computed
  get filteredDxAlterations() {
    if (this.store.filteredClinicalAlterations.length === 0) {
      return [];
    }
    return this.getAlterationsByLevelType(
      this.store.filteredClinicalAlterations,
      LEVEL_TYPES.DX
    );
  }

  @computed
  get tagDxImplications() {
    return getImplicationsFromTags(
      this.store.tags.result,
      [EVIDENCE_TYPES.DIAGNOSTIC_IMPLICATION],
      this.store.hugoSymbol,
      true
    );
  }

  @computed
  get filteredPxAlterations() {
    if (this.store.filteredClinicalAlterations.length === 0) {
      return [];
    }
    return this.getAlterationsByLevelType(
      this.store.filteredClinicalAlterations,
      LEVEL_TYPES.PX
    );
  }

  @computed
  get tagPxImplications() {
    return getImplicationsFromTags(
      this.store.tags.result,
      [EVIDENCE_TYPES.PROGNOSTIC_IMPLICATION],
      this.store.hugoSymbol,
      true
    );
  }

  @computed
  get tagFdaImplications() {
    return getFdaImplicationsFromTags(
      this.store.tags.result,
      this.store.hugoSymbol,
      true
    );
  }

  @computed
  get hasClinicalImplications() {
    return (
      this.filteredTxAlterations.length > 0 ||
      this.filteredDxAlterations.length > 0 ||
      this.filteredPxAlterations.length > 0 ||
      this.tagTxImplications.length > 0 ||
      this.tagDxImplications.length > 0 ||
      this.tagPxImplications.length > 0
    );
  }

  @computed
  get hasContent() {
    return (
      this.hasClinicalImplications ||
      this.store.genomicIndicators.result.length > 0 ||
      this.store.filteredBiologicalAlterations.length > 0
    );
  }

  constructor(props: any) {
    super(props);

    const initialGenePagePath = parseGenePagePath(window.location.pathname);
    this.selectedGeneticType =
      initialGenePagePath.geneticType ?? GENETIC_TYPE.SOMATIC;

    this.hugoSymbolQuery = props.match.params
      ? props.match.params.hugoSymbol
      : undefined;

    this.store = new AnnotationStore({
      type: AnnotationType.GENE,
      germline: this.selectedGeneticType === GENETIC_TYPE.GERMLINE,
      hugoSymbolQuery: this.hugoSymbolQuery,
    });

    const queryStringsHash = QueryString.parse(
      window.location.hash
    ) as GenePageHashQueries;
    if (queryStringsHash.tab) {
      this.selectedTab = queryStringsHash.tab;
    }

    this.props.appStore.toFdaRecognizedContent = false;
    this.reactions.push(
      reaction(
        () => this.defaultShowGeneBackground,
        defaultShowGeneBackground => {
          if (
            this.showGeneBackground === undefined &&
            defaultShowGeneBackground !== undefined
          ) {
            this.showGeneBackground = defaultShowGeneBackground;
          }
        }
      ),
      reaction(
        () => [props.routing.location.search],
        ([search]) => {
          const referenceGenome = getReferenceGenomeFromSearch(search);
          if (referenceGenome) {
            this.store.referenceGenomeQuery = referenceGenome;
          }
        },
        { fireImmediately: true }
      ),
      reaction(
        () => [props.routing.location.hash],
        ([hash]) => {
          const genePagePath = parseGenePagePath(window.location.pathname);
          if (genePagePath.geneticType) {
            this.selectedGeneticType = genePagePath.geneticType;
          }
          const queryStrings = QueryString.parse(hash) as GenePageHashQueries;
          if (queryStrings.tab) {
            this.defaultSelectedTab = queryStrings.tab;
            if (queryStrings.tab === ANNOTATION_PAGE_TAB_KEYS.FDA) {
              this.props.appStore.inFdaRecognizedContent = true;
            }
          }
        },
        true
      ),
      reaction(
        () => [this.selectedGeneticType],
        ([newGeneticType]) => {
          this.store = new AnnotationStore({
            type: AnnotationType.GENE,
            germline: newGeneticType === GENETIC_TYPE.GERMLINE,
            hugoSymbolQuery: this.hugoSymbolQuery,
          });
          this.selectedAnnotatedReferenceGenome = REFERENCE_GENOME.GRCh37;
        },
        true
      )
    );
  }

  componentDidUpdate(prevProps: any) {
    if (
      this.props.match.params.hugoSymbol !== prevProps.match.params.hugoSymbol
    ) {
      this.hugoSymbolQuery = this.props.match.params.hugoSymbol;
      this.store.hugoSymbolQuery = this.hugoSymbolQuery;
    }
  }

  @autobind
  @action
  toggleGeneBackground() {
    this.showGeneBackground = !this.showGeneBackground;
  }

  @autobind
  @action
  toggleAdditionalGeneInfo() {
    this.showAdditionalGeneInfo = !this.showAdditionalGeneInfo;
  }

  @autobind
  @action
  onChangeTab(
    selectedTab: ANNOTATION_PAGE_TAB_KEYS,
    newTabKey: ANNOTATION_PAGE_TAB_KEYS
  ) {
    if (newTabKey === ANNOTATION_PAGE_TAB_KEYS.FDA) {
      this.props.appStore.inFdaRecognizedContent = true;
    }
    if (
      selectedTab === ANNOTATION_PAGE_TAB_KEYS.FDA &&
      newTabKey !== ANNOTATION_PAGE_TAB_KEYS.FDA
    ) {
      this.props.appStore.showFdaModal = true;
    }
    const newHash: GenePageHashQueries = { tab: newTabKey };
    window.location.hash = QueryString.stringify(newHash);
  }

  @computed
  get pageShouldBeRendered() {
    return (
      this.store.geneNumber.isComplete &&
      this.store.gene.isComplete &&
      this.store.clinicalAlterations.isComplete &&
      this.store.biologicalAlterations.isComplete
    );
  }

  @computed
  get genePanelClass() {
    if (this.store.barChartData.length > 0) {
      return {
        xl: 8,
        lg: 8,
        xs: 12,
      };
    } else {
      return {
        xl: 12,
        lg: 12,
        xs: 12,
      };
    }
  }

  @computed
  get isGermline() {
    return this.selectedGeneticType === 'germline';
  }

  @computed
  get defaultShowGeneBackground() {
    if (this.store.biologicalAlterations.isComplete) {
      return this.store.biologicalAlterations.result.length === 0;
    } else {
      return undefined;
    }
  }

  componentWillUnmount(): void {
    for (const reactionItem of this.reactions) {
      reactionItem();
    }
    this.store.destroy();
  }

  render() {
    return (
      <div className="view-wrapper">
        <Helmet>
          <title>{getPageTitle(`${this.store.hugoSymbol}`)}</title>
          <meta name="description" content={this.store.geneSummary.result} />
          <link
            id="canonical"
            rel="canonical"
            href={getGenePageLink({
              hugoSymbol: this.store.hugoSymbol,
              withProtocolHostPrefix: true,
            })}
          />
        </Helmet>
        <If condition={!!this.hugoSymbolQuery}>
          <Then>
            <If condition={this.store.gene.isComplete}>
              <Then>
                {this.store.gene.isError ||
                this.store.gene.result === DEFAULT_GENE ? (
                  <Container>
                    <Row className="justify-content-center">
                      <Col md={11}>
                        <UnknownGeneAlert />
                      </Col>
                    </Row>
                  </Container>
                ) : (
                  <If condition={this.pageShouldBeRendered}>
                    <Then>
                      <Container>
                        <Row className={`justify-content-center`}>
                          <Col md={11}>
                            <div>
                              <span className={'h2'}>
                                {this.store.hugoSymbol}
                              </span>
                              {this.store.gene.result.geneAliases.length >
                                0 && (
                                <GeneAliasesDescription
                                  geneAliases={
                                    this.store.gene.result.geneAliases
                                  }
                                  className={'ml-2'}
                                  style={{ color: COLOR_GREY }}
                                />
                              )}
                              <span className={'ml-2'}>
                                <FeedbackIcon
                                  feedback={{
                                    type: FeedbackType.ANNOTATION,
                                    annotation: {
                                      gene: this.store.hugoSymbol,
                                    },
                                  }}
                                  appStore={this.props.appStore}
                                />
                              </span>
                            </div>
                            <h5 className={'mt-2'}>
                              {getGeneTypeSentence(
                                this.store.gene.result.geneType
                              )}
                            </h5>
                            <GeneAdditionalInfoSection
                              gene={this.store.gene.result}
                              ensemblGenes={this.store.ensemblGenes.result}
                              show={this.showAdditionalGeneInfo}
                              onToggle={this.toggleAdditionalGeneInfo}
                            />
                            {this.store.geneSummary.result && (
                              <div className="mt-2">
                                <SummaryWithRefs
                                  content={this.store.geneSummary.result}
                                  type="linkout"
                                />
                                <ShowHideText
                                  className={'text-nowrap mt-2'}
                                  show={this.showGeneBackground}
                                  title={`${this.store.hugoSymbol} background`}
                                  content={''}
                                  onClick={this.toggleGeneBackground}
                                />
                              </div>
                            )}
                            {this.showGeneBackground && (
                              <div className={'mt-2'}>
                                <SummaryWithRefs
                                  content={this.store.geneBackground.result}
                                  type="linkout"
                                />
                              </div>
                            )}
                          </Col>
                        </Row>
                        <Row className={'justify-content-center'}>
                          <Col md={11}>
                            <GeneticTypeTabs
                              onChange={(status: GENETIC_TYPE) => {
                                this.selectedGeneticType = status;
                                const referenceGenome = getReferenceGenomeFromSearch(
                                  this.props.routing.location.search
                                );
                                this.props.routing.history.push(
                                  getGenePageLink({
                                    hugoSymbol: this.hugoSymbolQuery,
                                    germline:
                                      this.selectedGeneticType ===
                                      GENETIC_TYPE.GERMLINE,
                                    searchQueries: referenceGenome
                                      ? { refGenome: referenceGenome }
                                      : undefined,
                                  })
                                );
                              }}
                              routing={this.props.routing}
                              hugoSymbol={this.store.hugoSymbol}
                              geneticType={this.selectedGeneticType}
                            />
                          </Col>
                        </Row>
                      </Container>
                      <StickyMiniNavBarContextProvider>
                        {this.hasContent && (
                          <StickyMiniNavBar
                            title={
                              <span className={'d-flex align-items-center'}>
                                <span>{this.store.hugoSymbol}</span>
                                <GeneticTypeTag
                                  className={'ml-2'}
                                  isGermline={this.store.germline}
                                />
                              </span>
                            }
                          />
                        )}
                        <Container>
                          <Row className={`justify-content-center`}>
                            <Col md={11}>
                              {!this.hasContent && (
                                <NoContent
                                  geneticType={this.selectedGeneticType}
                                />
                              )}
                              {this.hasContent && (
                                <>
                                  <MiniNavBarHeader
                                    id="gene-overview"
                                    showOnPage={false}
                                  >
                                    Gene Overview
                                  </MiniNavBarHeader>
                                  <SomaticGermlineGeneInfoTiles
                                    isGermline={this.isGermline}
                                    pathogenicities={
                                      this.store.uniqPathogenicity
                                    }
                                    oncogenicities={this.store.uniqOncogenicity}
                                    mutationEffects={
                                      this.store.uniqMutationEffect
                                    }
                                    geneNumber={this.store.geneNumber.result}
                                  />
                                  <If
                                    condition={
                                      // An entrezGeneId of -2 is used for "Other Biomarkers",
                                      // which has no prevalence data to plot.
                                      this.store.gene.result.entrezGeneId !==
                                        -2 &&
                                      this.store.mutationMapperDataPortal.result
                                        .length > 0 &&
                                      !this.isGermline
                                    }
                                  >
                                    <div className={'d-flex flex-column mt-2'}>
                                      <ShowHideText
                                        show={this.showPrevalenceData}
                                        content={<></>}
                                        title={'prevalence data'}
                                        onClick={() =>
                                          (this.showPrevalenceData = !this
                                            .showPrevalenceData)
                                        }
                                      />
                                      {this.showPrevalenceData && (
                                        <Row className={'mt-5'}>
                                          <Col
                                            xl={this.genePanelClass.xl}
                                            lg={this.genePanelClass.lg}
                                            xs={this.genePanelClass.xs}
                                          >
                                            <h6>
                                              Annotated Mutations in{' '}
                                              <MskimpactLink />
                                            </h6>
                                            <OncokbLollipopPlot
                                              store={this.store}
                                              windowStore={
                                                this.props.windowStore
                                              }
                                              showPlotControlsOnHover={true}
                                            />
                                          </Col>
                                          {this.store.barChartData.length >
                                          0 ? (
                                            <Col
                                              xl={12 - this.genePanelClass.xl}
                                              lg={12 - this.genePanelClass.lg}
                                              xs={12 - this.genePanelClass.xs}
                                              className={
                                                'd-flex flex-column align-items-center'
                                              }
                                            >
                                              <h6>
                                                Cancer Types with{' '}
                                                {this.store.hugoSymbol}{' '}
                                                Mutations
                                                <DefaultTooltip
                                                  overlay={() => (
                                                    <div
                                                      style={{ maxWidth: 300 }}
                                                    >
                                                      Currently, the mutation
                                                      frequency does not take
                                                      into account copy number
                                                      changes, chromosomal
                                                      translocations or cancer
                                                      types with fewer than 50
                                                      samples in{' '}
                                                      <MskimpactLink />
                                                    </div>
                                                  )}
                                                >
                                                  <i className="fa fa-question-circle-o ml-2" />
                                                </DefaultTooltip>
                                              </h6>
                                              <BarChart
                                                data={this.store.barChartData}
                                                height={300}
                                                filters={
                                                  this.store.selectedCancerTypes
                                                }
                                                windowStore={
                                                  this.props.windowStore
                                                }
                                                onUserSelection={selectedCancerTypes =>
                                                  this.store
                                                    .mutationMapperStore &&
                                                  this.store.mutationMapperStore
                                                    .result
                                                    ? onFilterOptionSelect(
                                                        selectedCancerTypes,
                                                        false,
                                                        this.store
                                                          .mutationMapperStore
                                                          .result.dataStore,
                                                        DataFilterType.CANCER_TYPE,
                                                        CANCER_TYPE_FILTER_ID
                                                      )
                                                    : undefined
                                                }
                                              />
                                            </Col>
                                          ) : null}
                                        </Row>
                                      )}
                                    </div>
                                  </If>
                                  {this.isGermline && (
                                    <>
                                      <MiniNavBarHeader id="genomic-indicators">
                                        Genomic Indicators
                                      </MiniNavBarHeader>
                                      <GenomicIndicatorTable
                                        data={
                                          this.store.genomicIndicators.result
                                        }
                                        isPending={
                                          this.store.genomicIndicators.isPending
                                        }
                                      />
                                    </>
                                  )}
                                  {this.hasClinicalImplications && (
                                    <>
                                      <MiniNavBarHeader id="clinical-implications">
                                        Clinical Implications
                                      </MiniNavBarHeader>
                                      <AlterationTableTabs
                                        selectedTab={this.defaultSelectedTab}
                                        hugoSymbol={this.store.hugoSymbol}
                                        biological={[]}
                                        tx={[
                                          ...this.tagTxImplications,
                                          ...this.getClinicalImplications(
                                            this.filteredTxAlterations
                                          ),
                                        ]}
                                        dx={[
                                          ...this.tagDxImplications,
                                          ...this.getClinicalImplications(
                                            this.filteredDxAlterations
                                          ),
                                        ]}
                                        px={[
                                          ...this.tagPxImplications,
                                          ...this.getClinicalImplications(
                                            this.filteredPxAlterations
                                          ),
                                        ]}
                                        fda={[
                                          ...this.tagFdaImplications,
                                          ...this.getFdaImplication(
                                            this.filteredTxAlterations
                                          ),
                                        ]}
                                        hideFda={this.isGermline}
                                        onChangeTab={this.onChangeTab}
                                      />
                                    </>
                                  )}
                                  {this.store.filteredBiologicalAlterations
                                    .length > 0 && (
                                    <>
                                      <MiniNavBarHeader
                                        id="annotated"
                                        addon={
                                          this
                                            .showAnnotatedReferenceGenomeDropdown && (
                                            <select
                                              className="custom-select custom-select-sm w-auto ml-3"
                                              style={{
                                                height: 'auto',
                                                fontSize: '0.75rem',
                                                padding:
                                                  '0.125rem 1.25rem 0.125rem 0.375rem',
                                                backgroundPosition:
                                                  'right 0.375rem center',
                                              }}
                                              value={
                                                this
                                                  .selectedAnnotatedReferenceGenome
                                              }
                                              onChange={
                                                this
                                                  .updateAnnotatedReferenceGenome
                                              }
                                              aria-label="Reference genome"
                                            >
                                              {Object.values(
                                                REFERENCE_GENOME
                                              ).map(referenceGenome => (
                                                <option
                                                  key={referenceGenome}
                                                  value={referenceGenome}
                                                >
                                                  {referenceGenome}
                                                </option>
                                              ))}
                                            </select>
                                          )
                                        }
                                      >
                                        Annotated{' '}
                                        {this.isGermline
                                          ? 'Variants'
                                          : 'Alterations'}
                                      </MiniNavBarHeader>
                                      <AnnotatedAlterations
                                        germline={this.isGermline}
                                        hugoSymbol={this.store.hugoSymbol}
                                        alterations={this.annotatedAlterations}
                                        referenceGenome={
                                          this
                                            .showAnnotatedReferenceGenomeDropdown
                                            ? this
                                                .selectedAnnotatedReferenceGenome
                                            : undefined
                                        }
                                        isLargeScreen={
                                          this.props.windowStore.isLargeScreen
                                        }
                                      />
                                    </>
                                  )}
                                </>
                              )}
                            </Col>
                          </Row>
                        </Container>
                      </StickyMiniNavBarContextProvider>
                    </Then>
                    <Else>
                      <LoadingIndicator
                        size={LoaderSize.LARGE}
                        center={true}
                        isLoading
                      />
                    </Else>
                  </If>
                )}
              </Then>
              <Else>
                <LoadingIndicator
                  size={LoaderSize.LARGE}
                  center={true}
                  isLoading={this.store.gene.isPending}
                />
              </Else>
            </If>
          </Then>
          <Else>
            <Redirect to={PAGE_ROUTE.HOME} />
          </Else>
        </If>
      </div>
    );
  }
}
