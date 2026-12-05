/**
 * The host's side of a page drawn in a conversation (MCP Apps, 2026-01-26; bindings/mcp.md section 7c), as small as it
 * can be: it draws the page a server gave for a call of a tool in a sandboxed frame, answers its opening, hands it the
 * call's input and result, passes its calls of tools on to the server, and fits the frame to the page's height.
 *
 * For trying the face as such a page without a chat app: the showcase and `node/app-host.ts` use it. A real host also
 * keeps the page on an origin of its own, behind a proxy, which this does not.
 */
type Group = { [name: string]: unknown };

export type HostedCall = {
  /** The page the server gave, one HTML document. */
  readonly html: string;
  /** The tool's arguments and what the call answered, which the page is given once it has opened. */
  readonly input: Group;
  readonly result: Group;
  /** Passes a request of the page's on to the server: `tools/call`, and anything else a host passes on. It answers the JSON-RPC answer's `result` or `error`. */
  readonly pass: (method: string, params: Group) => Promise<{ readonly result?: unknown; readonly error?: unknown }>;
  /** `light` or `dark`: the host's theme, which the page takes. */
  readonly theme?: 'light' | 'dark';
  /** Told of each message from the page, for a host that shows them. */
  readonly heard?: (method: string | undefined, params: unknown) => void;
  /** The tallest the frame grows, in pixels. 900 where it is not given. */
  readonly tallest?: number;
};

/** Draws a page in a frame and is its host until the frame is taken away. It answers what takes the host away. */
export function hostCall(frame: HTMLIFrameElement, call: HostedCall): () => void {
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.srcdoc = call.html;
  const reply = (message: Group): void => { frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...message }, '*'); };
  const listen = async (event: MessageEvent): Promise<void> => {
    if (event.source !== frame.contentWindow) return;
    const message = event.data as Group;
    if (message === null || typeof message !== 'object' || message.jsonrpc !== '2.0') return;
    const method = typeof message.method === 'string' ? message.method : undefined;
    const params = (message.params ?? {}) as Group;
    call.heard?.(method, message.params ?? message.result);
    if (method === undefined) return;
    switch (method) {
      case 'ui/initialize':
        return reply({ id: message.id, result: { protocolVersion: '2026-01-26', hostInfo: { name: 'libretto-try', version: '0.1.0' }, hostCapabilities: { serverTools: {} }, hostContext: { theme: call.theme ?? 'light', displayMode: 'inline', availableDisplayModes: ['inline'] } } });
      case 'ui/notifications/initialized':
        reply({ method: 'ui/notifications/tool-input', params: { arguments: call.input } });
        return reply({ method: 'ui/notifications/tool-result', params: call.result });
      case 'ui/notifications/size-changed':
        if (typeof params.height === 'number') frame.style.height = `${Math.min(params.height + 2, call.tallest ?? 900)}px`;
        return;
      case 'tools/call': {
        const answer = await call.pass(method, params);
        return reply(answer.error === undefined ? { id: message.id, result: answer.result } : { id: message.id, error: answer.error });
      }
      default:
        if (message.id !== undefined) reply({ id: message.id, error: { code: -32601, message: `This host does not do ${method}.` } });
    }
  };
  const listener = (event: MessageEvent): void => { void listen(event); };
  window.addEventListener('message', listener);
  return () => { window.removeEventListener('message', listener); };
}
