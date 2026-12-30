import { mount } from 'svelte';
import AudienceApp from './AudienceApp.svelte';

const target = document.getElementById('audience');
if (!target) throw new Error('Marp Live could not find the audience mount target.');
target.replaceChildren();

const app = mount(AudienceApp, { target });

export default app;
