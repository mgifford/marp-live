import { mount } from 'svelte';
import PresenterApp from './PresenterApp.svelte';

const target = document.getElementById('presenter');
if (!target) throw new Error('Marp Live could not find the presenter mount target.');
target.replaceChildren();

const app = mount(PresenterApp, { target });

export default app;
