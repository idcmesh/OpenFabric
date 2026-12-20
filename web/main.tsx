import { createRoot } from 'react-dom/client';
import Planner from './Planner';
import { pages, root } from '../core/pages';
import { fromHash } from '../core/share';

const workerURL = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
const createWorker = () => new Worker(workerURL);
const target = createRoot(document.getElementById('root')!);
function render() {
  const params = new URLSearchParams(location.search);
  const example = params.get('example') || root;
  const slug = Object.hasOwn(pages, example) ? example : root;
  const mode = params.get('embed') ?? '';
  const embed = ['compact', 'full', 'dark'].includes(mode) ? mode : '';
  try {
    const start = location.hash.startsWith('#rules=') ? fromHash(location.hash) : undefined;
    target.render(
      <Planner
        key={location.hash}
        start={start}
        slug={start ? root : slug}
        embed={embed}
        offline={location.protocol === 'file:'}
        createWorker={createWorker}
      />,
    );
  } catch {
    target.render(
      <main className="of of-pad">
        <h1>Cannot load this design</h1>
        <p>Check the link and the hardware and rules versions.</p>
        <a href={location.pathname}>Start a new design</a>
      </main>,
    );
  }
}
render();
window.addEventListener('hashchange', render);
