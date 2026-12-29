import App from './App.svelte';
import AudienceApp from './AudienceApp.svelte';
import { mount } from 'svelte';

const target = document.getElementById('audience') ?? document.getElementById('app');
const Component = target?.id === 'audience' ? AudienceApp : App;
if (!target) throw new Error('Marp Live could not find a mount target.');
target.replaceChildren();

const app = mount(Component, { target });

export default app;
