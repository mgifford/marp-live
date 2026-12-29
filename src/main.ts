import App from './App.svelte';
import AudienceApp from './AudienceApp.svelte';
import PresenterApp from './PresenterApp.svelte';
import { mount } from 'svelte';

const target = document.getElementById('audience') ?? document.getElementById('presenter') ?? document.getElementById('app');
const Component = target?.id === 'audience' ? AudienceApp : target?.id === 'presenter' ? PresenterApp : App;
if (!target) throw new Error('Marp Live could not find a mount target.');
target.replaceChildren();

const app = mount(Component, { target });

export default app;
