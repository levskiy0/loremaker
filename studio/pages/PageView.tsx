import {Board} from './Board';
import {Missing} from './Board';
import {SchemaGraph} from '../schema/SchemaGraph';
import {Plan} from '../planning/Plan';
import {Proposals} from '../planning/Review';
import {Flow} from '../flow/Flow';
import {Tree} from '../progression/Tree';
import {Schedule} from '../views/Schedule';
import {Dashboard} from '../ops/Dashboard';
import {DrawnList,Overview} from './Overview';
import type {Page} from './types';

export function PageView({page,project}:{page:Page,project:string}){
  if(page.kind==='board'&&page.id)return <Board key={page.id} id={page.id}/>;
  if(page.kind==='schema')return <SchemaGraph key={page.id??''} id={page.id}/>;
  if(page.kind==='plan'&&page.id)return <Plan key={page.id} id={page.id}/>;
  if(page.kind==='proposals')return <Proposals id={page.id}/>;
  if(page.kind==='flow'&&page.id)return <Flow key={page.id+!!page.run} id={page.id} play={page.run}/>;
  if(page.kind==='tree'&&page.id)return <Tree key={page.id+!!page.run} id={page.id} play={page.run}/>;
  if(page.kind==='schedule'&&page.id)return <Schedule key={page.id} id={page.id}/>;
  if(page.kind==='dashboard'&&page.id)return <Dashboard key={page.id} id={page.id}/>;
  if(page.kind==='home')return <Overview name={project}/>;
  if(page.kind==='flows')return <DrawnList key="flows" kind="flow"/>;
  if(page.kind==='trees')return <DrawnList key="trees" kind="tree"/>;
  return <Missing/>;
}
