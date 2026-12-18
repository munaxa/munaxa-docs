/**
 * The same PostgreSQL connection string with another database name in it: the same host, role,
 * password and parameters. So a deployment that already holds a role's connection string to one
 * database can reach that role's other databases (the cloud tenant directory, a cloud customer's
 * database, the cluster's `postgres`) without a second copy of the password anywhere (ADR-0027).
 *
 * `name` may hold the `{slug}` placeholder of the catalogue templates; it is written as it is, so
 * the placeholder survives (a URL parser would percent-encode its braces).
 */
const DATABASE_NAME = /^[a-z0-9_{}-]{1,63}$/;

export function withDatabase(url: string, name: string): string {
  if (!DATABASE_NAME.test(name)) {
    throw new Error('Not a database name this deployment uses');
  }
  const parsed = new URL(url);
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error('Not a PostgreSQL connection string');
  }
  // scheme://authority/database?query: only the path between the authority and the query changes.
  const match = /^(postgres(?:ql)?:\/\/[^/?#]+)(?:\/[^?#]*)?(\?[^#]*)?$/.exec(url);
  if (match === null) {
    throw new Error('Not a PostgreSQL connection string');
  }
  return `${match[1]}/${name}${match[2] ?? ''}`;
}
