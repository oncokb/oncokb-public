import puppeteer from 'puppeteer';
import fs from 'fs';

const DATA_DIR = './screenshot-test/data/';
const CLIENT_URL = 'http://localhost:9000/';
const SERVER_URL = 'http://localhost:9095/';

const VIEW_PORT_1080 = {
  width: 1920,
  height: 1080,
  deviceScaleFactor: 1,
};
const WAITING_TIME = 2000;
const LONG_WAITING_TIME = 10000;
const LATEST_SNAPSHOTS_DIR = './screenshot-test/__latest_snapshots__/';
const browserConfig = {
  // Docker requires --no-sandbox to be able to run the tests
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
  ignoreHTTPSErrors: true,
  dumpio: false,
};

// Shared API response data
const apiAccount = fs.readFileSync(`${DATA_DIR}api-account.json`).toString();
const apiAccountNoRoleApiAndRequested = fs.readFileSync(`${DATA_DIR}api-account-no-role-api-and-requested.json`).toString();
const apiAccountNoRoleApiAndNotRequested = fs.readFileSync(`${DATA_DIR}api-account-no-role-api-and-not-requested.json`).toString();
const apiV1Info = fs.readFileSync(`${DATA_DIR}api-v1-info.json`).toString();
const numbersLevels = fs
  .readFileSync(`${DATA_DIR}private-utils-numbers-levels.json`)
  .toString();
const numbersMain = fs
  .readFileSync(`${DATA_DIR}private-utils-numbers-main.json`)
  .toString();
const geneList = fs
  .readFileSync(`${DATA_DIR}utils-cancerGeneList.json`)
  .toString();
const allCuratedGenes = fs
  .readFileSync(`${DATA_DIR}utils-allCuratedGenes.json`)
  .toString();
const evidenceLevelsSomatic = fs
  .readFileSync(`${DATA_DIR}private-utils-evidences-levels-somatic.json`)
  .toString();
const evidenceLevelsGermline = fs
  .readFileSync(`${DATA_DIR}private-utils-evidences-levels-germline.json`)
  .toString();
const tumorTypes = fs
  .readFileSync(`${DATA_DIR}private-utils-tumorTypes.json`)
  .toString();
const registeredUsers = JSON.parse(
  fs.readFileSync(`${DATA_DIR}api-users-size.json`).toString()
);
const registeredUsersResponse = JSON.stringify({
  totalCount: registeredUsers.length,
  users: registeredUsers,
});
const userSize = JSON.stringify(registeredUsers);
const userDetails = fs
  .readFileSync(`${DATA_DIR}api-users-details.json`)
  .toString();
const companyUserDetails = fs
  .readFileSync(`${DATA_DIR}api-company-user-details.json`)
  .toString();
const companyUsers = fs
  .readFileSync(`${DATA_DIR}api-company-users.json`)
  .toString();
const companies = fs.readFileSync(`${DATA_DIR}api-companies.json`).toString();
const companyDetails = fs
  .readFileSync(`${DATA_DIR}api-company-details.json`)
  .toString();
const usageUsersOverview = fs
  .readFileSync(`${DATA_DIR}api-usage-summary-users.json`)
  .toString();
const usageResourcesOverview = fs
  .readFileSync(`${DATA_DIR}api-usage-summary-resources.json`)
  .toString();
const usageRegistrationsOverview = fs
  .readFileSync(`${DATA_DIR}api-usage-summary-registrations.json`)
  .toString();
const usageUserDetail = fs
  .readFileSync(`${DATA_DIR}api-usage-users-2021.json`)
  .toString();
const usageResourceDetail = fs
  .readFileSync(`${DATA_DIR}api-usage-resources-example.json`)
  .toString();
const usageResourceName = JSON.stringify({
  resourceId: 101,
  resource: '/api/v1/example',
});
const gracePeriodBlacklist = fs
  .readFileSync(`${DATA_DIR}api-register-grace-period-blacklist.json`)
  .toString();

const accountEmailSubscriptions = JSON.stringify([
  { groupId: 2001, audience: 'DEVELOPERS', subscribed: true },
  { groupId: 2002, audience: 'SCIENTIFIC_NEWS', subscribed: true },
]);

const sendEmailsPageResponse = JSON.stringify({
  users: [
    {
      login: 'admin',
      email: 'admin@example.org',
      firstName: 'Admin',
      lastName: 'User',
      activated: true,
      licenseType: 'ACADEMIC',
      admin: true,
    },
    {
      login: 'user',
      email: 'user@example.org',
      firstName: 'Regular',
      lastName: 'User',
      activated: true,
      licenseType: 'COMMERCIAL',
      admin: false,
    },
  ],
  mailTypes: [
    { mailType: 'ACTIVATION', description: 'Activation' },
    { mailType: 'APPROVAL', description: 'Approval' },
    { mailType: 'BULK_CUSTOM', description: 'Bulk email - custom audience' },
    {
      mailType: 'BULK_DEVELOPERS',
      description: 'Bulk email - developers audience',
    },
  ],
});

const sentHistoryResponse = JSON.stringify([
  {
    id: 1,
    mailType: 'ACTIVATION',
    sentDate: '2026-07-20T12:00:00Z',
    sentFrom: 'registration@oncokb.org',
    sentBy: 'admin',
  },
]);

// # Fix the time to expiration date.
function updateTokenExpirationDate(current) {
  let today = new Date();
  today.setDate(today.getDate() + 100);
  current.forEach(token => {
    token.expiration = today.toISOString();
  });
  return current;
}
let apiAccountToken = fs
  .readFileSync(`${DATA_DIR}api-account-token.json`)
  .toString();
apiAccountToken = JSON.stringify(
  updateTokenExpirationDate(JSON.parse(apiAccountToken))
);
let userToken = fs.readFileSync(`${DATA_DIR}api-users-tokens.json`).toString();
userToken = JSON.stringify(updateTokenExpirationDate(JSON.parse(userToken)));
let companyUserToken = fs
  .readFileSync(`${DATA_DIR}api-company-user-tokens.json`)
  .toString();
companyUserToken = JSON.stringify(
  updateTokenExpirationDate(JSON.parse(companyUserToken))
);

function getScreenshotConfig(name) {
  return {
    path: `${LATEST_SNAPSHOTS_DIR}${name}-snap.png`,
    fullPage: true,
  };
}

async function resetRegistrationCookies(page) {
  if (!page || page.isClosed()) {
    return;
  }
  try {
    await page.evaluate(() => {
      document.cookie = 'page_visit_count=0; Path=/; Max-Age=2592000; SameSite=Lax';
      document.cookie = 'registration_hover_count=0; Path=/; Max-Age=2592000; SameSite=Lax';
    });
  } catch (_error) {
    // Ignore cleanup errors so they do not mask screenshot assertion failures.
  }
}

if (!fs.existsSync(LATEST_SNAPSHOTS_DIR)) {
  fs.mkdirSync(LATEST_SNAPSHOTS_DIR);
}

function getMockResponse(url) {
  if (
    url.startsWith(`${SERVER_URL}api/users/registered`) ||
    url.startsWith(`${CLIENT_URL}api/users/registered`) ||
    url.includes('/api/users/registered')
  ) {
    return {
      status: 200,
      contentType: 'application/json',
      body: registeredUsersResponse,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/mails/send-emails-page`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: sendEmailsPageResponse,
      headers: {
        'x-total-count': '2',
      },
    };
  }

  if (url.startsWith(`${SERVER_URL}api/mails/sent-history`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: sentHistoryResponse,
      headers: {
        'x-total-count': '1',
      },
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/summary/users`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageUsersOverview,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/summary/resources`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageResourcesOverview,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/users/2021`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageUserDetail,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/users/3`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageUserDetail,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/users/4`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageUserDetail,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/resources/101`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageResourceName,
    };
  }

  if (url.startsWith(`${SERVER_URL}api/usage/resources`)) {
    return {
      status: 200,
      contentType: 'application/json',
      body: usageResourceDetail,
    };
  }

  let res = undefined;
  switch (url) {
    case `${SERVER_URL}api/account`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiAccount,
      };
      break;
    case `${SERVER_URL}api/account/tokens`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiAccountToken,
      };
      break;
    case `${SERVER_URL}api/account/email-subscriptions`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: accountEmailSubscriptions,
      };
      break;
    case `${SERVER_URL}api/v1/info`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiV1Info,
      };
      break;
    case `${SERVER_URL}api/register/grace-period-blacklist`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: gracePeriodBlacklist,
      };
      break;
    case `${SERVER_URL}api/private/utils/numbers/main/`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: numbersMain,
      };
      break;
    case `${SERVER_URL}api/private/utils/numbers/levels/`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: numbersLevels,
      };
      break;
    case `${SERVER_URL}api/v1/utils/cancerGeneList`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: geneList,
      };
      break;
    case `${SERVER_URL}api/v1/utils/allCuratedGenes`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: allCuratedGenes,
      };
      break;
    case `${SERVER_URL}api/private/utils/evidences/levels?germline=false`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: evidenceLevelsSomatic,
      };
      break;
    case `${SERVER_URL}api/private/utils/evidences/levels?germline=true`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: evidenceLevelsGermline,
      };
      break;
    case `${SERVER_URL}api/private/utils/tumorTypes`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: tumorTypes,
      };
      break;
    case `${SERVER_URL}api/v1/genes/lookup`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: '[]',
      };
      break;
    case `${SERVER_URL}api/users`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: userSize,
      };
      break;
    case `${SERVER_URL}api/users/admin`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: userDetails,
      };
      break;
    case `${SERVER_URL}api/users/user`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: companyUserDetails,
      };
      break;
    case `${SERVER_URL}api/users/tokens`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: '[]',
      };
      break;
    case `${SERVER_URL}api/companies`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: companies,
      };
      break;
    case `${SERVER_URL}api/companies/1`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: companyDetails,
      };
      break;
    case `${SERVER_URL}api/companies/service-account/token`:
    case `${SERVER_URL}api/companies/1/service-account/token`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: companyUserToken,
      };
      break;
    case `${SERVER_URL}api/users/non-company-emails`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: '[]',
      };
      break;
    case `${SERVER_URL}api/companies/1/users`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: companyUsers,
      };
      break;
    case `${SERVER_URL}api/users/admin/tokens`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: userToken,
      };
      break;
    case `${SERVER_URL}api/users/user/tokens`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: companyUserToken,
      };
      break;
    case `${SERVER_URL}api/usage/summary/registrations`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: usageRegistrationsOverview,
      };
      break;
    case `${SERVER_URL}api/private/search/variants/biological?hugoSymbol=`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: '[]',
      };
      break;
    case `${SERVER_URL}api/mails/users/bulk`:
      res = {
        status: 200,
        contentType: 'text/plain',
        body: 'Queued 2 emails.',
      };
      break;
    case `${SERVER_URL}api/private/utils/fdaAlterations?hugoSymbol=`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: '[]',
      };
      break;
    default:
      res = undefined;
  }
  return res;
}

function getMockResponseNoRoleApiAndRequested(url) {
  let res = undefined;
  switch (url) {
    case `${SERVER_URL}api/account`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiAccountNoRoleApiAndRequested,
      };
      break;
    case `${SERVER_URL}api/v1/info`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiV1Info,
      };
      break;
    case `${SERVER_URL}api/account/email-subscriptions`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: accountEmailSubscriptions,
      };
      break;
    default:
      res = undefined;
  }
  return res;
}

function getMockResponseNoRoleApiAndNotRequested(url) {
  let res = undefined;
  switch (url) {
    case `${SERVER_URL}api/account`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiAccountNoRoleApiAndNotRequested,
      };
      break;
    case `${SERVER_URL}api/v1/info`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: apiV1Info,
      };
      break;
    case `${SERVER_URL}api/account/email-subscriptions`:
      res = {
        status: 200,
        contentType: 'application/json',
        body: accountEmailSubscriptions,
      };
      break;
    default:
      res = undefined;
  }
  return res;
}

describe('Tests without ROLE_API and requested', () => {
  let browser;
  let page;

  beforeAll(async () => {
    browser = await puppeteer.launch(browserConfig);
    page = await browser.newPage();
    await page.setRequestInterception(true); // Handle UnhandledPromiseRejectionWarning: Error: Request Interception is not enabled!
    page.on('request', request => {
      let url = request.url();
      if (getMockResponseNoRoleApiAndRequested(url) !== undefined) {
        request.respond(getMockResponseNoRoleApiAndRequested(url));
      } else request.continue();
    });
    await page.goto(`${CLIENT_URL}`);
    await page.setViewport(VIEW_PORT_1080);
    await page.evaluate(() => {
      localStorage.setItem('localdev', 'true');
      localStorage.setItem('disablebanner', 'true');
      localStorage.setItem(
        'oncokb-user-token',
        'oncokb-public-demo-admin-token'
      );
    });
  });

  afterEach(async () => {
    await resetRegistrationCookies(page);
  });

  it('Account Settings Page', async () => {
    await page.goto(`${CLIENT_URL}account/settings`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Account Settings Page without ROLE_API and requested')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Account Settings Page without ROLE_API and requested',
    });
  });

  afterAll(async () => {
    await browser.close();
  });
});

describe('Tests without ROLE_API and not requested', () => {
  let browser;
  let page;

  beforeAll(async () => {
    browser = await puppeteer.launch(browserConfig);
    page = await browser.newPage();
    await page.setRequestInterception(true); // Handle UnhandledPromiseRejectionWarning: Error: Request Interception is not enabled!
    page.on('request', request => {
      let url = request.url();
      if (getMockResponseNoRoleApiAndNotRequested(url) !== undefined) {
        request.respond(getMockResponseNoRoleApiAndNotRequested(url));
      } else request.continue();
    });
    await page.goto(`${CLIENT_URL}`);
    await page.setViewport(VIEW_PORT_1080);
    await page.evaluate(() => {
      localStorage.setItem('localdev', 'true');
      localStorage.setItem('disablebanner', 'true');
      localStorage.setItem(
        'oncokb-user-token',
        'oncokb-public-demo-admin-token'
      );
    });
  });

  afterEach(async () => {
    await resetRegistrationCookies(page);
  });

  it('Account Settings Page', async () => {
    await page.goto(`${CLIENT_URL}account/settings`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Account Settings Page without ROLE_API and not requested')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Account Settings Page without ROLE_API and not requested',
    });
  });

  afterAll(async () => {
    await browser.close();
  });
});

describe('Tests with login', () => {
  let browser;
  let page;

  beforeAll(async () => {
    browser = await puppeteer.launch(browserConfig);
    page = await browser.newPage();
    await page.setRequestInterception(true); // Handle UnhandledPromiseRejectionWarning: Error: Request Interception is not enabled!
    page.on('request', request => {
      let url = request.url();
      if (getMockResponse(url) !== undefined) {
        request.respond(getMockResponse(url));
      } else request.continue();
    });
    await page.goto(`${CLIENT_URL}`);
    await page.setViewport(VIEW_PORT_1080);
    await page.evaluate(() => {
      localStorage.setItem('localdev', 'true');
      localStorage.setItem('disablebanner', 'true');
      localStorage.setItem(
        'oncokb-user-token',
        'oncokb-public-demo-admin-token'
      );
    });
  });

  afterEach(async () => {
    await resetRegistrationCookies(page);
  });

  it('Account Settings Page', async () => {
    await page.goto(`${CLIENT_URL}account/settings`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Account Settings Page')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Account Settings Page',
    });
  });

  it('Users Infomation Page', async () => {
    await page.goto(`${CLIENT_URL}admin/user-details`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Users Infomation Page')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Users Infomation Page',
    });
  });

  it('User Quick View Modal', async () => {
    await page.goto(`${CLIENT_URL}admin/user-details`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    await page.click('button[title="Quick view"]');
    await page.waitForSelector('.modal.show');
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('User Quick View Modal')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'User Quick View Modal',
    });
  });

  it('User Details Page', async () => {
    await page.goto(`${CLIENT_URL}users/admin`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(getScreenshotConfig('User Details Page'));
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'User Details Page',
    });
  });

  it('Company User Details Page', async () => {
    await page.goto(`${CLIENT_URL}users/user`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Company User Details Page')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Company User Details Page',
    });
  });

  it('Companies Information Page', async () => {
    await page.goto(`${CLIENT_URL}admin/company-details`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Companies Information Page')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Companies Information Page',
    });
  });

  it('Company Details Page', async () => {
    await page.goto(`${CLIENT_URL}companies/1`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Company Details Page')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Company Details Page',
    });
  });

  it('Usage Analysis Page#Registrations', async () => {
    await page.goto(`${CLIENT_URL}admin/usage-analysis#type=REGISTRATION`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Usage Analysis Page#Registrations')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Usage Analysis Page#Registrations',
    });
  });

  it('Usage Analysis Page#User Overview', async () => {
    await page.goto(`${CLIENT_URL}admin/usage-analysis#type=USER`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Usage Analysis Page#User Overview')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Usage Analysis Page#User Overview',
    });
  });

  it('Usage Analysis Page#User Detail', async () => {
    await page.goto(`${CLIENT_URL}admin/usage-analysis/users/2021`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Usage Analysis Page#User Detail')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Usage Analysis Page#User Detail',
    });
  });

  it('Usage Analysis Page#Resource Detail', async () => {
    await page.goto(
      `${CLIENT_URL}admin/usage-analysis/resources/101`
    );
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Usage Analysis Page#Resource Detail')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Usage Analysis Page#Resource Detail',
    });
  });

  it('Usage Analysis Page#Resource Overview', async () => {
    await page.goto(`${CLIENT_URL}admin/usage-analysis#type=RESOURCE`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Usage Analysis Page#Resource Overview')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Usage Analysis Page#Resource Overview',
    });
  });

  afterAll(async () => {
    await browser.close();
  });
});

describe('Tests without login', () => {
  let browser;
  let page;

  beforeAll(async () => {
    browser = await puppeteer.launch(browserConfig);
    page = await browser.newPage();
    await page.setRequestInterception(true); // Handle UnhandledPromiseRejectionWarning: Error: Request Interception is not enabled!
    page.on('request', request => {
      let url = request.url();
      if (url.includes('recaptcha')) {
        request.abort();
      } else {
        if (getMockResponse(url) !== undefined) {
          request.respond(getMockResponse(url));
        } else request.continue();
      }
    });
    await page.goto(`${CLIENT_URL}`);
    await page.setViewport(VIEW_PORT_1080);
    await page.evaluate(() => {
      localStorage.setItem('localdev', 'true');
      localStorage.setItem('disablebanner', 'true');
    });
  });

  afterEach(async () => {
    await resetRegistrationCookies(page);
  });

  it('Home Page', async () => {
    await page.goto(`${CLIENT_URL}`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Home Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Home Page without Login',
    });
  });

  it('Home Page #levelType=Dx', async () => {
    await page.goto(`${CLIENT_URL}#levelType=Dx`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Home Page DX without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Home Page DX without Login',
    });
  });

  it('Home Page #levelType=Px', async () => {
    await page.goto(`${CLIENT_URL}#levelType=Px`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Home Page PX without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Home Page PX without Login',
    });
  });

  it('Therapeutic Level of Evidence V2 Page', async () => {
    await page.goto(`${CLIENT_URL}therapeutic-levels`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('LoE Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'LoE Page without Login',
    });
  });

  it('Diagnostic Level of Evidence', async () => {
    await page.goto(`${CLIENT_URL}diagnostic-levels`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('LoE Page DX without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'LoE Page DX without Login',
    });
  });

  it('Prognostic Level of Evidence', async () => {
    await page.goto(`${CLIENT_URL}prognostic-levels`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('LoE Page PX without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'LoE Page PX without Login',
    });
  });

  it('Levels of Evidence Page #version=AAC', async () => {
    await page.goto(`${CLIENT_URL}therapeutic-levels#version=AAC`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('LoE Page AAC without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'LoE Page AAC without Login',
    });
  });

  it('Levels of Evidence Page #version=V1', async () => {
    await page.goto(`${CLIENT_URL}therapeutic-levels#version=V1`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('LoE Page V1 without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'LoE Page V1 without Login',
    });
  });
  it('Precision Oncology Therapies Page', async () => {
    await page.goto(`${CLIENT_URL}precision-oncology-therapies`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Precision Oncology Therapies Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Precision Oncology Therapies Page without Login',
    });
  });

  it('Actionable Genes Page', async () => {
    await page.goto(`${CLIENT_URL}actionable-genes`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Actionable Genes Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Actionable Genes Page without Login',
    });
  });

  it('Actionable Genes Page #levels=1,Dx1,Px1', async () => {
    await page.goto(`${CLIENT_URL}actionable-genes#levels=1,Dx1,Px1`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Actionable Genes Page Levels Selected without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier:
        'Actionable Genes Page Levels Selected without Login',
    });
  });

  it('Cancer Genes Page', async () => {
    await page.goto(`${CLIENT_URL}cancer-genes`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Cancer Genes Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Cancer Genes Page without Login',
    });
  });

  it('Team Page', async () => {
    await page.goto(`${CLIENT_URL}team`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Team Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Team Page without Login',
    });
  });

  it('Terms Page', async () => {
    await page.goto(`${CLIENT_URL}terms`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(
      getScreenshotConfig('Terms Page without Login')
    );
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Terms Page without Login',
    });
  });

  it('Login Page', async () => {
    await page.goto(`${CLIENT_URL}login`);
    await page.setViewport(VIEW_PORT_1080);
    await page.waitFor(WAITING_TIME);
    let image = await page.screenshot(getScreenshotConfig('Login Page'));
    expect(image).toMatchImageSnapshot({
      customSnapshotIdentifier: 'Login Page',
    });
  });

  afterAll(async () => {
    await browser.close();
  });
});

describe('Environment banner', () => {
  // Chromium resolves any *.localhost name to 127.0.0.1, so these reach the
  // same dev server as CLIENT_URL while giving the app a beta/preview/staging
  // hostname. webpack.dev.js allows these hosts via allowedHosts.
  const getEnvironmentUrl = subdomain => `http://${subdomain}.localhost:9000/`;
  const BANNER_SELECTOR = '[data-testid="environment-banner"]';

  let browser;
  let page;

  beforeAll(async () => {
    browser = await puppeteer.launch(browserConfig);
    page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => {
      let url = request.url();
      if (url.includes('recaptcha')) {
        request.abort();
      } else {
        if (getMockResponse(url) !== undefined) {
          request.respond(getMockResponse(url));
        } else request.continue();
      }
    });
    await page.setViewport(VIEW_PORT_1080);
    // localStorage is per origin, so each host needs its own settings.
    for (const url of [
      CLIENT_URL,
      getEnvironmentUrl('beta'),
      getEnvironmentUrl('preview'),
      getEnvironmentUrl('staging'),
    ]) {
      await page.goto(url);
      await page.evaluate(() => {
        localStorage.setItem('localdev', 'true');
        localStorage.setItem('disablebanner', 'true');
      });
    }
  });

  afterEach(async () => {
    await resetRegistrationCookies(page);
  });

  for (const environment of ['beta', 'preview', 'staging']) {
    const label = environment.toUpperCase();
    const name = `Environment Banner - ${
      environment.charAt(0).toUpperCase() + environment.slice(1)
    }`;

    it(name, async () => {
      await page.goto(getEnvironmentUrl(environment));
      await page.waitFor(WAITING_TIME);

      expect(await page.$(BANNER_SELECTOR)).not.toBeNull();
      expect(await page.title()).toMatch(new RegExp(`^\\[${label}\\] `));

      // Only capture the header (banner + navbar) so unrelated page content
      // changes do not affect this baseline.
      const header = await page.$('header');
      let image = await header.screenshot({
        path: `${LATEST_SNAPSHOTS_DIR}${name}-snap.png`,
      });
      expect(image).toMatchImageSnapshot({
        customSnapshotIdentifier: name,
      });
    });

    it(`${name} stays visible after scrolling`, async () => {
      await page.goto(getEnvironmentUrl(environment));
      await page.waitFor(WAITING_TIME);
      await page.evaluate(() => window.scrollTo(0, 1000));
      await page.waitFor(500);

      const positions = await page.evaluate(selector => {
        const banner = document.querySelector(selector);
        return {
          scrollY: window.scrollY,
          bannerTop: banner ? banner.getBoundingClientRect().top : null,
        };
      }, BANNER_SELECTOR);
      expect(positions.scrollY).toBeGreaterThan(0);
      expect(positions.bannerTop).toBe(0);
    });
  }

  it('Environment Banner - Not shown on localhost', async () => {
    await page.goto(CLIENT_URL);
    await page.waitFor(WAITING_TIME);
    expect(await page.$(BANNER_SELECTOR)).toBeNull();
    expect(await page.title()).not.toMatch(/^\[(BETA|PREVIEW|STAGING)\] /);
  });

  afterAll(async () => {
    await browser.close();
  });
});
