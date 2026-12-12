import { libretto } from '../src/index.ts';
import { mount, webPresenter } from './index.ts';
import './libretto.css';

const base = location.pathname.replace(/\/$/, '');
const app = await libretto(location.origin + base + '/.libretto/messages');
await mount(document.querySelector('main'), app, {}, { presenter: webPresenter });
