/** Fail before migrations when a production deployment uses placeholder configuration. */
export function productionConfigProblems(env: NodeJS.ProcessEnv): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];
  for (const name of ['COOKIE_SECRET', 'JWT_SECRET', 'TOTP_ENCRYPTION_KEY']) {
    const value = env[name];
    if (!value || value.length < 43 || /change|development|example|password/i.test(value)) problems.push(`${name}: nastavte náhodný klíč alespoň 32 bajtů`);
  }
  if (new Set([env.COOKIE_SECRET, env.JWT_SECRET, env.TOTP_ENCRYPTION_KEY, env.BACKUP_KEY]).size !== 4) problems.push('Šifrovací a podpisové klíče musí být různé');
  if (Buffer.from(env.BACKUP_KEY || '', 'base64').length !== 32) problems.push('BACKUP_KEY: nastavte samostatný 32bajtový klíč v base64');
  if (!env.BACKUP_DIR?.startsWith('/')) problems.push('BACKUP_DIR: nastavte absolutní cestu k trvalému úložišti');
  if (env.ATTACHMENTS_DIR !== undefined && !env.ATTACHMENTS_DIR.startsWith('/')) problems.push('ATTACHMENTS_DIR: nastavte absolutní cestu k úložišti příloh');
  const origins = env.CORS_ORIGIN?.split(',').map(value => value.trim()) || [];
  if (!origins.length || origins.some(value => { try { const url = new URL(value); return url.protocol !== 'https:' || url.origin !== value; } catch { return true; } })) problems.push('CORS_ORIGIN: nastavte přesné HTTPS původy aplikace');
  if (env.ALLOW_INITIAL_REGISTRATION === 'true') problems.push('Veřejná registrace musí být zakázaná');
  return problems;
}
