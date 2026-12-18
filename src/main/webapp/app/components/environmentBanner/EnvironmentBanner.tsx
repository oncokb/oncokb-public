import React, { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { getNonProductionEnvironment } from 'app/shared/utils/UrlUtils';
import { ONCOKB_TM } from 'app/config/constants';
import styles from './styles.module.scss';

// Added to <html> while the banner shows. The stylesheet uses it to set
// --environment-banner-height, which layout.scss adds to the top offset of
// elements that sit below the sticky header.
const HTML_CLASS = 'has-environment-banner';

const PRODUCTION_URL = 'https://www.oncokb.org';

type EnvironmentBannerProps = {
  // Defaults to the current page's hostname; overridable for tests.
  hostname?: string;
};

/**
 * Always-visible strip that marks beta, preview and staging deployments so they are
 * not mistaken for production. It renders inside the sticky header, so it
 * stays on screen while scrolling, and it cannot be dismissed. It also
 * prefixes the browser tab title with the environment name.
 */
export default function EnvironmentBanner({
  hostname = window.location.hostname,
}: EnvironmentBannerProps) {
  const environment = getNonProductionEnvironment(hostname);

  useEffect(() => {
    if (!environment) {
      return;
    }
    document.documentElement.classList.add(HTML_CLASS);
    return () => document.documentElement.classList.remove(HTML_CLASS);
  }, [environment]);

  if (!environment) {
    return null;
  }

  const label = environment.toUpperCase();
  return (
    <>
      <Helmet
        titleTemplate={`[${label}] %s`}
        defaultTitle={`[${label}] ${ONCOKB_TM}`}
      />
      <div
        className={styles.banner}
        role="status"
        data-testid="environment-banner"
      >
        <span className={styles.text}>
          You are viewing the <b>{label}</b> environment.
        </span>
      </div>
    </>
  );
}
