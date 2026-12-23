import { appendFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const requireCondition = (condition, message) => { if (!condition) throw new Error(message); };
const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Returns 'manual' for a dispatch from main, or 'automatic' for a successful
// CI run on a push to main. RELEASE_SHA is the exact commit to deploy.
export function assertReleaseRequest(env) {
  requireCondition(env.GITHUB_REF === 'refs/heads/main' && /^[0-9a-f]{40}$/.test(env.RELEASE_SHA ?? ''),
    'Production deploys only a full main commit SHA.');
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    requireCondition(env.RELEASE_SHA === env.GITHUB_SHA, 'Confirm the full SHA selected by this main dispatch.');
    return 'manual';
  }
  // GITHUB_SHA is the latest main here, not the commit CI tested; deploy CI's.
  requireCondition(env.GITHUB_EVENT_NAME === 'workflow_run' && env.CI_CONCLUSION === 'success' &&
    env.CI_EVENT === 'push' && env.CI_BRANCH === 'main' && env.CI_REPOSITORY === env.GITHUB_REPOSITORY,
  'Production requires a manual dispatch from main or a successful CI run for a push to main.');
  return 'automatic';
}

export function assertCheckout(sha, status, expected) {
  requireCondition(sha.trim() === expected && status === '', 'Checkout must be clean and match the selected SHA.');
}

export function assertDashboardConfiguration(root, env) {
  requireCondition(!['wrangler.json', 'wrangler.jsonc', 'wrangler.toml', '.wrangler/deploy/config.json']
    .some(name => existsSync(join(root, name))) && !env.CLOUDFLARE_API_BASE_URL && !env.CLOUDFLARE_API_ENVIRONMENT,
  'Production uses existing dashboard bindings; unexpected Wrangler configuration or API overrides require review.');
}

export function assertProductionProject(project, env) {
  requireCondition(uuid.test(project?.id ?? '') && project.name === env.CLOUDFLARE_PAGES_PROJECT &&
    project.production_branch === 'main' && !project.source,
  'Expected the existing main-only Direct Upload Pages project.');
  const production = project.deployment_configs?.production;
  requireCondition(uuid.test(env.PRODUCTION_APP_DATABASE_ID ?? '') &&
    production?.d1_databases?.DB?.id === env.PRODUCTION_APP_DATABASE_ID,
  'Production must bind DB to the existing application D1.');
  requireCondition(env.PRODUCTION_R2_BUCKET && production.r2_buckets?.RESUME_FILES?.name === env.PRODUCTION_R2_BUCKET,
  'Production must bind RESUME_FILES to the existing private R2 bucket.');
  // Issuer and audience identify the Access application; neither is a credential.
  // Cloudflare omits encrypted values, so only validate plaintext when available.
  for (const name of ['TEAM_DOMAIN', 'POLICY_AUD']) {
    const setting = production.env_vars?.[name];
    requireCondition(setting && ['plain_text', 'secret_text'].includes(setting.type),
      `Production Access configuration is missing ${name}.`);
    if (setting.type === 'plain_text') {
      const value = typeof setting.value === 'string' ? setting.value.trim() : '';
      requireCondition(name === 'TEAM_DOMAIN'
        ? /^https:\/\/[a-z0-9.-]+\.cloudflareaccess\.com$/i.test(value.replace(/\/$/, ''))
        : Boolean(value), `Production Access configuration has an invalid ${name}.`);
    }
  }
  requireCondition(!Object.hasOwn(production.env_vars, 'LOCAL_DEV_AUTH_EMAIL'),
    'Keep local authentication overrides out of production.');
  requireCondition(production.compatibility_date === '2026-09-22' && !production.compatibility_flags?.length,
    'Runtime compatibility changed; review before deploying.');
  const preview = project.deployment_configs?.preview;
  requireCondition(preview && !Object.keys(preview.d1_databases ?? {}).length &&
    !Object.keys(preview.r2_buckets ?? {}).length,
  'Previews are unused: remove their D1/R2 bindings; do not create preview resources.');
  const deploymentCredentials = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CF_API_TOKEN', 'CF_API_KEY',
    'ADMISSION_PAGES_API_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN', 'LOCAL_DEV_AUTH_EMAIL'];
  requireCondition(!deploymentCredentials.some(name => Object.hasOwn(preview.env_vars ?? {}, name)),
    'Keep deployment credentials and local authentication overrides out of unused previews.');
}

export function localGit(root = repositoryRoot) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return {
    // Unknown commits (such as a shallow checkout) are not ancestors.
    isAncestor: (ancestor, descendant) => git('merge-base', '--is-ancestor', ancestor, descendant).status === 0,
    changed: (from, to, path) => {
      const diff = git('diff', '--quiet', from, to, '--', path);
      requireCondition(diff.status === 0 || diff.status === 1, `Could not compare ${path} between commits.`);
      return diff.status === 1;
    },
  };
}

// Automatic runs only move production forward and never across a migration
// change; those releases (and rollbacks) use the manual dispatch.
export function assertAutomaticTarget(project, releaseSha, git) {
  // After a dashboard rollback (or a failed upload) the newest deployment is not
  // the live one; an automatic run must not quietly undo that decision.
  requireCondition(project.canonical_deployment?.id && project.latest_deployment?.id === project.canonical_deployment.id,
    'The newest deployment is not live (a rollback or failed upload); check Cloudflare, then deploy manually.');
  const deployed = project.canonical_deployment?.deployment_trigger?.metadata?.commit_hash;
  requireCondition(/^[0-9a-f]{40}$/.test(deployed ?? ''),
    'The deployed production commit is unknown; deploy this release manually.');
  requireCondition(git.isAncestor(deployed, releaseSha),
    `Production runs ${deployed}, which is not an earlier main commit; deploy manually if this is intended.`);
  requireCondition(!git.changed(deployed, releaseSha, 'migrations'),
    'Migrations changed since the deployed commit; apply them, then deploy manually.');
}

// Only GET requests: no SQL, migrations, uploads, restore, or storage changes.
// Returns null when an automatic run was overtaken by a newer main commit.
export async function preflightRelease(env, { fetcher = fetch, git = localGit() } = {}) {
  const mode = assertReleaseRequest(env);
  requireCondition([env.GITHUB_TOKEN, env.CLOUDFLARE_API_TOKEN].every(value => typeof value === 'string' && value.trim()),
    'Missing deployment credential.');
  requireCondition(/^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID ?? '') &&
    /^[a-z0-9][a-z0-9-]*$/.test(env.CLOUDFLARE_PAGES_PROJECT ?? '') &&
    /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? ''), 'Invalid account, project, or repository identifier.');
  async function get(url, token) {
    const response = await fetcher(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    requireCondition(response.ok, `Read-only deployment check unavailable (HTTP ${response.status}).`);
    const data = await response.json();
    requireCondition(data?.success !== false, 'Provider identity check failed.');
    return data;
  }
  const branch = await get(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/git/ref/heads/main`, env.GITHUB_TOKEN);
  const main = branch.object?.sha;
  requireCondition(/^[0-9a-f]{40}$/.test(main ?? ''), 'Current main could not be read.');
  if (mode === 'automatic' && main !== env.RELEASE_SHA) return null;
  requireCondition(main === env.RELEASE_SHA, 'Main moved; dispatch again with the current main SHA.');
  const data = await get(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/pages/projects/${env.CLOUDFLARE_PAGES_PROJECT}`,
    env.CLOUDFLARE_API_TOKEN);
  assertProductionProject(data.result, env);
  if (mode === 'automatic') assertAutomaticTarget(data.result, env.RELEASE_SHA, git);
  return { mode, sha: env.RELEASE_SHA, project: data.result.name, databaseId: env.PRODUCTION_APP_DATABASE_ID, bucket: env.PRODUCTION_R2_BUCKET };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = repositoryRoot;
    assertDashboardConfiguration(root, process.env);
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
    const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, encoding: 'utf8' });
    requireCondition(head.status === 0 && status.status === 0, 'Checkout could not be verified.');
    assertCheckout(head.stdout, status.stdout, process.env.RELEASE_SHA);
    const release = await preflightRelease(process.env);
    if (release) {
      console.log(JSON.stringify(release, null, 2));
      // The workflow deploys only after this explicit signal.
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'deploy=true\n');
    } else {
      console.log('::notice::Not deployed: main moved, so the run for the newer commit deploys it instead.');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
