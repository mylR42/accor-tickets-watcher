// check.js (Playwright) - fetch FROM the browser context to bypass EPSF/TM block
const { chromium } = require('playwright');
const { Octokit } = require('@octokit/rest');

(async () => {
  const API_URL = 'https://billetterie.accorarena.com/api/seance/max-resell-tickets/8994833/635333/4167517';
  const START_URL = 'https://billetterie.accorarena.com/'; // load the site first to get cookies / JS executed
  const repoFull = process.env.GITHUB_REPOSITORY;
  if (!repoFull) { console.error('GITHUB_REPOSITORY not set'); process.exit(1); }
  const [owner, repo] = repoFull.split('/');
  const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({
    // set a realistic viewport & user agent (Playwright default is ok, but explicit helps)
    viewport: { width: 1366, height: 768 }
  });

  try {
    console.log('Opening start page to allow JS to run and cookies to be set...');
    // load the main site first (allows challenge scripts to run)
    await page.goto(START_URL, { waitUntil: 'networkidle', timeout: 30000 });

    // optional: wait a bit to allow any anti-bot JS to set cookies
    await page.waitForTimeout(1500);

    console.log('Executing fetch FROM the page context to the API URL...');
    // Perform the fetch inside the page (browser context)
    const raw = await page.evaluate(async (url) => {
      try {
        const r = await fetch(url, { credentials: 'include', redirect: 'follow' });
        const text = await r.text();
        return { status: r.status, text };
      } catch (e) {
        return { status: 0, text: String(e) };
      }
    }, API_URL);

    console.log('Fetch status:', raw.status);
    // show the start of the body for debugging
    console.log('Response (start):', (raw.text || '').slice(0, 800).replace(/\n/g, '\\n'));

    // extract first integer found (works whether API returns "0" or JSON or HTML containing a number)
    const m = (raw.text || '').match(/-?\d+/);
    const value = m ? parseInt(m[0], 10) : 0;
    console.log('Parsed value:', value);

    if (value > 0) {
      console.log('Value > 0 : will create issue if none open.');

      // check for existing open issue with label 'alerte-billets'
      const issues = await octokit.issues.listForRepo({
        owner, repo, state: 'open', labels: 'alerte-billets', per_page: 50
      });

      if ((issues.data || []).length > 0) {
        console.log('Alert issue already open — not creating a duplicate.');
      } else {
        const title = `[ALERTE] Billets revente : ${value} dispo - ${new Date().toISOString()}`;
        const body = `Detected value: **${value}**\n\nURL: ${API_URL}\n\nDate: ${new Date().toISOString()}\n\n(automatically created by GitHub Action)`;
        await octokit.issues.create({ owner, repo, title, body, labels: ['alerte-billets'] });
        console.log('Issue created.');
      }
    } else {
      console.log('No tickets (value <= 0). Optionally close old issue if exist.');
    }

  } catch (err) {
    console.error('Error during check:', err);
    process.exit(1);
  } finally {
    await browser.close();
  }
})();
