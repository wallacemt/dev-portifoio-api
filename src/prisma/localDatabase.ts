// Uma gramática restrita evita hosts alternativos, proxies e descoberta de réplicas.
const localMongo =
  /^mongodb:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?\/([a-zA-Z0-9_-]*_local)(?:\?([a-zA-Z0-9=&]+))?$/i;

export function localDatabaseUrl(value: string | undefined): string {
  const match = value && localMongo.exec(value);
  if (!match || match[0] !== value || !match[3]?.endsWith('_local')) {
    throw new Error(
      'DATABASE_URL deve indicar um único host de loopback e um banco terminado em _local.'
    );
  }
  const [, host, port, database, query] = match;
  const options = new URLSearchParams(query);
  if (
    (port && (Number(port) < 1 || Number(port) > 65_535)) ||
    [...options].some(
      ([key, setting]) =>
        !(
          (key === 'replicaSet' && setting === 'rs0') ||
          (key === 'directConnection' && setting === 'true')
        ) || options.getAll(key).length !== 1
    )
  ) {
    throw new Error('Opções de conexão incompatíveis com o MongoDB local.');
  }
  options.set('directConnection', 'true');
  return `mongodb://${host}${port ? `:${port}` : ''}/${database}?${options}`;
}
