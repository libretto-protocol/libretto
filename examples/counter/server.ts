/** The counter over HTTP: Libretto's JSON alone, read with GET and acted on with POST, on http://127.0.0.1:8790. */
import { createServer } from 'node:http';
import { serve } from '../../src/index.ts';
import { handler } from '../../node/http.ts';
import { openCounter } from './app.ts';

createServer(handler(serve(openCounter()), { seat: () => 'me', face: false })).listen(8790, '127.0.0.1');
