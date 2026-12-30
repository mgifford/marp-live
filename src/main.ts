import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');
if (!target) throw new Error('Marp Live could not find the editor mount target.');
target.replaceChildren();

const app = mount(App, { target });

export default app;
