// libretto 8080 engage messages
console.log(await (await fetch('http://127.0.0.1:8080', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({read: {address: '/'}}),
})).json())
