/** Expand the HTTP shorthands accepted by clients and listeners. */
export function httpTarget(target: string | number): string {
  if (typeof target === 'number' || /^\d+$/.test(target)) {
    const port = Number(target);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid port: ${target}.`);
    return `http://127.0.0.1:${port}/`;
  }
  if (target === '-' || target === 'stdio') throw new Error(`Expected an HTTP target: ${target}.`);
  if (/^https?:\/\//.test(target) || target.startsWith('http+unix://')) return target;
  if (target.startsWith('/') && !target.startsWith('//')) return target;
  if (/^(?:\[[\da-fA-F:.]+\]|[\w.-]+)(?::\d+)?(?:[/?][^\s]*)?$/.test(target) && !target.includes('://')) {
    return 'http://' + target;
  }
  throw new Error(`Invalid HTTP target: ${target}.`);
}
