const colors = process.stdout.isTTY && process.env.NO_COLOR === undefined && process.stdout.hasColors();

export function paint(code: number, text: string): string {
  return colors ? '\x1b[' + code + 'm' + text + '\x1b[39m' : text;
}

/** Indent valid JSON without rewriting numbers, escapes, or the order of fields on the wire. */
export function formatJson(text: string): string {
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s{}\[\],:"]+/g) ?? [];
  let indent = '';
  return tokens.map((token, index) => {
    const next = tokens[index + 1];
    switch (token) {
      case '{':
      case '[':
        indent += '  ';
        return next === '}' || next === ']' ? token : token + '\n' + indent;
      case '}':
      case ']':
        indent = indent.slice(2);
        return tokens[index - 1] === '{' || tokens[index - 1] === '[' ? token : '\n' + indent + token;
      case ',': return ',\n' + indent;
      case ':': return ': ';
      default:
        if (token.startsWith('"')) return paint(next === ':' ? 34 : 32, token);
        if (token === 'true' || token === 'false' || token === 'null') return paint(35, token);
        return paint(33, token);
    }
  }).join('');
}
