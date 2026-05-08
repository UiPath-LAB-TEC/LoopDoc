import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EMPTY_UIPATH_CONFIG = {
  scope: '',
  clientId: '',
  orgName: '',
  tenantName: '',
  baseUrl: '',
  redirectUri: '',
};

/**
 * Returns the first non-empty environment value for the provided keys.
 */
function envValue(env, keys) {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return '';
}

/**
 * Converts UiPath Cloud hosts to their matching API hosts for SDK calls.
 */
function apiBaseUrl(baseUrl) {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (trimmed === 'https://cloud.uipath.com') return 'https://api.uipath.com';
  if (trimmed === 'https://staging.uipath.com') return 'https://staging.api.uipath.com';
  if (trimmed === 'https://alpha.uipath.com') return 'https://alpha.api.uipath.com';
  return trimmed;
}

/**
 * Converts API hosts to their matching cloud hosts for Action Center redirect URIs.
 */
function redirectBaseUrl(baseUrl) {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (trimmed === 'https://api.uipath.com') return 'https://cloud.uipath.com';
  if (trimmed === 'https://staging.api.uipath.com') return 'https://staging.uipath.com';
  if (trimmed === 'https://alpha.api.uipath.com') return 'https://alpha.uipath.com';
  return trimmed;
}

/**
 * Creates the public UiPath SDK config consumed by the coded app packager.
 */
export function buildUiPathConfig(env, fallback = EMPTY_UIPATH_CONFIG) {
  const baseUrl = apiBaseUrl(envValue(env, ['UIPATH_BASE_URL', 'VITE_UIPATH_BASE_URL', 'UIPATH_URL']) || fallback.baseUrl);
  const orgName = envValue(env, ['UIPATH_ORG_NAME', 'UIPATH_ORGANIZATION_NAME', 'VITE_UIPATH_ORG_NAME']) || fallback.orgName;
  const tenantName = envValue(env, ['UIPATH_TENANT_NAME', 'VITE_UIPATH_TENANT_NAME']) || fallback.tenantName;
  const redirectUri =
    envValue(env, ['UIPATH_REDIRECT_URI', 'VITE_UIPATH_REDIRECT_URI']) ||
    fallback.redirectUri ||
    (baseUrl && orgName && tenantName ? `${redirectBaseUrl(baseUrl)}/${orgName}/${tenantName}/actions_` : '');

  return {
    scope: envValue(env, ['UIPATH_SCOPE', 'VITE_UIPATH_SCOPE']) || fallback.scope,
    clientId: envValue(env, ['UIPATH_CLIENT_ID', 'VITE_UIPATH_CLIENT_ID']) || fallback.clientId,
    orgName,
    tenantName,
    baseUrl,
    redirectUri,
  };
}

/**
 * Parses a dotenv-style file without printing or exporting secret values.
 */
export function readEnvFile(envPath) {
  if (!existsSync(envPath)) return {};

  return readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .reduce((env, line) => {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match) return env;

      const [, key, rawValue] = match;
      const trimmed = rawValue.trim();
      const quoted = trimmed.match(/^(['"])(.*)\1$/);
      env[key] = quoted ? quoted[2] : trimmed.replace(/\s+#.*$/, '');
      return env;
    }, {});
}

/**
 * Reads a JSON file, returning a fallback when the file is missing or invalid.
 */
function readJsonFile(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;

  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

/**
 * Copies Coded Action App metadata into the static export before packaging.
 */
export function prepareCodedAppOutput({
  env,
  outDir = join(process.cwd(), 'out'),
  rootDir = process.cwd(),
} = {}) {
  const schemaPath = join(rootDir, 'action-schema.json');
  const rootUiPathConfigPath = join(rootDir, 'uipath.json');
  const outSchemaPath = join(outDir, 'action-schema.json');
  const outUiPathConfigPath = join(outDir, 'uipath.json');

  if (!existsSync(schemaPath)) {
    throw new Error('Missing action-schema.json; cannot prepare Coded Action App output.');
  }

  mkdirSync(outDir, { recursive: true });

  const existingConfig = readJsonFile(rootUiPathConfigPath, EMPTY_UIPATH_CONFIG);
  const config = buildUiPathConfig(env ?? { ...readEnvFile(join(rootDir, '.env')), ...process.env }, {
    ...EMPTY_UIPATH_CONFIG,
    ...existingConfig,
  });

  copyFileSync(schemaPath, outSchemaPath);
  writeFileSync(rootUiPathConfigPath, `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(outUiPathConfigPath, `${JSON.stringify(config, null, 2)}\n`);

  return {
    actionSchemaPath: outSchemaPath,
    uipathConfigPath: outUiPathConfigPath,
  };
}

const currentFilePath = fileURLToPath(import.meta.url);
const invokedFilePath = process.argv[1] ? fileURLToPath(new URL(`file://${process.argv[1]}`)) : '';

if (currentFilePath === invokedFilePath) {
  const rootDir = join(dirname(currentFilePath), '..');
  prepareCodedAppOutput({ rootDir, outDir: join(rootDir, 'out') });
  console.log('Prepared Coded Action App metadata in out/.');
}
