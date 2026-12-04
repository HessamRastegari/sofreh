import postgres from 'postgres';

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

export function createSql(url: string, opts: { max?: number } = {}): Sql {
  return postgres(url, {
    max: opts.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 10,
    transform: postgres.camel,
    onnotice: () => {},
  });
}

/**
 * Run fn in a transaction bound to one tenant. Row-Level Security policies
 * read app.tenant_id, so every query inside can only see/modify this
 * tenant's rows, regardless of what the query itself filters on.
 * set_config(..., true) is transaction-local: it cannot leak to the next
 * request that reuses the pooled connection.
 */
export async function withTenant<T>(sql: Sql, tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

/** First row of a query that always returns exactly one row (aggregates, RETURNING). */
export function one<T>(rows: readonly T[]): T {
  const r = rows[0];
  if (r === undefined) throw new Error('expected one row');
  return r;
}
