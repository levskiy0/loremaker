import {createRoot} from 'react-dom/client';
import {connectHost} from './host';
import {ProjectShell} from './ProjectShell';
import './studio.css';

const root=createRoot(document.getElementById('root')!);
connectHost().then(client=>{
  root.render(<ProjectShell client={client}/>);
  window.addEventListener('pagehide',()=>{
    root.unmount();
    client.close();
  },{once:true});
},()=>{
  root.render(<main className="lk-kit ls-empty" role="alert">
    <h1>Project unavailable</h1>
    <p>Open this project again from LORE or use its private preview link.</p>
  </main>);
});
