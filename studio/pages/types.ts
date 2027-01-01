import type {Header,Issue,Operation,Ref,Scalar,Summary} from '../host';
import type {Placement,View} from '../views/registry';
import type {Drawing} from '../drawing/model';

// Everything that opens as a page of its own, beside the graph and the wiki.
export type PageKind='board'|'dashboard'|'schedule'|'plan'|'schema'|'proposals'|'flow'|'tree'|'home'|'flows'|'trees'|'drawing'|'shelf';
// `run` opens a process already playing and a skill tree in its builder.
// `of` asks for the drawing of a record, `focus` for a record on it.
// `shelf` lists a section or a folder, named by its key in the tree.
export type Page={kind:PageKind,id?:string,run?:boolean,of?:string,focus?:string,sheet?:string};

export type SheetLink={id:string,to:Ref,label?:string,focus?:Ref,fromPlacement?:string};
export type SheetDoc={ref:Ref,name?:string,drawing?:Drawing,order?:number,cohort?:string,placements:Placement[],links:SheetLink[],
  view?:View & {lanes?:string,start?:string,end?:string,category?:string,mode:string}};
export type SheetSummary={ref:Ref,name?:string,order?:number,mode?:string,folder?:string};
export type SheetTarget={state:'ready'|'denied'|'unavailable'|'ambiguous'|'external',sheetRef?:Ref,focus?:Ref,focusState?:string,reason?:string};

export type SchemaNode={ref:Ref,kind:'category'|'type'|'field'|'relation',name:string,role?:string,fieldCount?:number,
  fields?:{key:string,name:string,type:string,definitionRef:Ref,typeRef?:Ref,inherited:boolean}[]};
export type SchemaEdge={id:string,family:string,source:Ref,target:Ref,key?:string,name?:string};

export type TaskStatus='todo'|'doing'|'review'|'done';
export type TaskState='ready'|'blocked'|'review'|'cyclic'|'done';
export type Blocker={reason:string,plan?:string,task?:string};
export type Task={id:string,title:string,owner:string|null,due:string|null,status:TaskStatus,state:TaskState,
  blockers:Blocker[],requires:{plan:string,task:string}[],targets:Ref[]};
export type StoredTask={id:string,title?:string,owner?:string,due?:string,status?:TaskStatus,requires?:unknown[],targets?:Ref[],[key:string]:unknown};

export type Proposal={ref:Ref,name:string,state:'pending'|'approved'|'rejected',principal:string,created:string,base:string,
  stale:boolean,decision?:{time?:string,actor?:string}};
type Change={nodes:Ref[],edges:{id:string,source:Ref,target:Ref,type?:string,weight?:number}[]};
export type ProposalReview={revision:string,id:string,name:string,state:Proposal['state'],principal:string,created:string,base:string,
  stale:boolean,digest:string,valid:boolean,rationale:string,assumptions:string[],evidence:{ref:Ref,quote?:string}[],
  compare:{ref:Ref,kind?:string,base:Header|null,proposed:Header|null,current:Header|null,conflict:boolean}[],
  graph:{added:Change,removed:Change},touchedPaths:string[],review:Issue[],blocking:Issue[]};
export type Decision={id:string,state:'approved'|'rejected'|'conflict'|'pending',digest?:string};

// A value of a process. What it counts has a first value and may have limits.
export type Variable={key:string,name?:string,type:string,unit?:string,required?:boolean,value?:unknown,min?:number|string,max?:number|string,options?:(string|{key:string,name?:string})[]};
export type ValueChange={key:string,op:'set'|'add'|'subtract'|'multiply',by:unknown};
export type FlowStep={id:string,name?:string,description?:string,kind:string,speaker?:Ref,when?:unknown,result?:string,call?:Ref,inputs?:unknown,outputs?:unknown,
  action?:{name?:string,simulate?:Record<string,unknown>},changes?:ValueChange[],
  transitions:{id:string,to:string,outcome:string,label?:string,when?:unknown,changes?:ValueChange[],order:number}[]};
export type Flow={id:string,name?:string,start?:string,requires?:unknown,inputs:Variable[],variables:Variable[],outputs:Variable[],
  steps:Record<string,FlowStep>};
export type FlowIssue={code:string,flow:string,step?:string,detail?:string};
export type Reason={code:string,input?:string,[key:string]:unknown};
export type Run={id:string,status:string,step:string,current?:{flow:string,step:string,name?:string,values?:Record<string,unknown>},variables:Record<string,unknown>,
  choices?:{key:string,label?:string}[],waiting?:{inputs:Variable[],reasons:Reason[]},outcome?:string,output?:Record<string,unknown>,
  stop?:string,trace:{seq:number,flow:string,step:string,kind:string,result?:string,values?:Record<string,unknown>,changes?:{key:string,from?:unknown,to:unknown}[]}[]};

export type RankNode={node:string,name?:string,rank:number,maxRank:number,cost:number,state:'plain'|'ready'|'learned'|'locked'|'maximum',field?:string,requires?:unknown,
  reasons:{code:string,node?:string,need?:number,of?:{node:string,need:number}[]}[],prerequisites:{node:string,rank:number,group?:string}[],
  // Its picture or that of its category, what it says and the numbers it gives per rank.
  face?:{art?:unknown,symbol?:string,asset?:Asset},description?:string,size?:'small'|'notable'|'keystone',gives?:Gain[]};
export type Build={id:string,name:string,points:number,steps:string[]};
export type Gain={key:string,name:string,unit?:string,value:number};
export type Progress={subject?:Ref,tree:Ref,points:number,ranks:Record<string,number>,milestones:string[],commands:string[],
  history:{command:string,node:string,cost:number}[]};
export type Progression={tree:{id:string,name?:string,points:number,subjectCategory?:string,look?:'web',places?:Record<string,[number,number]>,builds?:Build[]},progress?:Progress,nodes:RankNode[],ops:Operation[],skipped?:string[]};

export type WidgetKind='count'|'sum'|'status'|'trend'|'list'|'graph'|'approvals';
export type Widget={id:string,title?:string,kind:WidgetKind,binding:{category?:string,cohort?:string,outbox?:true,connector?:string},
  field?:string,group?:string,date?:string,interval?:'day'|'week'|'month'|'year',columns?:string[],sort?:{field:string,descending?:boolean},
  predicate?:unknown,threshold?:{warn?:number,critical?:number,below?:boolean},pending?:string[],decisions?:{approve:string,reject:string},
  grid?:{x:number,y:number,w:number,h:number},destination?:{sheet:Ref}|{ref:Ref},refresh?:number,ttl?:number,actions?:{provider:string,actionId:string}[]};
export type Bucket={key:Scalar|null,label?:string|null,count:number,sum?:string,groups?:Bucket[]};
export type WidgetField={name:string,type:string,unit?:string,options?:{key:string,label:string}[]};
export type WidgetItem=Summary & {values?:Record<string,unknown>,live?:{state?:string,connected?:boolean},
  id?:string,state?:string,action?:Record<string,unknown>,digest?:string};
export type WidgetData={state:'ok'|'unavailable'|'disconnected'|'unknown',reason?:string,total?:number,sum?:string,unit?:string,missing?:number,
  undated?:number,buckets?:Bucket[],items?:WidgetItem[],fields?:Record<string,WidgetField>,level?:'ok'|'warn'|'critical',truncated?:boolean,
  next:string|null,complete:boolean};

export type Template={id:string,name:string,description:string,requires?:string[],documents:number,samples:number,installed:boolean,
  parameters:{key:string,name?:string,type:string,default?:Scalar}[]};
export type TemplatePlan={missingModules?:string[],ops:Operation[],counts:Record<string,number>,issues:{code:string,detail?:string,[key:string]:unknown}[]};

export type Asset={collection:string,id:string};
export type AssetItem={asset:Asset,name:string,tags?:string[],width?:number,height?:number,type?:string,bytes?:number,extension?:string,missing?:boolean};

export type ActionRecord={id:string,state:'pending'|'rejected'|'dispatching'|'succeeded'|'failed'|'unknown',digest:string,
  action:{provider:string,actionId:string,target:string,args:Record<string,unknown>,expectedVersion:string|null,subject?:Ref},
  effect?:string,actor?:string,created?:number,updated?:number,receipt?:unknown,error?:string,lookup?:boolean};
export type DrawingEntry={ref:Ref,name?:string,of?:Ref};
