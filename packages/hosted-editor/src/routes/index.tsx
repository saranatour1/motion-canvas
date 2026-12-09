import {createFileRoute} from '@tanstack/react-router';
import {ProjectPlayer} from '../components/ProjectPlayer';

export const Route = createFileRoute('/')({
  // The player needs the canvas and the DOM, so this route renders in the
  // browser only.
  ssr: false,
  component: Home,
});

function Home() {
  return (
    <main style={{padding: 24}}>
      <ProjectPlayer src="/project/project.js" />
    </main>
  );
}
