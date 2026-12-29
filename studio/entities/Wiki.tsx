import {useSchema} from '../schema/controls';
import {Inspector} from './Inspector';
import {useWorkspace} from './data';

export function Wiki(){
  const {selection,client}=useWorkspace();
  const {project}=useSchema();
  return <section className="la-library" key={project} aria-label="Wiki">
    {selection?<Inspector full client={client} refId={selection}/>:<div className="ls-empty">Choose an article to read.</div>}
  </section>;
}
