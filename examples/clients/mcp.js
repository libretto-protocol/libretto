// libretto localhost:8080/mcp mcp
console.log(await (await fetch('http://127.0.0.1:8080/mcp', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: {name: 'read', arguments: {address: '/'}, _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
        }},
    }),
})).json())
